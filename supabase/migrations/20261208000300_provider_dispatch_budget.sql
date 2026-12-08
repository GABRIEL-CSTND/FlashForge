-- Apply after the run lifecycle migration, with older generator instances drained.
begin;

create table private.provider_attempts (
  id uuid primary key,
  quota_day date not null,
  slot smallint not null check (slot between 1 and 20),
  log_id bigint,
  model text not null,
  unique (quota_day, slot)
);
create index on private.provider_attempts (log_id);
alter table private.provider_attempts enable row level security;
revoke all on private.provider_attempts from public, anon, authenticated, service_role;

-- Older logs cannot prove when each retry crossed the provider boundary.
-- Close the cutover day if historical activity could overlap it.
insert into private.provider_attempts (id, quota_day, slot, model)
select gen_random_uuid(), (now() at time zone 'America/Los_Angeles')::date, slot, 'cutover hold'
from generate_series(1,20) as slots(slot)
where exists (select from public.generation_logs
  where created_at >= private.quota_window_start(1) - interval '10 minutes');

create function private.reserve_provider_attempt(p_log_id bigint, p_model text, p_attempt_id uuid)
returns jsonb language plpgsql set search_path = '' as $$
declare
  v_settings jsonb;
  v_limit int;
  v_slot int;
  v_day date;
  v_end timestamptz;
begin
  -- One shared settings row serializes every worker, model, retry and fallback.
  select value into strict v_settings from public.app_settings where key = 'generation_limits' for update;
  v_limit := least(20, coalesce((v_settings->>'overall')::int, 20));
  v_day := (clock_timestamp() at time zone 'America/Los_Angeles')::date;
  v_end := (v_day + 1)::timestamp at time zone 'America/Los_Angeles';
  select coalesce(max(slot), 0) + 1 into v_slot from private.provider_attempts where quota_day = v_day;
  if v_slot > v_limit then
    return jsonb_build_object('status','limited','limit',v_limit,'resets_at',v_end);
  end if;
  insert into private.provider_attempts (id,quota_day,slot,log_id,model)
    values (p_attempt_id,v_day,v_slot,p_log_id,p_model) on conflict (id) do nothing;
  if not found then return jsonb_build_object('status','duplicate'); end if;
  return jsonb_build_object('status','claimed','resets_at',v_end);
end;
$$;
revoke all on function private.reserve_provider_attempt(bigint,text,uuid) from public, anon, authenticated, service_role;

