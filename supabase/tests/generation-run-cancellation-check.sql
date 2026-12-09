-- Runs on a disposable database after migrations. The fixtures roll back.
begin;

do $$
declare
  student uuid := gen_random_uuid();
  ready_run uuid := gen_random_uuid();
  early_run uuid := gen_random_uuid();
  sent_run uuid := gen_random_uuid();
  completed_run uuid := gen_random_uuid();
  history uuid;
  v_log_id bigint;
  answer jsonb;
  payload jsonb := '{"success":true,"title":"QA Cells","study_type":"flashcard",
    "items":[{"question":"What is ATP?","answer":"Energy carrier"}],
    "source_file":{"name":"cells.txt","kind":"txt","content_base64":"Y2VsbHM="},
    "model":"fixture","duration_ms":50}';
begin
  insert into auth.users (id, aud, role, email) values (student, 'authenticated', 'authenticated', student || '@qa.invalid');
  -- Use no guide cap and no provider cap for the fixture's backup model.
  -- Existing logs, attempts and the main cutover hold stay intact.
  update public.app_settings set value = '{"overall":null,"student":10}' where key = 'generation_limits';
  update public.app_settings set value = value || '{"gemma-4-26b-a4b-it":null}' where key = 'provider_request_limits';

  perform public.advance_generation_run(ready_run, 'register', student, null);
  if (public.advance_generation_run(ready_run, 'cancel', null, 'other-ip')->>'status') <> 'missing' then
    raise exception 'another caller could cancel a run';
  end if;
  perform public.advance_generation_run(ready_run, 'cancel', student, null);
  if (public.advance_generation_run(ready_run, 'start', student, null, 'student', 'flashcard')->>'status') <> 'cancelled' then
    raise exception 'cancel before upload did not prevent start';
  end if;
  if exists (select from public.generation_logs where user_id = student) then
    raise exception 'cancel before upload reserved quota';
  end if;

  perform public.advance_generation_run(early_run, 'register', student, null);
  answer := public.advance_generation_run(early_run, 'start', student, null, 'student', 'flashcard');
  v_log_id := (answer->'slot'->>'id')::bigint;
  if answer->>'status' <> 'started' then raise exception 'initial start failed'; end if;
  if (public.advance_generation_run(early_run, 'start', student, null, 'student', 'flashcard')->>'status') <> 'running' then
    raise exception 'double submission started a second run';
  end if;
  perform public.advance_generation_run(early_run, 'cancel', student, null);
  if (public.advance_generation_run(early_run, 'attempt', student, null, p_model => 'gemma-4-26b-a4b-it')->>'status') <> 'cancelled'
     or not exists (select from public.generation_logs g where g.id = v_log_id and g.success = false
                   and g.error_kind = 'cancelled' and g.requests = '{}'::jsonb) then
    raise exception 'cancel before provider did not release the reservation';
  end if;

  perform public.advance_generation_run(sent_run, 'register', student, null);
  answer := public.advance_generation_run(sent_run, 'start', student, null, 'student', 'flashcard');
  v_log_id := (answer->'slot'->>'id')::bigint;
  if answer->>'status' <> 'started' then raise exception 'unused reservation still counted'; end if;
  if (public.advance_generation_run(sent_run, 'attempt', student, null, p_model => 'gemma-4-26b-a4b-it')->>'status') <> 'claimed' then
    raise exception 'dispatch was not claimed';
  end if;
  perform public.advance_generation_run(sent_run, 'cancel', student, null);
  if (public.advance_generation_run(sent_run, 'cancel', student, null)->>'status') <> 'cancelled'
     or (public.advance_generation_run(sent_run, 'attempt', student, null, p_model => 'gemini-3.5-flash-lite')->>'status') <> 'cancelled'
     or (public.advance_generation_run(sent_run, 'finish', student, null, p_result => payload)->>'status') <> 'cancelled'
     or not exists (select from public.generation_logs g where g.id = v_log_id and g.success = false
                    and g.error_kind = 'cancelled' and g.requests = '{"gemma-4-26b-a4b-it":1}'::jsonb)
     or exists (select from public.guide_history where user_id = student) then
    raise exception 'cancel after dispatch lost usage or published a stale result';
  end if;
  if to_regclass('private.provider_attempts') is not null then
    if not exists (select from private.provider_attempts a where a.log_id = v_log_id and a.model = 'gemma-4-26b-a4b-it') then
      raise exception 'cancellation incorrectly refunded a dispatched attempt';
    end if;
  end if;

  perform public.advance_generation_run(completed_run, 'register', student, null);
  perform public.advance_generation_run(completed_run, 'start', student, null, 'student', 'flashcard');
  perform public.advance_generation_run(completed_run, 'attempt', student, null, p_model => 'gemma-4-26b-a4b-it');
  answer := public.advance_generation_run(completed_run, 'finish', student, null, p_result => payload);
  history := (answer->>'history_id')::uuid;
  if answer->>'status' <> 'finished'
     or (public.advance_generation_run(completed_run, 'cancel', student, null)->>'status') <> 'finished'
     or (public.advance_generation_run(completed_run, 'finish', student, null, p_result => payload)->>'history_id')::uuid is distinct from history
     or (select count(*) from public.guide_history where user_id = student) <> 1
     or not exists (select from public.guide_source_files where history_id = history and user_id = student) then
    raise exception 'completion, History and source were not preserved exactly once';
  end if;

  if has_function_privilege('anon', 'public.advance_generation_run(uuid,text,uuid,text,text,text,text,jsonb)', 'execute')
     or has_function_privilege('authenticated', 'public.advance_generation_run(uuid,text,uuid,text,text,text,text,jsonb)', 'execute') then
    raise exception 'browser roles can call generation lifecycle SQL';
  end if;
end;
$$;

select 'generation_run_cancellation' as check_name, 'pass' as actual;
rollback;
