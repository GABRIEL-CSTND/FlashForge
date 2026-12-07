begin;

do $$
declare
  teacher uuid := gen_random_uuid();
  other_teacher uuid := gen_random_uuid();
  student uuid := gen_random_uuid();
  outsider uuid := gen_random_uuid();
  course uuid;
  other_course uuid;
  deck uuid;
  quiz uuid;
  attempt uuid := gen_random_uuid();
  alert uuid;
  delivery record;
begin
  delete from private.teacher_activity_inbox;
  delete from private.admin_activity_email_queue;
  update private.admin_activity_email_settings set enabled = false, teacher_email_enabled = false;
  insert into auth.users (id, aud, role, email, email_confirmed_at, raw_user_meta_data)
  select id, 'authenticated', 'authenticated', id || '@example.test',
    case when id <> other_teacher then now() end,
    case when id = student then '{"name":"Test Student"}'::jsonb end
  from unnest(array[teacher, other_teacher, student, outsider]) as id;
  update public.profiles set role = 'teacher' where id in (teacher, other_teacher);
  insert into public.classes (teacher_id, name, join_code)
    values (teacher, 'Test biology', 'TE9KZA') returning id into course;
  insert into public.classes (teacher_id, name, join_code)
    values (other_teacher, 'Another class', 'TE9KZB') returning id into other_course;
  insert into public.flashcard_sets (user_id, title) values (teacher, 'Test deck') returning id into deck;
  insert into public.assignments (class_id, set_id, category) values (course, deck, 'quiz') returning id into quiz;

  insert into public.class_members (class_id, student_id) values (course, student);
  if (select count(*) from public.list_teacher_activity_inbox(teacher)
        where action = 'Student joined your class' and class_id = course and student_name = 'Test Student') <> 1
    or exists (select from public.list_teacher_activity_inbox(other_teacher))
    or exists (select from public.claim_activity_emails(true)) then
    raise exception 'Class join inbox scope or email opt-in is wrong';
  end if;

  update private.admin_activity_email_settings set teacher_email_enabled = true;
  insert into public.class_members (class_id, student_id) values (other_course, student);
  insert into public.attempts (id, user_id, set_id, assignment_id, study_type, score, total)
  values (attempt, student, deck, quiz, 'flashcard', 1, 1),
    (gen_random_uuid(), student, deck, null, 'flashcard', 1, 1),
    (gen_random_uuid(), outsider, deck, quiz, 'flashcard', 1, 1)
  on conflict do nothing;
  insert into public.attempts (id, user_id, set_id, assignment_id, study_type, score, total)
    values (attempt, student, deck, quiz, 'flashcard', 1, 1) on conflict do nothing;

  select id into strict alert from public.list_teacher_activity_inbox(teacher) where action = 'Student completed a quiz';
  perform public.mark_teacher_activity_read(other_teacher, array[alert]);
  if not exists (select from public.list_teacher_activity_inbox(teacher) where id = alert and read_at is null) then
    raise exception 'Another teacher changed the read state';
  end if;
  perform public.mark_teacher_activity_read(teacher, array[alert]);
  if (select count(*) from public.list_teacher_activity_inbox(teacher)) <> 2
    or not exists (select from public.list_teacher_activity_inbox(teacher) where id = alert and read_at is not null)
    or (select count(*) from public.list_teacher_activity_inbox(other_teacher)) <> 1
    or exists (select from public.list_teacher_activity_inbox(student)) then
    raise exception 'Wrong inbox scope for submissions, practice or retry';
  end if;

  if exists (select from public.claim_admin_activity_emails()) then raise exception 'Old worker claimed teacher email'; end if;
  select * into strict delivery from public.claim_activity_emails(true);
  if delivery.email is distinct from teacher || '@example.test' or delivery.class_id is distinct from course
    or delivery.actor_id is not null or delivery.action <> 'Student completed a quiz' then
    raise exception 'Wrong verified email recipient or teacher email payload';
  end if;
  perform public.finish_admin_activity_email(delivery.id, delivery.lease, 'accepted', 60);

  insert into public.attempts (id, user_id, set_id, assignment_id, study_type, score, total)
    values (gen_random_uuid(), student, deck, quiz, 'flashcard', 1, 1);
  if not exists (select from private.admin_activity_email_queue where recipient_id = teacher and status = 'pending') then
    raise exception 'A new attempt did not queue a fresh email';
  end if;
  delete from public.class_members where class_id = course and student_id = student;
  if exists (select from public.list_teacher_activity_inbox(teacher))
    or exists (select from private.admin_activity_email_queue where recipient_id = teacher)
    or exists (select from public.claim_activity_emails(true)) then
    raise exception 'Former student alerts were retained';
  end if;

  update public.profiles set role = 'student' where id = other_teacher;
  if exists (select from public.list_teacher_activity_inbox(other_teacher))
    or has_table_privilege('authenticated', 'private.teacher_activity_inbox', 'select')
    or has_function_privilege('authenticated', 'public.list_teacher_activity_inbox(uuid)', 'execute')
    or has_function_privilege('authenticated', 'public.mark_teacher_activity_read(uuid,uuid[])', 'execute')
    or has_function_privilege('anon', 'public.claim_activity_emails(boolean)', 'execute') then
    raise exception 'Teacher inbox permissions are incorrect';
  end if;
end;
$$;

rollback;