-- Older clients omit the run header. They still reserve once per HTTP attempt.
create function public.reserve_legacy_provider_attempt(p_log_id bigint, p_model text, p_attempt_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from public.generation_logs where id = p_log_id and success is null for update;
  if not found or exists (select from private.generation_runs where log_id = p_log_id) then
    return jsonb_build_object('status','missing');
  end if;
  return private.reserve_provider_attempt(p_log_id,p_model,p_attempt_id);
end;
$$;
revoke all on function public.reserve_legacy_provider_attempt(bigint,text,uuid) from public, anon, authenticated;
grant execute on function public.reserve_legacy_provider_attempt(bigint,text,uuid) to service_role;

create or replace function public.advance_generation_run(
  p_id uuid,
  p_action text,
  p_user_id uuid,
  p_ip_hash text,
  p_role text default null,
  p_study_type text default null,
  p_model text default null,
  p_result jsonb default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_run private.generation_runs%rowtype;
  v_slot jsonb;
  v_history uuid;
  v_status text;
  v_source jsonb := p_result -> 'source_file';
  v_success boolean := coalesce((p_result ->> 'success')::boolean, false);
begin
  if p_action = 'register' then
    -- Bound unstarted work and opportunistically remove old run keys. Keep usage
    -- rows independently, including attempts made before a disconnect or crash.
    perform pg_advisory_xact_lock(hashtextextended(
      'generation-run:' || coalesce(p_user_id::text, p_ip_hash, 'anonymous'), 0
    ));
    delete from private.generation_runs where id in (
      select id from private.generation_runs where expires_at <= now()
      order by expires_at limit 64 for update skip locked
    );
    if not exists (select 1 from private.generation_runs where id = p_id)
       and (select count(*) from private.generation_runs
            where user_id is not distinct from p_user_id and ip_hash is not distinct from p_ip_hash
              and expires_at > now()) >= 60 then
      return jsonb_build_object('status', 'busy');
    end if;
    insert into private.generation_runs (id, user_id, ip_hash)
      values (p_id, p_user_id, p_ip_hash) on conflict (id) do nothing;
  end if;

  select * into v_run from private.generation_runs where id = p_id
    and user_id is not distinct from p_user_id and ip_hash is not distinct from p_ip_hash
    and expires_at > now() for update;
  if not found then
    return jsonb_build_object('status', 'missing');
  end if;

  v_status := v_run.status;
  if p_action = 'start' and v_status = 'ready' then
    v_slot := public.start_generation(p_user_id, p_role, p_ip_hash, p_study_type);
    v_status := case when (v_slot ->> 'allowed')::boolean then 'started' else 'limited' end;
    update private.generation_runs
      set status = case when v_status = 'started' then 'running' else 'finished' end,
          log_id = (v_slot ->> 'id')::bigint
      where id = p_id;
  elsif p_action = 'cancel' and v_status in ('ready', 'running') then
    v_status := 'cancelled';
    update private.generation_runs set status = v_status where id = p_id;
    -- The requests map already records any provider attempt claimed. Cancelled
    -- work with no attempts stops counting against the reservation immediately.
    update public.generation_logs
      set success = false, error_kind = 'cancelled',
          duration_ms = greatest(0, (extract(epoch from (now() - created_at)) * 1000)::int)
      where id = v_run.log_id;
  elsif p_action = 'attempt' and v_status = 'running' then
    v_slot := private.reserve_provider_attempt(v_run.log_id, p_model,
      coalesce((p_result ->> 'attempt_id')::uuid, gen_random_uuid()));
    if v_slot ->> 'status' <> 'claimed' then return v_slot; end if;
    update public.generation_logs
      set requests = jsonb_set(requests, array[p_model],
        to_jsonb(coalesce((requests ->> p_model)::int, 0) + 1))
      where id = v_run.log_id;
    if not found then
      raise exception 'Generation reservation is missing';
    end if;
    v_status := 'claimed';
  elsif p_action = 'finish' and v_status = 'running' then
    if v_success and v_run.user_id is not null then
      insert into public.guide_history (user_id, title, study_type, source_filename, source_credit, items)
      values (v_run.user_id, p_result ->> 'title', p_result ->> 'study_type',
              p_result ->> 'source_filename', nullif(p_result -> 'source_credit', 'null'::jsonb), p_result -> 'items')
      returning id into v_history;
      if v_source is not null and v_source <> 'null'::jsonb then
        insert into public.guide_source_files (user_id, history_id, name, kind, content_base64)
        values (v_run.user_id, v_history, v_source ->> 'name', v_source ->> 'kind', v_source ->> 'content_base64');
      end if;
    end if;
    update public.generation_logs
      set success = v_success, error_kind = p_result ->> 'error_kind',
          model = p_result ->> 'model', duration_ms = (p_result ->> 'duration_ms')::int
      where id = v_run.log_id;
    v_status := 'finished';
    update private.generation_runs set status = v_status, history_id = v_history where id = p_id;
  end if;

  -- The same row lock orders cancel, dispatch commitment and publication. A
  -- committed worker may still be about to send; never promise zero dispatches.
  return jsonb_build_object('status', v_status, 'slot', v_slot,
    'dispatch', case when v_status = 'finished' then 'finished'
      when v_status = 'cancelled' then case when exists (
        select from private.provider_attempts where log_id = v_run.log_id
      ) or exists (select from public.generation_logs where id = v_run.log_id and requests <> '{}'::jsonb)
        then 'committed' else 'prevented' end end, 'history_id', coalesce(v_history, v_run.history_id));
end;
$$;

commit;
