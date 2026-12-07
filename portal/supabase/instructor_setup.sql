-- Paste this whole file into Supabase → SQL Editor → New query → Run (click Run query on the warning).

-- LifeChanger Tutors — instructors.
-- An admin assigns instructors to courses. An instructor can then build those courses' content
-- (modules, lessons, videos, notes, past questions), write CBT tests for them, and follow their students' progress.
-- Instructors cannot change prices, publish or delete courses, see payments, or touch other courses.
-- Safe to run more than once.

create table if not exists public.course_instructors (
  course_id uuid not null references public.courses(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  assigned_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  primary key (course_id, user_id)
);
create index if not exists course_instructors_user_idx on public.course_instructors(user_id);
alter table public.course_instructors enable row level security;
drop policy if exists course_instructors_read on public.course_instructors;
create policy course_instructors_read on public.course_instructors for select to authenticated
  using (user_id = auth.uid() or public.has_role('admin'));

create or replace function public.is_course_instructor(_course uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select _course is not null and exists (select 1 from public.course_instructors where course_id = _course and user_id = auth.uid())
$$;
grant execute on function public.is_course_instructor(uuid) to authenticated;

-- ───────────────────────── Course content ─────────────────────────
drop policy if exists courses_instructor_read on public.courses;
create policy courses_instructor_read on public.courses for select to authenticated using (public.is_course_instructor(id));

drop policy if exists course_modules_instructor_write on public.course_modules;
create policy course_modules_instructor_write on public.course_modules for all to authenticated
  using (public.is_course_instructor(course_id)) with check (public.is_course_instructor(course_id));

drop policy if exists lessons_instructor_write on public.lessons;
create policy lessons_instructor_write on public.lessons for all to authenticated
  using (public.is_course_instructor(course_id)) with check (public.is_course_instructor(course_id));

drop policy if exists lesson_media_instructor_write on public.lesson_media;
create policy lesson_media_instructor_write on public.lesson_media for all to authenticated
  using (exists (select 1 from public.lessons l where l.id = lesson_id and public.is_course_instructor(l.course_id)))
  with check (exists (select 1 from public.lessons l where l.id = lesson_id and public.is_course_instructor(l.course_id)));

drop policy if exists learning_materials_instructor_write on public.learning_materials;
create policy learning_materials_instructor_write on public.learning_materials for all to authenticated
  using (public.is_course_instructor(course_id)) with check (public.is_course_instructor(course_id));

-- Files: <course_id>/<file> in the private bucket, only for the instructor's own courses.
drop policy if exists materials_instructor_write on storage.objects;
create policy materials_instructor_write on storage.objects for insert to authenticated
  with check (bucket_id = 'learning-materials' and exists (select 1 from public.course_instructors ci
              where ci.user_id = auth.uid() and ci.course_id::text = (storage.foldername(name))[1]));
drop policy if exists materials_instructor_update on storage.objects;
create policy materials_instructor_update on storage.objects for update to authenticated
  using (bucket_id = 'learning-materials' and exists (select 1 from public.course_instructors ci
         where ci.user_id = auth.uid() and ci.course_id::text = (storage.foldername(name))[1]));
drop policy if exists materials_instructor_delete on storage.objects;
create policy materials_instructor_delete on storage.objects for delete to authenticated
  using (bucket_id = 'learning-materials' and exists (select 1 from public.course_instructors ci
         where ci.user_id = auth.uid() and ci.course_id::text = (storage.foldername(name))[1]));
drop policy if exists materials_instructor_read on storage.objects;
create policy materials_instructor_read on storage.objects for select to authenticated
  using (bucket_id = 'learning-materials' and exists (select 1 from public.course_instructors ci
         where ci.user_id = auth.uid() and ci.course_id::text = (storage.foldername(name))[1]));

-- ───────────────────────── CBT ─────────────────────────
-- Instructors only see and edit tests that belong to one of their courses (tests with no course stay admin-only).
drop policy if exists exams_read on public.examinations;
create policy exams_read on public.examinations for select to authenticated
  using (is_published or public.has_role('admin') or public.is_course_instructor(course_id));
drop policy if exists examinations_instructor_write on public.examinations;
create policy examinations_instructor_write on public.examinations for all to authenticated
  using (public.is_course_instructor(course_id)) with check (public.is_course_instructor(course_id));

drop policy if exists questions_staff on public.questions;
create policy questions_staff on public.questions for select to authenticated
  using (public.has_role('admin') or exists (select 1 from public.examinations e where e.id = examination_id and public.is_course_instructor(e.course_id)));
drop policy if exists questions_instructor_delete on public.questions;
create policy questions_instructor_delete on public.questions for delete to authenticated
  using (exists (select 1 from public.examinations e where e.id = examination_id and public.is_course_instructor(e.course_id)));

drop policy if exists options_staff on public.question_options;
create policy options_staff on public.question_options for select to authenticated
  using (public.has_role('admin') or exists (select 1 from public.questions q join public.examinations e on e.id = q.examination_id
                                             where q.id = question_id and public.is_course_instructor(e.course_id)));

-- Admin, or an instructor of the course the test belongs to.
create or replace function public._require_exam_editor(_exam uuid) returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if public.has_role('admin') then return; end if;
  if not exists (select 1 from public.examinations e where e.id = _exam and public.is_course_instructor(e.course_id)) then
    raise exception 'You can only edit tests for your own courses';
  end if;
end $$;
revoke execute on function public._require_exam_editor(uuid) from public, anon, authenticated;

create or replace function public.admin_exam_questions(_exam uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform public._require_exam_editor(_exam);
  return coalesce((select jsonb_agg(jsonb_build_object('id', q.id, 'body', q.body, 'explanation', q.explanation, 'position', q.position,
      'options', (select jsonb_agg(jsonb_build_object('id', o.id, 'label', o.label, 'body', o.body, 'is_correct', o.is_correct) order by o.label)
                  from public.question_options o where o.question_id = q.id)) order by q.position)
    from public.questions q where q.examination_id = _exam), '[]');
end $$;

create or replace function public.admin_save_question(_exam uuid, _question uuid, _body text, _explanation text, _options jsonb, _correct text)
returns uuid language plpgsql security definer set search_path = public as $$
declare _id uuid; o jsonb;
begin
  perform public._require_exam_editor(_exam);
  if coalesce(trim(_body), '') = '' then raise exception 'Write the question'; end if;
  if jsonb_array_length(_options) < 2 then raise exception 'Give at least two options'; end if;
  if not exists (select 1 from jsonb_array_elements(_options) x where x->>'label' = _correct and coalesce(trim(x->>'body'), '') <> '') then
    raise exception 'Choose which option is correct';
  end if;
  if _question is null then
    insert into public.questions (examination_id, body, explanation, position)
    values (_exam, trim(_body), nullif(trim(_explanation), ''), coalesce((select max(position) + 1 from public.questions where examination_id = _exam), 1))
    returning id into _id;
  else
    update public.questions set body = trim(_body), explanation = nullif(trim(_explanation), '') where id = _question and examination_id = _exam returning id into _id;
    if _id is null then raise exception 'Question not found'; end if;
    delete from public.question_options where question_id = _id;
  end if;
  for o in select * from jsonb_array_elements(_options) loop
    if coalesce(trim(o->>'body'), '') <> '' then
      insert into public.question_options (question_id, label, body, is_correct) values (_id, o->>'label', trim(o->>'body'), o->>'label' = _correct);
    end if;
  end loop;
  return _id;
end $$;

-- ───────────────────────── Instructor views ─────────────────────────
-- Students of a course: anyone who bought it on its own, has watched a lesson, or took one of its tests.
create or replace function public._course_student_ids(_course uuid) returns setof uuid
language sql stable security definer set search_path = public as $$
  select user_id from public.access_entitlements where course_id = _course and status = 'active'
  union select user_id from public.lesson_progress where course_id = _course
  union select a.user_id from public.examination_attempts a join public.examinations e on e.id = a.examination_id where e.course_id = _course
$$;
revoke execute on function public._course_student_ids(uuid) from public, anon, authenticated;

create or replace function public.instructor_courses()
returns table (id uuid, slug text, title text, is_published boolean, thumbnail_url text, modules int, lessons int, lessons_without_video int,
               materials int, tests int, students int, avg_completion int, updated_at timestamptz)
language sql stable security definer set search_path = public as $$
  select c.id, c.slug, c.title, c.is_published, c.thumbnail_url,
    (select count(*)::int from public.course_modules m where m.course_id = c.id),
    (select count(*)::int from public.lessons l where l.course_id = c.id),
    (select count(*)::int from public.lessons l where l.course_id = c.id and not exists (select 1 from public.lesson_media lm where lm.lesson_id = l.id)),
    (select count(*)::int from public.learning_materials lm where lm.course_id = c.id),
    (select count(*)::int from public.examinations e where e.course_id = c.id),
    (select count(*)::int from public._course_student_ids(c.id)),
    coalesce((select round(avg(pct))::int from (
       select 100.0 * count(*) filter (where p.completed_at is not null) / nullif((select count(*) from public.lessons l where l.course_id = c.id), 0) as pct
       from public.lesson_progress p where p.course_id = c.id group by p.user_id) s), 0),
    c.updated_at
  from public.courses c join public.course_instructors ci on ci.course_id = c.id and ci.user_id = auth.uid()
  order by c.title
$$;

create or replace function public.instructor_course_students(_course uuid)
returns table (user_id uuid, full_name text, class_name text, completed int, total int, last_active timestamptz, tests_taken int, avg_score int)
language plpgsql stable security definer set search_path = public as $$
begin
  if not (public.is_course_instructor(_course) or public.has_role('admin')) then raise exception 'You can only see students of your own courses'; end if;
  return query
    select s.id, coalesce(p.full_name, 'Student'), p.class_name,
      (select count(*)::int from public.lesson_progress lp where lp.user_id = s.id and lp.course_id = _course and lp.completed_at is not null),
      (select count(*)::int from public.lessons l where l.course_id = _course),
      (select max(lp.updated_at) from public.lesson_progress lp where lp.user_id = s.id and lp.course_id = _course),
      (select count(*)::int from public.examination_attempts a join public.examinations e on e.id = a.examination_id
        where a.user_id = s.id and e.course_id = _course and a.status = 'submitted'),
      (select round(avg(a.score_percent))::int from public.examination_attempts a join public.examinations e on e.id = a.examination_id
        where a.user_id = s.id and e.course_id = _course and a.status = 'submitted')
    from (select distinct x as id from public._course_student_ids(_course) x) s
    left join public.profiles p on p.id = s.id
    order by 6 desc nulls last, 2;
end $$;

grant execute on function public.instructor_courses(), public.instructor_course_students(uuid) to authenticated;

-- ───────────────────────── Admin: assign instructors ─────────────────────────
create or replace function public.admin_course_instructors(_course uuid)
returns table (user_id uuid, full_name text, email text)
language plpgsql stable security definer set search_path = public as $$
begin
  perform public._require_admin();
  return query select u.id, coalesce(p.full_name, ''), u.email::text
    from public.course_instructors ci join auth.users u on u.id = ci.user_id left join public.profiles p on p.id = u.id
    where ci.course_id = _course order by 2;
end $$;

create or replace function public.admin_set_course_instructor(_course uuid, _email text, _on boolean) returns uuid
language plpgsql security definer set search_path = public as $$
declare _uid uuid;
begin
  perform public._require_admin();
  select id into _uid from auth.users where lower(email) = lower(trim(_email));
  if _uid is null then raise exception 'No account uses %. Ask the instructor to register on the portal first, then add them.', trim(_email); end if;
  if _on then
    insert into public.user_roles (user_id, role) values (_uid, 'instructor') on conflict do nothing;
    insert into public.course_instructors (course_id, user_id, assigned_by) values (_course, _uid, auth.uid()) on conflict do nothing;
    insert into public.notifications (user_id, title, body, link)
    select _uid, 'You’re an instructor on ' || c.title, 'Open your instructor dashboard to add lessons, notes and tests.', '/instructor/courses/' || c.id
    from public.courses c where c.id = _course;
  else
    delete from public.course_instructors where course_id = _course and user_id = _uid;
    if not exists (select 1 from public.course_instructors where user_id = _uid) then
      delete from public.user_roles where user_id = _uid and role = 'instructor';
    end if;
  end if;
  perform public._audit(case when _on then 'assign_instructor' else 'unassign_instructor' end, 'course', _course::text,
                        jsonb_build_object('email', trim(_email)));
  return _uid;
end $$;

grant execute on function public.admin_course_instructors(uuid), public.admin_set_course_instructor(uuid, text, boolean) to authenticated;

notify pgrst, 'reload schema';
