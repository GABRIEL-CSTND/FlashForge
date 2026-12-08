-- Run against the database. All fixture, role, and queue changes roll back.
begin;

do $$
declare
  admin_one uuid := gen_random_uuid();
  admin_two uuid := gen_random_uuid();
  unverified_admin uuid := gen_random_uuid();
  member uuid := gen_random_uuid();
  member_two uuid := gen_random_uuid();
  room uuid;
  first_delivery record;
  retry_delivery record;
  inbox_id uuid;
  other_inbox_id uuid;
begin
  -- Demote existing live admins inside this rolled-back transaction so counts
  -- depend only on the fixture admins created below.
  update public.profiles set role = 'student' where role = 'admin';
  delete from private.admin_activity_email_queue;
  delete from private.admin_activity_inbox;
  update private.admin_activity_email_settings set enabled = false;
  insert into auth.users (id, aud, role, email, email_confirmed_at)
  select id, 'authenticated', 'authenticated', id || '@example.test',
    case when id <> unverified_admin then now() end
  from unnest(array[admin_one, admin_two, unverified_admin]) as id;
  update public.profiles set role = 'admin' where id in (admin_one, admin_two, unverified_admin);
  if exists (select from private.admin_activity_email_queue) then raise exception 'Disabled collection queued email'; end if;
  perform public.queue_admin_activity(admin_one, 'Inbox works without email');
  if (select count(*) from public.list_admin_activity_inbox(unverified_admin)) <> 1
    or (select count(*) from public.list_admin_activity_inbox(admin_one)) <> 1
    or exists (select from private.admin_activity_email_queue) then
    raise exception 'In-app delivery incorrectly depends on verified or enabled email';
  end if;

  update private.admin_activity_email_settings set enabled = true;
  insert into auth.users (id, aud, role, email, email_confirmed_at)
  values (member, 'authenticated', 'authenticated', member || '@example.test', now());
  insert into auth.sessions (id, user_id, created_at, updated_at) values (gen_random_uuid(), member, now(), now());
  insert into public.classes (teacher_id, name, join_code)
  values (admin_one, 'Notification test', 'E4M7PQ') returning id into room;
  insert into public.class_members (class_id, student_id) values (room, member);
  update public.classes set name = name where id = room;
  perform public.queue_admin_activity(member, 'Saved a study set');

  -- Only new registrations queue admin emails; sign-ins and other activity go to the bell only.
  if (select count(*) from private.admin_activity_email_queue) <> 2
    or (select count(*) from private.admin_activity_email_queue where action = 'New user registered' and actor_id = member) <> 2
    or exists (select from private.admin_activity_email_queue where recipient_id not in (admin_one, admin_two))
    or exists (select from private.admin_activity_email_queue where action <> 'New user registered') then
    raise exception 'Wrong email events or admin recipients';
  end if;

  if (select count(*) from public.list_admin_activity_inbox(admin_one) where actor_id = member) <> 4
    or not exists (select from public.list_admin_activity_inbox(admin_one) where action = 'New user registered' and actor_id = member)
    or not exists (select from public.list_admin_activity_inbox(admin_one) where action = 'Signed in' and actor_id = member)
    or not exists (select from public.list_admin_activity_inbox(admin_one) where action = 'Joined a class' and actor_id = member)
    or not exists (select from public.list_admin_activity_inbox(admin_one) where action = 'Saved a study set' and actor_id = member)
    or not exists (select from public.list_admin_activity_inbox(admin_one) where action = 'Created a class' and actor_id = admin_one)
    or exists (select from public.list_admin_activity_inbox(admin_one) where action = 'Updated a class') then
    raise exception 'Wrong in-app inbox events';
  end if;

  select id into strict inbox_id from public.list_admin_activity_inbox(admin_one)
  where action = 'New user registered' and actor_id = member;
  select id into strict other_inbox_id from public.list_admin_activity_inbox(admin_two)
  where action = 'New user registered' and actor_id = member;
  perform public.mark_admin_activity_read(admin_one, array[inbox_id, other_inbox_id]);
  if not exists (select from public.list_admin_activity_inbox(admin_one) where id = inbox_id and read_at is not null)
    or not exists (select from public.list_admin_activity_inbox(admin_two) where id = other_inbox_id and read_at is null)
    or exists (select from public.list_admin_activity_inbox(member)) then
    raise exception 'Read state leaked between accounts or to a student';
  end if;

  update public.profiles set role = 'student' where id = admin_two;
  if exists (select from public.list_admin_activity_inbox(admin_two)) then
    raise exception 'Demoted admin can still read their inbox';
  end if;
  create temporary table claimed_emails on commit drop as select * from public.claim_admin_activity_emails();
  if (select count(*) from claimed_emails) <> 1
    or exists (select from claimed_emails where email <> admin_one || '@example.test')
    or exists (select from public.claim_admin_activity_emails()) then
    raise exception 'Claims included a demoted admin or duplicated a lease';
  end if;

  select * into strict first_delivery from claimed_emails where action = 'New user registered';
  perform public.finish_admin_activity_email(first_delivery.id, gen_random_uuid(), 'accepted', 60);
  if not exists (select from private.admin_activity_email_queue where id = first_delivery.id and status = 'pending') then
    raise exception 'An unrelated lease updated delivery';
  end if;
  perform public.finish_admin_activity_email(first_delivery.id, first_delivery.lease, 'pending', 120);
  update private.admin_activity_email_queue set available_at = now() where id = first_delivery.id;
  select * into strict retry_delivery from public.claim_admin_activity_emails();
  if retry_delivery.id is distinct from first_delivery.id or retry_delivery.lease is not distinct from first_delivery.lease then
    raise exception 'Retry should preserve the delivery ID and rotate the lease';
  end if;
  perform public.finish_admin_activity_email(retry_delivery.id, retry_delivery.lease, 'accepted', 60);
  if not exists (select from private.admin_activity_email_queue where id = retry_delivery.id and status = 'accepted') then
    raise exception 'Could not record acceptance';
  end if;

  -- Queue a fresh registration email, then change admin_one's email before claiming.
  insert into auth.users (id, aud, role, email, email_confirmed_at)
  values (member_two, 'authenticated', 'authenticated', member_two || '@example.test', now());
  update auth.users set email = 'changed-' || admin_one || '@example.test' where id = admin_one;
  update private.admin_activity_email_queue set available_at = now() where status = 'pending';
  if exists (select from public.claim_admin_activity_emails()) then raise exception 'Queued activity reached a changed address'; end if;

  if not exists (select from public.admin_list_users(member::text) where user_id = member) then
    raise exception 'Admin cannot look up an alert account ID';
  end if;
  delete from auth.users where id = member;
  if exists (select from private.admin_activity_email_queue where actor_id = member)
    or exists (select from private.admin_activity_inbox where actor_id = member)
    or exists (select from private.admin_activity_email_queue where action = 'Deleted an account')
    or (select count(*) from private.admin_activity_inbox where action = 'Deleted an account' and actor_id is null) <> 2 then
    raise exception 'Account deletion retained identifiable events or missed the deletion alert';
  end if;
  if has_function_privilege('authenticated', 'public.queue_admin_activity(uuid,text)', 'execute')
    or has_function_privilege('anon', 'public.claim_admin_activity_emails()', 'execute')
    or has_function_privilege('authenticated', 'public.finish_admin_activity_email(uuid,uuid,text,integer)', 'execute')
    or has_table_privilege('authenticated', 'private.admin_activity_email_queue', 'select')
    or has_table_privilege('authenticated', 'private.admin_activity_inbox', 'select')
    or has_function_privilege('authenticated', 'public.list_admin_activity_inbox(uuid)', 'execute')
    or has_function_privilege('authenticated', 'public.mark_admin_activity_read(uuid,uuid[])', 'execute')
    or not has_function_privilege('service_role', 'public.claim_admin_activity_emails()', 'execute') then
    raise exception 'Admin activity email permissions are incorrect';
  end if;

  update private.admin_activity_email_settings set enabled = false;
  for event_number in 1..105 loop
    perform public.queue_admin_activity(admin_one, 'Test event ' || event_number);
  end loop;
  if (select count(*) from private.admin_activity_inbox where recipient_id = admin_one) <> 100
    or not exists (select from public.list_admin_activity_inbox(admin_one) where action = 'Test event 105')
    or exists (select from public.list_admin_activity_inbox(admin_one) where action = 'Test event 1') then
    raise exception 'Inbox failed to retain the most recent 100 events';
  end if;
end;
$$;

rollback;
