begin;

alter table private.admin_activity_email_settings
  add column teacher_email_enabled boolean not null default false;

create table private.teacher_activity_inbox (
  id uuid primary key default gen_random_uuid(),
  teacher_id uuid not null references public.profiles(id) on delete cascade,
  class_id uuid not null,
  student_id uuid not null,
  assignment_id uuid references public.assignments(id) on delete cascade,
  action text not null,
  occurred_at timestamptz not null default clock_timestamp(),
  read_at timestamptz,
  foreign key (class_id, student_id) references public.class_members(class_id, student_id) on delete cascade
);
create index teacher_activity_inbox_teacher_idx on private.teacher_activity_inbox (teacher_id, occurred_at desc, id desc);
create index teacher_activity_inbox_member_idx on private.teacher_activity_inbox (class_id, student_id);
create index teacher_activity_inbox_assignment_idx on private.teacher_activity_inbox (assignment_id);
revoke all on private.teacher_activity_inbox from public, anon, authenticated;

-- The existing delivery worker handles both audiences. Removing access to a
-- class event also removes the corresponding queued teacher email.
alter table private.admin_activity_email_queue add column teacher_notification_id uuid
  unique references private.teacher_activity_inbox(id) on delete cascade;

create function private.capture_teacher_activity() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  notice private.teacher_activity_inbox%rowtype;
begin
  if tg_table_name = 'class_members' then
    insert into private.teacher_activity_inbox (teacher_id, class_id, student_id, action)
    select p.id, c.id, new.student_id, 'Student joined your class'
    from public.classes c join public.profiles p on p.id = c.teacher_id and p.role = 'teacher'
    where c.id = new.class_id
    returning * into notice;
  else
    insert into private.teacher_activity_inbox (teacher_id, class_id, student_id, assignment_id, action)
    select p.id, c.id, new.user_id, a.id,
      case a.category when 'quiz' then 'Student completed a quiz' else 'Student completed an assignment' end
    from public.assignments a
    join public.classes c on c.id = a.class_id
    join public.profiles p on p.id = c.teacher_id and p.role = 'teacher'
    join public.class_members m on m.class_id = c.id and m.student_id = new.user_id
    where a.id = new.assignment_id and a.set_id = new.set_id and a.category in ('assignment', 'quiz')
    returning * into notice;
  end if;

  if notice.id is null then return null; end if;

  delete from private.teacher_activity_inbox i where i.id in (
    select older.id from private.teacher_activity_inbox older where older.teacher_id = notice.teacher_id
    order by older.occurred_at desc, older.id desc offset 100
  ) and not exists (
    select from private.admin_activity_email_queue q where q.teacher_notification_id = i.id and q.status = 'pending'
  );

  if exists (select from private.admin_activity_email_settings where singleton and teacher_email_enabled) then
    begin
      insert into private.admin_activity_email_queue (actor_id, recipient_id, recipient_email_hash, action, occurred_at, teacher_notification_id)
      select notice.student_id, notice.teacher_id, sha256(convert_to(lower(btrim(u.email)), 'UTF8')),
        notice.action, notice.occurred_at, notice.id
      from auth.users u where u.id = notice.teacher_id and u.deleted_at is null
        and u.email_confirmed_at is not null and btrim(u.email) <> '';
    exception when others then
      raise warning 'teacher activity email enqueue failed (%)', sqlstate;
    end;
  end if;
  return null;
exception when others then
  raise warning 'teacher activity capture failed (%)', sqlstate;
  return null;
end;
$$;

create trigger notify_teacher_student_joined after insert on public.class_members
  for each row execute function private.capture_teacher_activity();
create trigger notify_teacher_assignment_completed after insert on public.attempts
  for each row when (new.assignment_id is not null) execute function private.capture_teacher_activity();

create function public.list_teacher_activity_inbox(p_recipient_id uuid)
returns table (id uuid, action text, occurred_at timestamptz, read_at timestamptz, class_id uuid, class_name text, student_name text)
language sql stable security definer set search_path = '' as $$
  select i.id, i.action, i.occurred_at, i.read_at, c.id, c.name, nullif(btrim(s.display_name), '')
  from private.teacher_activity_inbox i
  join public.profiles p on p.id = i.teacher_id and p.role = 'teacher'
  join public.classes c on c.id = i.class_id and c.teacher_id = i.teacher_id
  left join public.profiles s on s.id = i.student_id
  where i.teacher_id = p_recipient_id
  order by i.occurred_at desc, i.id desc limit 100;
