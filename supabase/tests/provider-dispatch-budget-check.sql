-- Roll back all fixture work. Temporarily use empty relations so real or
-- pre-existing fixture attempts and holds never have to be cleared.
begin;
alter table private.provider_attempts rename to provider_attempts_original;
create table private.provider_attempts (like private.provider_attempts_original including all);
alter table private.provider_cutover_holds rename to provider_cutover_holds_original;
create table private.provider_cutover_holds (like private.provider_cutover_holds_original including all);
do $$
declare
  main text := 'gemini-3.5-flash';
  lite text := 'gemini-3.5-flash-lite';
  gemma text := 'gemma-4-26b-a4b-it';
  run uuid := gen_random_uuid();
  attempt uuid := gen_random_uuid();
  managed_log bigint;
  legacy bigint;
  other_legacy bigint;
  response jsonb;
  today date := (clock_timestamp() at time zone 'America/Los_Angeles')::date;
  resets timestamptz := (today + 1)::timestamp at time zone 'America/Los_Angeles';
begin
  update public.app_settings set value = '{"overall":null,"anonymous":null}' where key='generation_limits';
  update public.app_settings set value = jsonb_build_object(main,20,lite,1,gemma,null) where key='provider_request_limits';
  perform public.advance_generation_run(run,'register',null,'fixture-managed');
  response := public.advance_generation_run(run,'start',null,'fixture-managed',null,'flashcard');
  managed_log := (response->'slot'->>'id')::bigint;
  legacy := (public.start_generation(null,null,'fixture-legacy','flashcard')->>'id')::bigint;
  other_legacy := (public.start_generation(null,null,'fixture-other','flashcard')->>'id')::bigint;

  if public.reserve_legacy_provider_attempt(managed_log,main,attempt)->>'status' <> 'missing' then
    raise exception 'Managed run used the legacy dispatch path'; end if;
  response := public.advance_generation_run(run,'attempt',null,'fixture-managed',p_model=>main,p_result=>jsonb_build_object('attempt_id',attempt));
  if response->>'status' <> 'claimed' or (response->'slot'->>'resets_at')::timestamptz <> resets then
    raise exception 'Incorrect initial claim or Pacific reset'; end if;
  if public.advance_generation_run(run,'attempt',null,'fixture-managed',p_model=>main,p_result=>jsonb_build_object('attempt_id',attempt))->>'status' <> 'duplicate' then
    raise exception 'A replay received a second grant'; end if;
  if public.advance_generation_run(run,'cancel',null,'someone-else')->>'status' <> 'missing' then
    raise exception 'Cross-owner cancellation accepted'; end if;
  if public.advance_generation_run(run,'cancel',null,'fixture-managed')->>'dispatch' <> 'committed'
     or public.advance_generation_run(run,'attempt',null,'fixture-managed',p_model=>lite)->>'status' <> 'cancelled' then
    raise exception 'Cancellation after commitment allowed a fallback'; end if;

  for i in 2..20 loop
    if public.reserve_legacy_provider_attempt(legacy,main,gen_random_uuid())->>'status' <> 'claimed' then
      raise exception 'Premature main model refusal at %', i; end if;
  end loop;
  if public.reserve_legacy_provider_attempt(other_legacy,main,gen_random_uuid())->>'status' <> 'limited'
     or public.reserve_legacy_provider_attempt(other_legacy,lite,gen_random_uuid())->>'status' <> 'claimed'
     or public.reserve_legacy_provider_attempt(legacy,lite,gen_random_uuid())->>'status' <> 'limited'
     or public.reserve_legacy_provider_attempt(other_legacy,gemma,gen_random_uuid())->>'status' <> 'claimed' then
    raise exception 'Independent model quota or fallback failed'; end if;
  if (select count(*) from private.provider_attempts where quota_day=today and model=main) <> 20
     or (select count(*) from private.provider_attempts where quota_day=today and model=lite) <> 1 then
    raise exception 'Model attempts were charged to the wrong budget'; end if;

  update public.app_settings set value = jsonb_set(value,array[main],'25') where key='provider_request_limits';
  if public.reserve_legacy_provider_attempt(other_legacy,main,gen_random_uuid())->>'status' <> 'claimed' then
    raise exception 'Configured plan limit could not be raised'; end if;
  update public.app_settings set value = jsonb_set(value,'{overall}','1') where key='generation_limits';
  update public.app_settings set value = jsonb_set(value,array[gemma],'2') where key='provider_request_limits';
  if public.reserve_legacy_provider_attempt(other_legacy,main,gen_random_uuid())->>'status' <> 'limited'
     or public.reserve_legacy_provider_attempt(other_legacy,gemma,gen_random_uuid())->>'status' <> 'claimed'
     or public.reserve_legacy_provider_attempt(legacy,gemma,gen_random_uuid())->>'status' <> 'limited' then
    raise exception 'Admin lower cap or independent Gemma cap failed'; end if;

  -- Simulate a prior Pacific quota day without modifying any real rows.
  update private.provider_attempts set quota_day=today-1;
  insert into private.provider_cutover_holds values(today);
  if public.reserve_legacy_provider_attempt(legacy,main,gen_random_uuid())->>'status' <> 'limited'
     or public.reserve_legacy_provider_attempt(legacy,lite,gen_random_uuid())->>'status' <> 'claimed' then
    raise exception 'Cutover must hold only the main model'; end if;
  update private.provider_cutover_holds set quota_day=today-1;
  if public.reserve_legacy_provider_attempt(legacy,main,gen_random_uuid())->>'status' <> 'claimed'
     or public.reserve_legacy_provider_attempt(legacy,main,gen_random_uuid())->>'status' <> 'limited' then
    raise exception 'Pacific reset or lower admin limit failed'; end if;

  begin
    perform public.reserve_legacy_provider_attempt(legacy,'gemini-3.5-flash/alias',gen_random_uuid());
    raise exception 'Alias bypassed quota' using errcode='XX000';
  exception when raise_exception then
    if sqlerrm <> 'Unknown provider model' then raise; end if;
  end;
  if has_function_privilege('authenticated','public.reserve_legacy_provider_attempt(bigint,text,uuid)','execute')
     or has_function_privilege('anon','private.reserve_provider_attempt(bigint,text,uuid)','execute')
     or has_table_privilege('authenticated','private.provider_attempts_original','insert') then
    raise exception 'Browser role has dispatch access'; end if;
end;
$$;
select 'provider_dispatch_budget' as check_name, 'pass' as actual;
rollback;
