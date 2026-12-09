-- Apply after the lifecycle migration, with older generators drained.
begin;

-- The provider limits are separate from the admin guide limits. Operators can
-- configure verified plan limits without a migration or changing model IDs.
insert into public.app_settings(key, value)
values ('provider_request_limits', '{"gemini-3.5-flash":20,"gemini-3.5-flash-lite":null,"gemma-4-26b-a4b-it":null}')
on conflict (key) do nothing;

create table private.provider_attempts (
  id uuid primary key,
  quota_day date not null,
  model text not null,
  slot integer not null check (slot > 0),
  log_id bigint not null,
  unique (quota_day, model, slot)
);
create index on private.provider_attempts (log_id);
alter table private.provider_attempts enable row level security;
revoke all on private.provider_attempts from public, anon, authenticated, service_role;

create table private.provider_cutover_holds (
  quota_day date primary key
);
alter table private.provider_cutover_holds enable row level security;
revoke all on private.provider_cutover_holds from public, anon, authenticated, service_role;

-- Old logs cannot establish which attempts crossed midnight. Hold the main
-- model if usage may overlap cutover, without inventing any attempt records.
insert into private.provider_cutover_holds (quota_day)
select (clock_timestamp() at time zone 'America/Los_Angeles')::date
where exists (select from public.generation_logs
  where created_at >= private.quota_window_start(1) - interval '10 minutes'
    and (success is null or requests <> '{}'::jsonb or success));

create function private.reserve_provider_attempt(p_log_id bigint, p_model text, p_attempt_id uuid)
returns jsonb language plpgsql set search_path = '' as $$
declare
  v_guide_limits jsonb;
  v_provider_limits jsonb;
  v_limit int;
  v_slot int;
  v_day date;
  v_end timestamptz;
begin
  if p_model is null or p_model not in ('gemini-3.5-flash','gemini-3.5-flash-lite','gemma-4-26b-a4b-it') then
    raise exception 'Unknown provider model';
  end if;

  -- A single row lock orders workers and the existing admin limits writer.
  select value into strict v_guide_limits from public.app_settings where key = 'generation_limits' for update;
  select value into strict v_provider_limits from public.app_settings where key = 'provider_request_limits' for share;
  if not (v_provider_limits ? p_model) then raise exception 'Missing provider model setting'; end if;
  v_limit := (v_provider_limits ->> p_model)::int;
  v_day := (clock_timestamp() at time zone 'America/Los_Angeles')::date;
  v_end := (v_day + 1)::timestamp at time zone 'America/Los_Angeles';

  if p_model = 'gemini-3.5-flash' then
    if v_limit is null then raise exception 'Missing main provider limit'; end if;
    v_limit := least(v_limit,(v_guide_limits ->> 'overall')::int);
    if exists (select from private.provider_cutover_holds where quota_day = v_day) then
      return jsonb_build_object('status','limited','limit',v_limit,'resets_at',v_end);
    end if;
  end if;
  if v_limit < 0 then raise exception 'Invalid provider model limit'; end if;
  select coalesce(max(slot), 0) + 1 into v_slot
    from private.provider_attempts where quota_day = v_day and model = p_model;
  if v_limit is not null and v_slot > v_limit then
    return jsonb_build_object('status','limited','limit',v_limit,'resets_at',v_end);
  end if;
  insert into private.provider_attempts (id,quota_day,model,slot,log_id)
    values (p_attempt_id,v_day,p_model,v_slot,p_log_id) on conflict (id) do nothing;
  if not found then return jsonb_build_object('status','duplicate'); end if;
  return jsonb_build_object('status','claimed','resets_at',v_end);
end;
$$;
revoke all on function private.reserve_provider_attempt(bigint,text,uuid) from public, anon, authenticated, service_role;

-- Older clients omit the run header. They still reserve once per HTTP attempt.
create function public.reserve_legacy_provider_attempt(p_log_id bigint, p_model text, p_attempt_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_slot jsonb;
begin
  perform 1 from public.generation_logs where id = p_log_id and success is null for update;
  if not found or exists (select from private.generation_runs where log_id = p_log_id) then
    return jsonb_build_object('status','missing');
  end if;
  v_slot := private.reserve_provider_attempt(p_log_id,p_model,p_attempt_id);
  if v_slot ->> 'status' = 'claimed' then
    update public.generation_logs
      set requests = jsonb_set(requests, array[p_model],
        to_jsonb(coalesce((requests ->> p_model)::int, 0) + 1))
      where id = p_log_id;
  end if;
  return v_slot;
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
  v_publication jsonb := '{}'::jsonb;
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
      v_publication := private.publish_generation(v_run.user_id, p_result);
      v_history := (v_publication ->> 'history_id')::uuid;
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
        then 'committed' else 'prevented' end end, 'history_id', coalesce(v_history, v_run.history_id)) || (v_publication - 'history_id');
end;
$$;

commit;
