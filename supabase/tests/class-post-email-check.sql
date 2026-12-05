-- Verify recipient scoping for new class posts. Fixtures roll back.
begin;

do $$
declare
  teacher uuid := gen_random_uuid();
  other_teacher uuid := gen_random_uuid();
  student uuid := gen_random_uuid();
  unconfirmed uuid := gen_random_uuid();
  late_student uuid := gen_random_uuid();
  admin_member uuid := gen_random_uuid();
  classroom uuid;
  deck uuid;
  assignment_id uuid;
  file_id uuid;
  student_email text := 'student-' || student || '@example.test';
  recipients text[];
begin
  insert into auth.users (id, aud, role, email, email_confirmed_at)
  select id, 'authenticated', 'authenticated',
    case when id = student then upper(student_email) else id || '@example.test' end,
    case when id <> unconfirmed then now() end
  from unnest(array[teacher, other_teacher, student, unconfirmed, late_student, admin_member]) as id;
  update public.profiles set role = 'teacher' where id in (teacher, other_teacher);
  update public.profiles set role = 'admin' where id = admin_member;

  insert into public.classes (teacher_id, name, join_code)
    values (teacher, 'Email test', 'E4M7PQ') returning id into classroom;
  insert into public.class_members (class_id, student_id, joined_at)
    select classroom, id, now() - interval '2 hours'
    from unnest(array[student, unconfirmed, admin_member]) as id;
  insert into public.class_members (class_id, student_id) values (classroom, late_student);
  insert into public.flashcard_sets (user_id, title) values (teacher, 'Email test') returning id into deck;
  insert into public.assignments (class_id, set_id, created_at)
    values (classroom, deck, now() - interval '1 hour') returning id into assignment_id;
  insert into public.class_files (class_id, name, content_base64, created_at)
    values (classroom, 'Test.txt', 'dGVzdA==', now() - interval '1 hour') returning id into file_id;

  select array_agg(email) into recipients
  from public.class_post_email_recipients(teacher, classroom, assignment_id, 'assignment');
  if recipients is distinct from array[student_email] then raise exception 'Wrong assignment recipients'; end if;
  select array_agg(email) into recipients
  from public.class_post_email_recipients(teacher, classroom, file_id, 'file');
  if recipients is distinct from array[student_email] then raise exception 'Wrong class file recipients'; end if;

  if exists (select from public.class_post_email_recipients(other_teacher, classroom, assignment_id, 'assignment'))
    or exists (select from public.class_post_email_recipients(teacher, classroom, file_id, 'assignment'))
    or exists (select from public.class_post_email_recipients(teacher, classroom, file_id, 'file', student_email)) then
    raise exception 'A foreign, wrong-kind, or already paged post returned a recipient';
  end if;
  if has_function_privilege('authenticated', 'public.class_post_email_recipients(uuid,uuid,uuid,text,text)', 'execute')
    or has_function_privilege('anon', 'public.class_post_email_recipients(uuid,uuid,uuid,text,text)', 'execute')
    or not has_function_privilege('service_role', 'public.class_post_email_recipients(uuid,uuid,uuid,text,text)', 'execute') then
    raise exception 'Recipient lookup grants are wrong';
  end if;

  delete from public.class_members where class_id = classroom and student_id = student;
  if exists (select from public.class_post_email_recipients(teacher, classroom, assignment_id, 'assignment')) then
    raise exception 'A former class member still receives email';
  end if;
end $$;

select 'Class post email checks passed' as result;
rollback;
