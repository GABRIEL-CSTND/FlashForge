begin;

-- Only the server can look up verified recipients for a teacher's existing post.
create function public.class_post_email_recipients(
  p_teacher_id uuid, p_class_id uuid, p_post_id uuid, p_kind text, p_after_email text default ''
) returns table (email text)
language sql stable security definer set search_path = '' as $$
  with post as (
    select created_at from public.assignments
    where p_kind = 'assignment' and id = p_post_id and class_id = p_class_id
    union all
    select created_at from public.class_files
    where p_kind = 'file' and id = p_post_id and class_id = p_class_id
  )
  select distinct lower(btrim(u.email)) collate "C" as email
  from post
  join public.classes c on c.id = p_class_id and c.teacher_id = p_teacher_id
  join public.class_members m on m.class_id = c.id and m.joined_at <= post.created_at
  join auth.users u on u.id = m.student_id and u.email_confirmed_at is not null
  left join public.profiles p on p.id = m.student_id
  where coalesce(p.role, 'student') = 'student' and u.email is not null
    and lower(btrim(u.email)) collate "C" > p_after_email collate "C"
  order by email
  limit 100;
$$;

revoke all on function public.class_post_email_recipients(uuid, uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.class_post_email_recipients(uuid, uuid, uuid, text, text) to service_role;

commit;