$$;

create function public.mark_teacher_activity_read(p_recipient_id uuid, p_ids uuid[])
returns void language sql security definer set search_path = '' as $$
  update private.teacher_activity_inbox i set read_at = now()
  where i.teacher_id = p_recipient_id and i.id = any(p_ids) and i.read_at is null
    and exists (select from public.profiles p where p.id = i.teacher_id and p.role = 'teacher')
    and exists (select from public.classes c where c.id = i.class_id and c.teacher_id = i.teacher_id);
$$;

create function public.claim_activity_emails(p_include_teacher boolean default false)
returns table (id uuid, lease uuid, actor_id uuid, action text, occurred_at timestamptz, email text, class_id uuid)
language plpgsql security definer set search_path = '' as $$
declare
  admin_enabled boolean;
  teacher_enabled boolean;
begin
  select s.enabled, s.teacher_email_enabled and p_include_teacher into admin_enabled, teacher_enabled
  from private.admin_activity_email_settings s where s.singleton;

  delete from private.admin_activity_email_queue q where q.occurred_at < now() - interval '7 days';
  if not (coalesce(admin_enabled, false) or coalesce(teacher_enabled, false)) then return; end if;

  update private.admin_activity_email_queue q set status = 'failed', lease = null
  where q.status = 'pending' and q.available_at <= now() and q.first_attempt_at <= now() - interval '23 hours';

  delete from private.admin_activity_email_queue q
  where q.status = 'pending' and q.available_at <= now()
    and ((admin_enabled and q.teacher_notification_id is null) or (teacher_enabled and q.teacher_notification_id is not null))
    and not exists (
      select from public.profiles p join auth.users u on u.id = p.id
      left join private.teacher_activity_inbox i on i.id = q.teacher_notification_id and i.teacher_id = p.id
      left join public.classes c on c.id = i.class_id and c.teacher_id = p.id
      where p.id = q.recipient_id and u.email_confirmed_at is not null and u.deleted_at is null
        and q.recipient_email_hash = sha256(convert_to(lower(btrim(u.email)), 'UTF8'))
        and ((q.teacher_notification_id is null and p.role = 'admin') or (c.id is not null and p.role = 'teacher'))
    );

  return query
  with picked as (
    select q.id, lower(btrim(u.email)) as email, c.id as class_id
    from private.admin_activity_email_queue q
    join public.profiles p on p.id = q.recipient_id
    join auth.users u on u.id = p.id and u.email_confirmed_at is not null and u.deleted_at is null
      and q.recipient_email_hash = sha256(convert_to(lower(btrim(u.email)), 'UTF8'))
    left join private.teacher_activity_inbox i on i.id = q.teacher_notification_id and i.teacher_id = q.recipient_id
    left join public.classes c on c.id = i.class_id and c.teacher_id = q.recipient_id
    where q.status = 'pending' and q.available_at <= now()
      and ((admin_enabled and q.teacher_notification_id is null and p.role = 'admin')
        or (teacher_enabled and q.teacher_notification_id is not null and c.id is not null and p.role = 'teacher'))
    order by q.available_at, q.occurred_at, q.id
    limit 20 for update of q skip locked
  ), claimed as (
    update private.admin_activity_email_queue q set
      lease = gen_random_uuid(), available_at = now() + interval '2 minutes',
      first_attempt_at = coalesce(q.first_attempt_at, now())
    from picked where q.id = picked.id
    returning q.id, q.lease, case when picked.class_id is null then q.actor_id end as actor_id,
      q.action, q.occurred_at, picked.email, picked.class_id
  ) select * from claimed order by claimed.occurred_at, claimed.id;
end;
$$;

-- Older deployments can still claim and finish admin emails using their old RPCs.
create or replace function public.claim_admin_activity_emails()
returns table (id uuid, lease uuid, actor_id uuid, action text, occurred_at timestamptz, email text)
language sql security definer set search_path = '' as $$
  select q.id, q.lease, q.actor_id, q.action, q.occurred_at, q.email
  from public.claim_activity_emails(false) q;
$$;

revoke all on function private.capture_teacher_activity() from public, anon, authenticated;
revoke all on function public.list_teacher_activity_inbox(uuid), public.mark_teacher_activity_read(uuid, uuid[]),
  public.claim_activity_emails(boolean) from public, anon, authenticated;
grant execute on function public.list_teacher_activity_inbox(uuid), public.mark_teacher_activity_read(uuid, uuid[]),
  public.claim_activity_emails(boolean) to service_role;

commit;
