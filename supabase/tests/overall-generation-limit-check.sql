-- #133: the shared cap counts guides across accounts and signed-out visitors.
-- Run on a test database after migrating. The fixtures are rolled back.
begin;
create temp table results (n int, check_name text, expected text, actual text) on commit drop;

do $$
declare
  admin_id uuid := gen_random_uuid();
  student_id uuid := gen_random_uuid();
  quota_start timestamptz := private.quota_window_start(1);
  quota_reset timestamptz := ((quota_start at time zone 'America/Los_Angeles') + interval '1 day')
                            at time zone 'America/Los_Angeles';
  roles jsonb := '{"anonymous": 2, "student": 2, "teacher": 15, "admin": null}';
  config jsonb;
  slot jsonb;
  slot_id bigint;
  error_code text;
begin
  insert into auth.users (id, aud, role, email, created_at, updated_at)
    select id, 'authenticated', 'authenticated', id || '@check.invalid', now(), now()
    from unnest(array[admin_id, student_id]) as id;
  update public.profiles set role = 'admin' where id = admin_id;
  perform public.admin_set_generation_limits(admin_id, roles || '{"overall": 1}');
  update public.generation_logs set created_at = quota_start - interval '1 day' where created_at >= quota_start;

  slot := public.start_generation(student_id, 'student', null, 'flashcard');
  slot_id := (slot->>'id')::bigint;
  insert into results values (1, 'a student reserves the shared slot', 'true', slot->>'allowed');
  slot := public.start_generation(null, null, 'another-ip', 'multiple_choice');
  insert into results values (2, 'a signed-out caller is refused while the slot is reserved', 'false 1 overall',
    format('%s %s %s', slot->>'allowed', slot->>'limit', slot->>'reason'));
  insert into results values (3, 'the shared refusal resets at the next Pacific midnight', 'true',
    ((slot->>'resets_at')::timestamptz = quota_reset)::text);
  slot := public.start_generation(admin_id, 'admin', null, 'flashcard');
  insert into results values (4, 'an admin also shares the cap', 'overall', slot->>'reason');

  update public.generation_logs set success = false, error_kind = 'unreadable' where id = slot_id;
  slot := public.start_generation(null, null, 'another-ip', 'flashcard');
  slot_id := (slot->>'id')::bigint;
  insert into results values (5, 'a failure before the AI releases the slot, and refusals do not count', 'true', slot->>'allowed');
  update public.generation_logs set created_at = greatest(quota_start, now() - interval '5 minutes') where id = slot_id;
  slot := public.start_generation(admin_id, 'admin', null, 'flashcard');
  insert into results values (6, 'an unresolved reservation counts for the entire quota day', 'overall', slot->>'reason');
  update public.generation_logs set success = false, error_kind = 'ai_busy', requests = '{"gemini-3.5-flash": 1}' where id = slot_id;
  slot := public.start_generation(student_id, 'student', null, 'flashcard');
  insert into results values (7, 'a failure after contacting the AI consumes the shared slot', 'overall', slot->>'reason');

  update public.generation_logs set created_at = quota_start - interval '1 minute' where id = slot_id;
  slot := public.start_generation(student_id, 'student', null, 'flashcard');
  slot_id := (slot->>'id')::bigint;
  insert into results values (8, 'yesterday''s AI use does not count', 'true', slot->>'allowed');
  update public.generation_logs set success = true where id = slot_id;
  slot := public.start_generation(admin_id, 'admin', null, 'flashcard');
  insert into results values (9, 'a completed guide consumes the shared slot', 'overall', slot->>'reason');

  config := public.admin_set_generation_limits(admin_id, roles);
  insert into results values (10, 'an older settings update preserves the shared cap', '1', config->>'overall');
  perform public.admin_set_generation_limits(admin_id, roles || '{"overall": 0}');
  update public.generation_logs set created_at = quota_start - interval '1 minute' where id = slot_id;
  slot := public.start_generation(admin_id, 'admin', null, 'flashcard');
  insert into results values (11, 'zero disables generation even when no slot is used', 'false 0 overall',
    format('%s %s %s', slot->>'allowed', slot->>'limit', slot->>'reason'));
  insert into results values (12, 'the shared cap change is audited', 'true', exists (
    select 1 from public.audit_log where actor_id = admin_id and action = 'settings_change'
      and details->'from'->>'overall' = '1' and details->'to'->>'overall' = '0'
  )::text);

  perform public.admin_set_generation_limits(admin_id, roles || '{"overall": null, "anonymous": 0}');
  config := public.admin_set_generation_limits(admin_id, roles || '{"anonymous": 0}');
  insert into results values (13, 'an older settings update preserves an explicitly disabled cap', 'null', (config->'overall')::text);
  slot := public.start_generation(admin_id, 'admin', null, 'flashcard');
  insert into results values (14, 'null removes the shared cap', 'true', slot->>'allowed');
  slot := public.start_generation(null, null, 'another-ip', 'flashcard');
  insert into results values (15, 'the per-person limits still apply with the shared cap off', 'guides', slot->>'reason');

  begin
    perform public.admin_set_generation_limits(admin_id, roles || '{"overall": "1"}');
    error_code := 'accepted';
  exception when others then error_code := sqlstate;
  end;
  insert into results values (16, 'the database rejects a shared cap stored as text', '22023', error_code);
end $$;

select n, check_name, expected, actual from results order by n;
rollback;
