-- LifeChanger Tutors — CERTIFICATES (issued automatically on course completion; public check at /verify)
-- Paste this whole file into Supabase → SQL Editor → New query, then click Run (and "Run query" on the warning).
-- Safe to run more than once.

-- Certificates of completion.
-- Issued automatically the moment a student completes every lesson of a course and passes every published CBT
-- test that belongs to it. Anyone can check one with its code at /verify. Admins can issue or revoke by hand.
-- Re-runnable.

alter table public.certificates
  add column if not exists class_name text,
  add column if not exists issued_by uuid references auth.users(id),
  add column if not exists revoked_at timestamptz,
  add column if not exists revoke_reason text;

-- Has the student finished the course? (at least one lesson, all lessons completed, all course tests passed)
create or replace function public._course_complete(_user uuid, _course uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.lessons where course_id = _course)
     and not exists (
       select 1 from public.lessons l
       where l.course_id = _course
         and not exists (select 1 from public.lesson_progress p where p.user_id = _user and p.lesson_id = l.id and p.completed_at is not null))
     and not exists (
       select 1 from public.examinations e
       where e.course_id = _course and e.is_published
         and not exists (select 1 from public.examination_attempts a
                         where a.user_id = _user and a.examination_id = e.id and a.submitted_at is not null
                           and coalesce(a.score_percent, 0) >= e.pass_mark))
$$;

create or replace function public._issue_certificate(_user uuid, _course uuid, _by uuid default null) returns text
language plpgsql security definer set search_path = public as $$
declare _code text; _name text; _class text; _title text; _email text; _id uuid;
begin
  select certificate_code into _code from public.certificates where user_id = _user and course_id = _course;
  if _code is not null then return _code; end if;
  select coalesce(nullif(trim(p.full_name), ''), 'Student'), p.class_name, u.email into _name, _class, _email
    from auth.users u left join public.profiles p on p.id = u.id where u.id = _user;
  select title into _title from public.courses where id = _course;
  if _title is null then raise exception 'Course not found'; end if;
  insert into public.certificates (user_id, course_id, student_name, course_title, class_name, issued_by)
  values (_user, _course, _name, _title, _class, _by)
  on conflict (user_id, course_id) do nothing
  returning id, certificate_code into _id, _code;
  if _id is null then   -- issued at the same moment by another call
    select certificate_code into _code from public.certificates where user_id = _user and course_id = _course;
    return _code;
  end if;
  insert into public.notifications (user_id, kind, title, body, link)
  values (_user, 'certificate', 'You earned a certificate! 🎓', 'Congratulations on completing ' || _title || '. Download your certificate.', '/certificate/' || _code);
  perform public._queue_email(_email, _name, 'certificate_issued',
    jsonb_build_object('student', _name, 'course', _title, 'code', _code, 'when', public._lagos_time(now())), 'certificate:' || _id);
  return _code;
end $$;
revoke execute on function public._issue_certificate(uuid, uuid, uuid), public._course_complete(uuid, uuid) from public, anon, authenticated;

-- Issue automatically when the last lesson is completed or the last course test is passed.
create or replace function public._certificate_on_progress() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.completed_at is not null and public._course_complete(new.user_id, new.course_id) then
    perform public._issue_certificate(new.user_id, new.course_id);
  end if;
  return null;
end $$;
drop trigger if exists lesson_progress_certificate on public.lesson_progress;
create trigger lesson_progress_certificate after insert or update of completed_at on public.lesson_progress
  for each row execute function public._certificate_on_progress();

create or replace function public._certificate_on_attempt() returns trigger
language plpgsql security definer set search_path = public as $$
declare _course uuid;
begin
  if new.submitted_at is null then return null; end if;
  select course_id into _course from public.examinations where id = new.examination_id;
  if _course is not null and public._course_complete(new.user_id, _course) then
    perform public._issue_certificate(new.user_id, _course);
  end if;
  return null;
end $$;
drop trigger if exists attempts_certificate on public.examination_attempts;
create trigger attempts_certificate after insert or update of submitted_at, score_percent on public.examination_attempts
  for each row execute function public._certificate_on_attempt();

-- Public check: name, course, class, date and whether it is still valid. Nothing else about the student.
drop function if exists public.verify_certificate(text);
create function public.verify_certificate(_code text)
returns table (certificate_code text, student_name text, course_title text, class_name text, issued_at timestamptz, revoked boolean)
language sql stable security definer set search_path = public as $$
  select c.certificate_code, c.student_name, c.course_title, c.class_name, c.issued_at, c.revoked_at is not null
  from public.certificates c where c.certificate_code = upper(regexp_replace(coalesce(_code, ''), '[^A-Za-z0-9]', '', 'g'))
$$;
grant execute on function public.verify_certificate(text) to anon, authenticated;

-- Admin: issue by hand (e.g. a course finished offline) or revoke / restore.
create or replace function public.admin_issue_certificate(_user uuid, _course uuid) returns text
language plpgsql security definer set search_path = public as $$
declare _code text;
begin
  perform public._require_admin();
  _code := public._issue_certificate(_user, _course, auth.uid());
  update public.certificates set revoked_at = null, revoke_reason = null where certificate_code = _code;
  perform public._audit('certificate.issue', 'certificate', _code, jsonb_build_object('user', _user, 'course', _course));
  return _code;
end $$;

create or replace function public.admin_revoke_certificate(_code text, _revoke boolean, _reason text default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public._require_admin();
  update public.certificates
     set revoked_at = case when _revoke then now() else null end,
         revoke_reason = case when _revoke then nullif(trim(_reason), '') else null end
   where certificate_code = upper(trim(_code));
  if not found then raise exception 'Certificate not found'; end if;
  perform public._audit(case when _revoke then 'certificate.revoke' else 'certificate.restore' end, 'certificate', upper(trim(_code)), jsonb_build_object('reason', _reason));
end $$;
grant execute on function public.admin_issue_certificate(uuid, uuid), public.admin_revoke_certificate(text, boolean, text) to authenticated;

-- Students who already finished a course before this existed get their certificate now.
do $$ declare r record; begin
  for r in select distinct p.user_id, p.course_id from public.lesson_progress p
           where p.completed_at is not null and public._course_complete(p.user_id, p.course_id)
             and not exists (select 1 from public.certificates c where c.user_id = p.user_id and c.course_id = p.course_id)
  loop perform public._issue_certificate(r.user_id, r.course_id); end loop;
end $$;

notify pgrst, 'reload schema';
