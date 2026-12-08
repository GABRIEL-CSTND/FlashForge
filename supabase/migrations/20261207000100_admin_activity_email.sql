begin;

-- Enable the email queue explicitly after deploying the sender. The in-app
-- inbox starts collecting registrations, sign-ins, and recorded activity when
-- this migration is applied; admin emails are queued only for new registrations.
create table private.admin_activity_email_settings (
  singleton boolean primary key default true check (singleton),
  enabled boolean not null default false
);
insert into private.admin_activity_email_settings default values;

create table private.admin_activity_email_queue (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references auth.users(id) on delete cascade,
  recipient_id uuid not null references public.profiles(id) on delete cascade,
  recipient_email_hash bytea not null,
  action text not null,
  occurred_at timestamptz not null default clock_timestamp(),
  first_attempt_at timestamptz,
  available_at timestamptz not null default now(),
  lease uuid,
  status text not null default 'pending' check (status in ('pending', 'accepted', 'failed'))
);
create index admin_activity_email_pending_idx on private.admin_activity_email_queue (available_at, occurred_at)
  where status = 'pending';
create index admin_activity_email_actor_idx on private.admin_activity_email_queue (actor_id);
create index admin_activity_email_recipient_idx on private.admin_activity_email_queue (recipient_id);

create table private.admin_activity_inbox (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references auth.users(id) on delete cascade,
  recipient_id uuid not null references public.profiles(id) on delete cascade,
  action text not null,
  occurred_at timestamptz not null,
  read_at timestamptz
);
create index admin_activity_inbox_recipient_idx on private.admin_activity_inbox (recipient_id, occurred_at desc, id desc);
create index admin_activity_inbox_actor_idx on private.admin_activity_inbox (actor_id);

revoke all on private.admin_activity_email_settings, private.admin_activity_email_queue, private.admin_activity_inbox
  from public, anon, authenticated;

