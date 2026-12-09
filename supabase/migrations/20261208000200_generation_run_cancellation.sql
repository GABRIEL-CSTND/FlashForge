-- #188: serialize cancellation, dispatch claims, and History publication.
begin;

alter table public.generation_logs drop constraint generation_logs_error_kind_check;
alter table public.generation_logs add constraint generation_logs_error_kind_check
  check (error_kind in ('no_file', 'unreadable', 'ai_busy', 'ai_failed', 'server_error', 'limit', 'cancelled'));

create or replace function private.make_room_for_guide_source_file() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  room record;
  needed bigint := octet_length(decode(new.content_base64, 'base64'));
  used bigint;
  oldest uuid;
begin
  if new.history_id is null and new.set_id is null then
    raise exception 'a source file needs a History entry or a set' using errcode = '23514';
  end if;
  select * into room from private.source_file_room();
  -- Serialize byte accounting even when different owners publish at once.
  perform pg_advisory_xact_lock(hashtextextended('guide_source_files:global', 0));
  loop
    select coalesce(sum(f.size_bytes), 0) into used from public.guide_source_files f where f.user_id = new.user_id;
    exit when used + needed <= room.per_user;
    oldest := null;
    select f.id into oldest
    from public.guide_source_files f
    join public.guide_history g on g.id = f.history_id
    where f.user_id = new.user_id and f.set_id is null
    order by g.created_at, f.id
    limit 1;
    if oldest is null then
      raise exception 'no room left for this user''s source files' using errcode = 'PT413';
    end if;
    delete from public.guide_source_files where id = oldest;
  end loop;
  if (select coalesce(sum(f.size_bytes), 0) from public.guide_source_files f) + needed > room.everyone then
    raise exception 'no room left for source files' using errcode = 'PT413';
  end if;
  return new;
end;
$$;

-- Called only while the lifecycle function holds the owned run's row lock.
create function private.publish_generation(p_user_id uuid, p_result jsonb)
returns jsonb language plpgsql set search_path = '' as $$
declare
  v_history uuid;
  v_source jsonb := p_result -> 'source_file';
  v_source_omitted boolean := false;
begin
  begin
    insert into public.guide_history (user_id, title, study_type, source_filename, source_credit, items)
    values (p_user_id, p_result ->> 'title', p_result ->> 'study_type',
            p_result ->> 'source_filename', nullif(p_result -> 'source_credit', 'null'::jsonb), p_result -> 'items')
    returning id into v_history;
  exception when integrity_constraint_violation or insufficient_privilege then
    -- Return the generated guide to the caller and surface the failed write.
    raise warning 'could not add generated guide to History (%)', sqlstate;
    return jsonb_build_object('history_error', sqlstate);
  end;
  if v_source is not null and v_source <> 'null'::jsonb then
    begin
      insert into public.guide_source_files (user_id, history_id, name, kind, content_base64)
      values (p_user_id, v_history, v_source ->> 'name', v_source ->> 'kind', v_source ->> 'content_base64');
    exception when sqlstate 'PT413' then
      -- This subtransaction also restores any files temporarily evicted by the trigger.
      v_source_omitted := true;
    end;
  end if;
  return jsonb_build_object('history_id',v_history,'source_omitted',v_source_omitted);
end;
$$;
revoke all on function private.publish_generation(uuid,jsonb) from public, anon, authenticated, service_role;

create table private.generation_runs (
  id uuid primary key,
  user_id uuid,
  ip_hash text,
  status text not null default 'ready' check (status in ('ready', 'running', 'cancelled', 'finished')),
  log_id bigint,
  history_id uuid,
  expires_at timestamptz not null default now() + interval '10 minutes'
);
create index on private.generation_runs (expires_at);
create index on private.generation_runs (user_id, ip_hash, expires_at);
alter table private.generation_runs enable row level security;
revoke all on private.generation_runs from public, anon, authenticated, service_role;

create function public.advance_generation_run(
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

  return jsonb_build_object('status', v_status, 'slot', v_slot, 'history_id', coalesce(v_history, v_run.history_id)) || (v_publication - 'history_id');
end;
$$;

revoke all on function public.advance_generation_run(uuid, text, uuid, text, text, text, text, jsonb)
  from public, anon, authenticated;
grant execute on function public.advance_generation_run(uuid, text, uuid, text, text, text, text, jsonb)
  to service_role;

commit;
