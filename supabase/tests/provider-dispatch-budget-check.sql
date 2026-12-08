-- Run on a disposable database. All mutations roll back.
begin;
do $$
declare
  run uuid := gen_random_uuid();
  attempt uuid := gen_random_uuid();
  log_id bigint;
  legacy bigint;
  response jsonb;
  today date := (now() at time zone 'America/Los_Angeles')::date;
  resets timestamptz := (today + 1)::timestamp at time zone 'America/Los_Angeles';
begin
  delete from private.provider_attempts;
  update public.generation_logs set created_at = private.quota_window_start(1) - interval '2 days';
  update public.app_settings set value = '{"overall":null,"anonymous":null}' where key='generation_limits';
  perform public.advance_generation_run(run,'register',null,'guest');
  response := public.advance_generation_run(run,'start',null,'guest',null,'flashcard');
  log_id := (response->'slot'->>'id')::bigint;
  legacy := (public.start_generation(null,null,'legacy','flashcard')->>'id')::bigint;
  if public.reserve_legacy_provider_attempt(log_id,'test',attempt)->>'status' <> 'missing' then
    raise exception 'Managed run used the legacy dispatch path'; end if;
  response := public.advance_generation_run(run,'attempt',null,'guest',p_model=>'a',p_result=>jsonb_build_object('attempt_id',attempt));
  if response->>'status' <> 'claimed' or (response->'slot'->>'resets_at')::timestamptz <> resets then
    raise exception 'Incorrect initial claim or Pacific reset'; end if;
  if public.advance_generation_run(run,'attempt',null,'guest',p_model=>'a',p_result=>jsonb_build_object('attempt_id',attempt))->>'status' <> 'duplicate' then
    raise exception 'A replay received a second grant'; end if;
  if public.advance_generation_run(run,'cancel',null,'another')->>'status' <> 'missing' then
    raise exception 'Cross-owner cancellation accepted'; end if;
  if public.advance_generation_run(run,'cancel',null,'guest')->>'dispatch' <> 'committed' or
     public.advance_generation_run(run,'cancel',null,'guest')->>'dispatch' <> 'committed' then
    raise exception 'Dispatch winner incorrectly classified on cancel or replay'; end if;
  for i in 2..20 loop
    if public.reserve_legacy_provider_attempt(legacy,'fallback',gen_random_uuid())->>'status' <> 'claimed' then
      raise exception 'Premature refusal at %', i; end if;
  end loop;
  if public.reserve_legacy_provider_attempt(legacy,'another',gen_random_uuid())->>'status' <> 'limited'
     or (select count(*) from private.provider_attempts where quota_day=today) <> 20 then
    raise exception 'Hard cap exceeded'; end if;
  update private.provider_attempts set quota_day=today-1;
  update public.app_settings set value=jsonb_set(value,'{overall}','0') where key='generation_limits';
  if public.reserve_legacy_provider_attempt(legacy,'test',gen_random_uuid())->>'status' <> 'limited' then
    raise exception 'Zero budget was bypassed'; end if;
  update public.app_settings set value=jsonb_set(value,'{overall}','1') where key='generation_limits';
  if public.reserve_legacy_provider_attempt(legacy,'test',gen_random_uuid())->>'status' <> 'claimed' or
     public.reserve_legacy_provider_attempt(legacy,'test',gen_random_uuid())->>'status' <> 'limited' then
    raise exception 'Reset or one-attempt budget failed'; end if;
  run := gen_random_uuid();
  perform public.advance_generation_run(run,'register',null,'before');
  if public.advance_generation_run(run,'cancel',null,'before')->>'dispatch' <> 'prevented'
     or public.advance_generation_run(run,'attempt',null,'before',p_model=>'test')->>'status' <> 'cancelled' then
    raise exception 'Dispatch after confirmed prevention'; end if;
  if has_function_privilege('authenticated','public.reserve_legacy_provider_attempt(bigint,text,uuid)','execute')
     or has_function_privilege('anon','private.reserve_provider_attempt(bigint,text,uuid)','execute')
     or has_table_privilege('authenticated','private.provider_attempts','insert') then
    raise exception 'Browser role has dispatch access'; end if;
end;
$$;
select 'provider_dispatch_budget' as check_name, 'pass' as actual;
rollback;