create function public.queue_admin_activity(p_actor_id uuid, p_action text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  event_time timestamptz := clock_timestamp();
begin
  insert into private.admin_activity_inbox (actor_id, recipient_id, action, occurred_at)
  select p_actor_id, p.id, p_action, event_time from public.profiles p where p.role = 'admin';

  -- Keep the most recent 100 alerts per admin without depending on the email job.
  delete from private.admin_activity_inbox n using (
    select older.id from public.profiles p
    cross join lateral (
      select i.id from private.admin_activity_inbox i where i.recipient_id = p.id
      order by i.occurred_at desc, i.id desc offset 100
    ) older where p.role = 'admin'
  ) expired where n.id = expired.id;

  -- Only new registrations queue admin emails so Resend's daily quota isn't
  -- used up by routine sign-ins and study activity; all events stay in the bell.
  if p_action <> 'New user registered'
    or not exists (select from private.admin_activity_email_settings where singleton and enabled) then
    return;
  end if;

  begin
    insert into private.admin_activity_email_queue (actor_id, recipient_id, recipient_email_hash, action, occurred_at)
    select p_actor_id, recipients.id, sha256(convert_to(recipients.email, 'UTF8')), p_action, event_time
    from (
      select distinct on (lower(btrim(u.email))) p.id, lower(btrim(u.email)) as email
      from public.profiles p join auth.users u on u.id = p.id
      where p.role = 'admin' and u.email_confirmed_at is not null and u.deleted_at is null and btrim(u.email) <> ''
      order by lower(btrim(u.email)), p.id
    ) recipients;
  exception when others then
    raise warning 'admin activity email enqueue failed (%)', sqlstate;
  end;
exception when others then
  -- A notification failure must never stop registration or roll back activity.
  raise warning 'admin activity enqueue failed (%)', sqlstate;
end;
$$;

create function private.capture_admin_activity() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid;
  activity text := tg_argv[0];
begin
  -- Cascading deletes remove dependent data; only the initiating action counts.
  if tg_op = 'DELETE' and pg_trigger_depth() > 1 then return null; end if;

  case tg_table_name
    when 'users' then
      if tg_op = 'INSERT' then actor := new.id; end if;
    when 'sessions' then actor := new.user_id;
    when 'profiles' then actor := auth.uid();
    when 'guide_history' then
      if tg_op = 'DELETE' then actor := auth.uid(); else actor := new.user_id; end if;
    when 'flashcard_sets' then actor := auth.uid();
    when 'attempts' then actor := new.user_id;
    when 'classes' then
      if tg_op = 'DELETE' then actor := old.teacher_id; else actor := new.teacher_id; end if;
    when 'class_members' then actor := new.student_id;
    when 'assignments' then
      if tg_op = 'DELETE' then
        select teacher_id into actor from public.classes where id = old.class_id;
      else
        select teacher_id into actor from public.classes where id = new.class_id;
      end if;
    when 'class_files' then
      if tg_op = 'DELETE' then
        actor := auth.uid();
      else
        select teacher_id into actor from public.classes where id = new.class_id;
      end if;
    when 'audit_log' then
      actor := new.actor_id;
      activity := case new.action
        when 'role_change' then 'Changed an account role'
        when 'set_delete' then 'Removed a study set as an admin'
        when 'settings_change' then 'Changed generation limits'
      end;
  end case;

  if activity is not null and (actor is not null or activity = 'Deleted an account') then
    perform public.queue_admin_activity(actor, activity);
  end if;
  return null;
exception when others then
  raise warning 'admin activity capture failed on %.% (%)', tg_table_schema, tg_table_name, sqlstate;
  return null;
end;
$$;

create trigger notify_admin_account_registered after insert on auth.users
  for each row execute function private.capture_admin_activity('New user registered');
create trigger notify_admin_account_deleted after delete on auth.users
  for each row execute function private.capture_admin_activity('Deleted an account');
create trigger notify_admin_signed_in after insert on auth.sessions
  for each row execute function private.capture_admin_activity('Signed in');
create trigger notify_admin_profile_edited after update of display_name on public.profiles
  for each row when (old.display_name is distinct from new.display_name)
  execute function private.capture_admin_activity('Updated a profile name');
create trigger notify_admin_guide_generated after insert on public.guide_history
  for each row execute function private.capture_admin_activity('Generated a study guide');
create trigger notify_admin_history_deleted after delete on public.guide_history
  for each row execute function private.capture_admin_activity('Removed a study guide from history');
create trigger notify_admin_set_renamed after update of title on public.flashcard_sets
  for each row when (old.title is distinct from new.title)
  execute function private.capture_admin_activity('Renamed a study set');
create trigger notify_admin_set_deleted after delete on public.flashcard_sets
  for each row execute function private.capture_admin_activity('Removed a study set');
create trigger notify_admin_attempt_completed after insert on public.attempts
  for each row execute function private.capture_admin_activity('Completed a study attempt');
create trigger notify_admin_class_created after insert on public.classes
  for each row execute function private.capture_admin_activity('Created a class');
create trigger notify_admin_class_updated after update on public.classes
  for each row when (old is distinct from new)
  execute function private.capture_admin_activity('Updated a class');
create trigger notify_admin_class_deleted after delete on public.classes
  for each row execute function private.capture_admin_activity('Deleted a class');
create trigger notify_admin_class_joined after insert on public.class_members
  for each row execute function private.capture_admin_activity('Joined a class');
create trigger notify_admin_class_post_created after insert on public.assignments
  for each row execute function private.capture_admin_activity('Published a class post');
create trigger notify_admin_class_post_updated after update on public.assignments
  for each row when (old is distinct from new)
  execute function private.capture_admin_activity('Updated a class post');
create trigger notify_admin_class_post_deleted after delete on public.assignments
  for each row execute function private.capture_admin_activity('Removed a class post');
create trigger notify_admin_class_file_uploaded after insert on public.class_files
  for each row execute function private.capture_admin_activity('Uploaded a class file');
create trigger notify_admin_class_file_deleted after delete on public.class_files
  for each row execute function private.capture_admin_activity('Removed a class file');
create trigger notify_admin_audit_log after insert on public.audit_log
  for each row execute function private.capture_admin_activity();

-- Claim in bounded batches. An expired lease allows recovery after a crash.
-- The retry window stays inside Resend's 24-hour idempotency window.
create function public.claim_admin_activity_emails()
returns table (id uuid, lease uuid, actor_id uuid, action text, occurred_at timestamptz, email text)
language plpgsql security definer set search_path = '' as $$
begin
  delete from private.admin_activity_email_queue q where q.occurred_at < now() - interval '7 days';

  if not exists (select from private.admin_activity_email_settings where singleton and enabled) then return; end if;

  update private.admin_activity_email_queue q set status = 'failed', lease = null
  where q.status = 'pending' and q.available_at <= now()
    and q.first_attempt_at <= now() - interval '23 hours';

  delete from private.admin_activity_email_queue q
  where q.status = 'pending' and q.available_at <= now() and not exists (
    select 1 from public.profiles p join auth.users u on u.id = p.id
    where p.id = q.recipient_id and p.role = 'admin' and u.email_confirmed_at is not null and btrim(u.email) <> ''
      and u.deleted_at is null and q.recipient_email_hash = sha256(convert_to(lower(btrim(u.email)), 'UTF8'))
  );

  return query
  with picked as (
    select q.id, lower(btrim(u.email)) as email from private.admin_activity_email_queue q
    join public.profiles p on p.id = q.recipient_id and p.role = 'admin'
    join auth.users u on u.id = p.id and u.email_confirmed_at is not null and u.deleted_at is null
      and q.recipient_email_hash = sha256(convert_to(lower(btrim(u.email)), 'UTF8'))
    where q.status = 'pending' and q.available_at <= now()
    order by q.available_at, q.occurred_at, q.id
    limit 20 for update of q skip locked
  ), claimed as (
    update private.admin_activity_email_queue q set
      lease = gen_random_uuid(), available_at = now() + interval '2 minutes',
      first_attempt_at = coalesce(q.first_attempt_at, now())
    from picked where q.id = picked.id
    returning q.id, q.lease, q.actor_id, q.action, q.occurred_at, picked.email
  ) select * from claimed order by claimed.occurred_at, claimed.id;
end;
$$;

create function public.finish_admin_activity_email(p_id uuid, p_lease uuid, p_status text, p_retry_seconds integer)
returns void language sql security definer set search_path = '' as $$
  update private.admin_activity_email_queue q set
    lease = null, status = p_status,
    available_at = now() + make_interval(secs => greatest(60, least(p_retry_seconds, 3600)))
  where q.id = p_id and q.lease = p_lease and q.status = 'pending';
$$;

create function public.list_admin_activity_inbox(p_recipient_id uuid)
returns table (id uuid, actor_id uuid, action text, occurred_at timestamptz, read_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select i.id, i.actor_id, i.action, i.occurred_at, i.read_at
  from private.admin_activity_inbox i
  join public.profiles p on p.id = i.recipient_id and p.role = 'admin'
  where i.recipient_id = p_recipient_id
  order by i.occurred_at desc, i.id desc
  limit 100;
$$;

create function public.mark_admin_activity_read(p_recipient_id uuid, p_ids uuid[])
returns void language sql security definer set search_path = '' as $$
  update private.admin_activity_inbox i set read_at = now()
  where i.recipient_id = p_recipient_id and i.id = any(p_ids) and i.read_at is null
    and exists (select from public.profiles p where p.id = p_recipient_id and p.role = 'admin');
$$;

revoke all on function private.capture_admin_activity() from public, anon, authenticated;
revoke all on function public.queue_admin_activity(uuid, text) from public, anon, authenticated;
revoke all on function public.claim_admin_activity_emails() from public, anon, authenticated;
revoke all on function public.finish_admin_activity_email(uuid, uuid, text, integer) from public, anon, authenticated;
revoke all on function public.list_admin_activity_inbox(uuid), public.mark_admin_activity_read(uuid, uuid[]) from public, anon, authenticated;
grant execute on function public.queue_admin_activity(uuid, text), public.claim_admin_activity_emails(),
  public.finish_admin_activity_email(uuid, uuid, text, integer), public.list_admin_activity_inbox(uuid),
  public.mark_admin_activity_read(uuid, uuid[]) to service_role;

-- Let admins look up the account ID in an alert using the existing Users search.
create or replace function public.admin_list_users(p_search text default null, p_limit int default 100)
returns table (user_id uuid, email text, display_name text, role text, signed_up_at timestamptz, set_count bigint)
language sql stable security definer set search_path = '' as $$
  select u.id, u.email::text, p.display_name, coalesce(p.role, 'student'), u.created_at,
         (select count(*) from public.flashcard_sets s where s.user_id = u.id)
  from auth.users u
  left join public.profiles p on p.id = u.id
  where coalesce(p_search, '') = ''
     or u.id::text = lower(p_search)
     or u.email ilike '%' || p_search || '%'
     or p.display_name ilike '%' || p_search || '%'
  order by u.created_at desc
  limit least(greatest(coalesce(p_limit, 100), 1), 500);
$$;

commit;
