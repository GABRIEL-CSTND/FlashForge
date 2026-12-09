-- Exercise both lifecycle versions on an isolated database. All fixture
-- state, including the smaller simulated storage limits, rolls back.
begin;
create or replace function private.source_file_room(out per_user bigint, out everyone bigint)
language sql stable as $$
  select current_setting('flashforge_test.per_user')::bigint,
         current_setting('flashforge_test.everyone')::bigint
$$;

do $$
declare
  owner uuid := gen_random_uuid();
  next_owner uuid := gen_random_uuid();
  run uuid;
  history uuid;
  prior_bytes bigint;
  fixture_set uuid;
  answer jsonb;
  payload jsonb := '{"success":true,"title":"Cells","study_type":"flashcard",
    "source_filename":"cells.txt","items":[{"question":"What is ATP?","answer":"Energy carrier"}],
    "source_file":{"name":"cells.txt","kind":"txt","content_base64":"QUJD"},
    "model":"gemini-3.5-flash-lite","duration_ms":100}';
begin
  insert into auth.users(id, aud, role, email)
  values (owner,'authenticated','authenticated',owner||'@qa.invalid'),
         (next_owner,'authenticated','authenticated',next_owner||'@qa.invalid');
  update public.app_settings set value = '{"overall":null,"student":null}' where key='generation_limits';
  update public.app_settings set value = value || '{"gemini-3.5-flash-lite":null}' where key='provider_request_limits';
  select coalesce(sum(size_bytes),0) into prior_bytes from public.guide_source_files;
  perform set_config('flashforge_test.per_user','3',true);
  perform set_config('flashforge_test.everyone',(prior_bytes+3)::text,true);

  for i in 1..3 loop
    run := gen_random_uuid();
    if i = 3 then owner := next_owner; end if;
    perform public.advance_generation_run(run,'register',owner,null);
    perform public.advance_generation_run(run,'start',owner,null,'student','flashcard');
    perform public.advance_generation_run(run,'attempt',owner,null,p_model=>'gemini-3.5-flash-lite');
    answer := public.advance_generation_run(run,'finish',owner,null,p_result=>payload);
    history := (answer->>'history_id')::uuid;
    if answer->>'status' <> 'finished' or history is null
       or (answer->>'source_omitted')::boolean is distinct from (i > 1)
       or not exists (select from public.guide_history where id=history and user_id=owner and items=payload->'items')
       or not exists (select from public.generation_logs g join private.generation_runs r on g.id=r.log_id
          where r.id=run and g.success and g.requests->>'gemini-3.5-flash-lite'='1') then
      raise exception 'Publication case % lost the guide or its accounting',i; end if;
    if (public.advance_generation_run(run,'finish',owner,null,p_result=>payload)->>'history_id')::uuid is distinct from history then
      raise exception 'Duplicate publication'; end if;

    insert into public.flashcard_sets(user_id,title) values(owner,'Saved after generation') returning id into fixture_set;
    update public.guide_history set set_id=fixture_set where id=history and user_id=owner;
    if (exists (select from public.guide_source_files where history_id=history and set_id=fixture_set)) is distinct from (i=1) then
      raise exception 'Broken source reference after save in case %',i; end if;
  end loop;

  run := gen_random_uuid();
  perform public.advance_generation_run(run,'register',owner,null);
  perform public.advance_generation_run(run,'start',owner,null,'student','flashcard');
  perform public.advance_generation_run(run,'cancel',owner,null);
  if public.advance_generation_run(run,'finish',owner,null,p_result=>payload)->>'status' <> 'cancelled' then
    raise exception 'Cancelled run published'; end if;

  run := gen_random_uuid();
  perform public.advance_generation_run(run,'register',owner,null);
  perform public.advance_generation_run(run,'start',owner,null,'student','flashcard');
  begin
    perform public.advance_generation_run(run,'finish',owner,null,p_result=>jsonb_set(payload,'{source_file,content_base64}','"!"'));
    raise exception 'Unexpected source error was swallowed';
  exception when invalid_parameter_value then null;
  end;
  answer := public.advance_generation_run(run,'finish',owner,null,p_result=>payload - 'title');
  if answer->>'status' <> 'finished' or answer->>'history_id' is not null
      or coalesce(answer->>'history_error','') <> '23502' then
    raise exception 'Refused History write was not reported'; end if;
end;
$$;

select 'generation_publication' as check_name, 'pass' as actual;
rollback;
