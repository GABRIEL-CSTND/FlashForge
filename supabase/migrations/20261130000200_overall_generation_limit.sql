-- #133: shared daily cap in the same settings row as the per-person limits.
begin;

update public.app_settings
set value = value || '{"overall": 20}'::jsonb
where key = 'generation_limits' and not (value ? 'overall');

create or replace function public.start_generation(p_user_id uuid, p_role text, p_ip_hash text, p_study_type text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ip text := case when p_user_id is null then p_ip_hash end;
  v_day_start timestamptz := private.quota_window_start(1);
  v_limits jsonb;
  v_overall int;
  v_limit int;
  v_used bigint;
  v_failed bigint;
  v_reason text;
  v_id bigint;
begin
  -- Every caller and the admin settings writer take this lock. The lock ends
  -- when the reservation commits, so model calls can still run in parallel.
  select value into strict v_limits from public.app_settings where key = 'generation_limits' for update;
  v_overall := (v_limits ->> 'overall')::int;
  v_limit := (v_limits ->> coalesce(p_role, 'anonymous'))::int;

  if v_overall is not null then
    -- Keep unresolved reservations until the quota day ends. If a request
    -- crashed or couldn't log its outcome, it may already have used the AI.
    select count(*) into v_used
    from public.generation_logs g
    where g.created_at >= v_day_start
      and (g.success is distinct from false
           or (g.error_kind is distinct from 'limit' and g.requests <> '{}'::jsonb));
    if v_used >= v_overall then
      v_reason := 'overall';
      v_limit := v_overall;
    end if;
  end if;

  if v_reason is null and v_limit is not null then
    -- Keep the existing per-person guide and failed-guide limits (#63, #41).
    select count(*) filter (where g.success or (g.success is null and g.created_at > now() - interval '2 minutes')),
           count(*) filter (where not g.success and g.error_kind is distinct from 'limit' and g.requests <> '{}'::jsonb)
      into v_used, v_failed
    from public.generation_logs g
    where g.created_at >= v_day_start
      and case when p_user_id is not null then g.user_id = p_user_id
               else g.user_id is null and g.ip_hash is not distinct from v_ip end;
    if v_used >= v_limit then
      v_reason := 'guides';
    elsif v_failed >= v_limit then
      v_reason := 'failures';
    end if;
  end if;

  if v_reason is not null then
    insert into public.generation_logs (user_id, role, ip_hash, study_type, duration_ms, success, error_kind)
      values (p_user_id, p_role, v_ip, p_study_type, 0, false, 'limit');
    return jsonb_build_object(
      'allowed', false, 'limit', v_limit, 'reason', v_reason,
      'resets_at', ((v_day_start at time zone 'America/Los_Angeles') + interval '1 day')
                   at time zone 'America/Los_Angeles');
  end if;

  insert into public.generation_logs (user_id, role, ip_hash, study_type, duration_ms, success)
    values (p_user_id, p_role, v_ip, p_study_type, 0, null)
    returning id into v_id;
  return jsonb_build_object('allowed', true, 'id', v_id, 'limit', v_limit);
end;
$$;

create or replace function public.admin_set_generation_limits(p_actor_id uuid, p_limits jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old jsonb;
  v_key text;
  v_value jsonb;
  v_keys text[] := array['anonymous', 'student', 'teacher', 'admin', 'overall'];
begin
  if not exists (select 1 from public.profiles where id = p_actor_id and role = 'admin') then
    raise exception 'not an admin' using errcode = '42501';
  end if;
  if jsonb_typeof(p_limits) is distinct from 'object' then
    raise exception 'invalid limits' using errcode = '22023';
  end if;
  if p_limits - v_keys <> '{}'::jsonb then
    raise exception 'invalid limits' using errcode = '22023';
  end if;
  foreach v_key in array v_keys loop
    v_value := p_limits -> v_key;
    if v_key = 'overall' and v_value is null then
      continue;
    end if;
    if v_value is null or not (
      jsonb_typeof(v_value) = 'null'
      or (jsonb_typeof(v_value) = 'number' and (v_value #>> '{}')::numeric between 0 and 1000
          and (v_value #>> '{}')::numeric = trunc((v_value #>> '{}')::numeric))
    ) then
      raise exception 'invalid limits' using errcode = '22023';
    end if;
  end loop;

  select value into v_old from public.app_settings where key = 'generation_limits' for update;
  -- Older clients send only the four roles. Preserve the shared cap in that case.
  p_limits := jsonb_build_object('overall', coalesce(v_old -> 'overall', '20'::jsonb)) || p_limits;
  insert into public.app_settings (key, value, updated_at, updated_by)
    values ('generation_limits', p_limits, now(), p_actor_id)
    on conflict (key) do update set value = excluded.value, updated_at = now(), updated_by = p_actor_id;
  insert into public.audit_log (actor_id, action, target_id, details)
    values (p_actor_id, 'settings_change', null,
            jsonb_build_object('setting', 'generation_limits', 'from', v_old, 'to', p_limits));
  return p_limits;
end;
$$;

revoke all on function public.start_generation(uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.start_generation(uuid, text, text, text) to service_role;
revoke all on function public.admin_set_generation_limits(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.admin_set_generation_limits(uuid, jsonb) to service_role;

commit;
