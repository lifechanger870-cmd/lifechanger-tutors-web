-- LifeChanger Tutors — ONE-TIME DATABASE SETUP
-- Paste this whole file into Supabase → SQL Editor → New query, then click Run. Run it once only.
-- It is the two migrations + seed data + a fix for accounts created before the tables existed.

-- LifeChanger Tutors — Phase 1/2 core schema (student side)
-- Users, roles, academic content, access entitlements, progress, payments (read side),
-- tutoring bookings (read side), notifications and certificates.
-- Money is stored in kobo (integer). Times are timestamptz.

create extension if not exists pgcrypto;

-- ───────────────────────── Enums ─────────────────────────
create type public.app_role as enum ('student','parent','tutor','instructor','admin');
create type public.entitlement_scope as enum ('course','all_courses');
create type public.entitlement_status as enum ('active','suspended','revoked');
create type public.purchase_status as enum ('pending','paid','failed','refunded');
create type public.purchase_kind as enum ('course','package','plan','exam_package');
create type public.attempt_status as enum ('in_progress','submitted');
create type public.booking_status as enum ('pending_payment','pending_tutor_confirmation','confirmed','reschedule_requested','in_progress','completed','cancelled','disputed','refunded');
create type public.lesson_mode as enum ('online','physical');
create type public.video_provider as enum ('url','bunny','mux','youtube');

-- ───────────────────────── Helpers ─────────────────────────
create or replace function public.set_updated_at() returns trigger
language plpgsql as $$ begin new.updated_at = now(); return new; end $$;

-- ───────────────────────── Users ─────────────────────────
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null default '',
  email text,
  phone text,
  avatar_url text,
  school text,
  education_level text,
  class_name text,
  subjects_of_interest text[] not null default '{}',
  exam_targets text[] not null default '{}',
  timezone text not null default 'Africa/Lagos',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger profiles_updated before update on public.profiles for each row execute function public.set_updated_at();

create table public.user_roles (
  user_id uuid not null references auth.users(id) on delete cascade,
  role public.app_role not null,
  created_at timestamptz not null default now(),
  primary key (user_id, role)
);

create table public.parent_student_links (
  parent_id uuid not null references auth.users(id) on delete cascade,
  student_id uuid not null references auth.users(id) on delete cascade,
  approved boolean not null default false,
  created_at timestamptz not null default now(),
  primary key (parent_id, student_id),
  check (parent_id <> student_id)
);

create or replace function public.has_role(_role public.app_role) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.user_roles where user_id = auth.uid() and role = _role)
$$;

create or replace function public.is_parent_of(_student uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.parent_student_links
                 where parent_id = auth.uid() and student_id = _student and approved)
$$;

-- New sign-ups: create a profile and give the role they chose (student or parent only;
-- tutor, instructor and admin roles are granted by an administrator).
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare _role public.app_role;
begin
  _role := case when new.raw_user_meta_data->>'role' = 'parent' then 'parent'::public.app_role else 'student'::public.app_role end;
  insert into public.profiles (id, full_name, email, phone, education_level, class_name)
  values (new.id,
          coalesce(new.raw_user_meta_data->>'full_name',''),
          new.email,
          new.raw_user_meta_data->>'phone',
          new.raw_user_meta_data->>'education_level',
          new.raw_user_meta_data->>'class_name');
  insert into public.user_roles (user_id, role) values (new.id, _role);
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();

-- ───────────────────────── Academic structure ─────────────────────────
create table public.programmes (
  id uuid primary key default gen_random_uuid(),
  slug text unique not null,
  name text not null,
  description text,
  position int not null default 0
);
create table public.classes (
  id uuid primary key default gen_random_uuid(),
  programme_id uuid not null references public.programmes(id) on delete cascade,
  name text not null,
  position int not null default 0,
  unique (programme_id, name)
);
create table public.departments (
  id uuid primary key default gen_random_uuid(),
  programme_id uuid not null references public.programmes(id) on delete cascade,
  name text not null,
  unique (programme_id, name)
);
create table public.subjects (
  id uuid primary key default gen_random_uuid(),
  slug text unique not null,
  name text not null
);

create table public.courses (
  id uuid primary key default gen_random_uuid(),
  slug text unique not null,
  title text not null,
  description text not null default '',
  objectives text[] not null default '{}',
  programme_id uuid not null references public.programmes(id),
  class_id uuid references public.classes(id),
  department_id uuid references public.departments(id),
  subject_id uuid references public.subjects(id),
  exam_body text,
  course_type text not null default 'subject' check (course_type in ('subject','package','exam')),
  instructor_id uuid references auth.users(id),
  instructor_name text,
  thumbnail_url text,
  price_kobo int not null default 0 check (price_kobo >= 0),
  access_days int check (access_days is null or access_days > 0), -- null = lifetime when bought alone
  is_published boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index courses_programme_idx on public.courses(programme_id) where is_published;
create trigger courses_updated before update on public.courses for each row execute function public.set_updated_at();

create table public.course_modules (
  id uuid primary key default gen_random_uuid(),
  course_id uuid not null references public.courses(id) on delete cascade,
  title text not null,
  position int not null default 0
);
create index course_modules_course_idx on public.course_modules(course_id, position);

-- Lesson metadata is public for published courses (so the curriculum shows on the course page);
-- the video reference lives in lesson_media and is only readable with access.
create table public.lessons (
  id uuid primary key default gen_random_uuid(),
  course_id uuid not null references public.courses(id) on delete cascade,
  module_id uuid not null references public.course_modules(id) on delete cascade,
  title text not null,
  description text not null default '',
  duration_seconds int not null default 0,
  position int not null default 0,
  is_preview boolean not null default false
);
create index lessons_module_idx on public.lessons(module_id, position);
create index lessons_course_idx on public.lessons(course_id);

create table public.lesson_media (
  lesson_id uuid primary key references public.lessons(id) on delete cascade,
  provider public.video_provider not null default 'url',
  video_ref text not null  -- a URL (provider 'url'), or the provider's video id / library path
);

create table public.learning_materials (
  id uuid primary key default gen_random_uuid(),
  course_id uuid not null references public.courses(id) on delete cascade,
  lesson_id uuid references public.lessons(id) on delete cascade,
  title text not null,
  kind text not null default 'pdf' check (kind in ('pdf','doc','image','past_paper','guide','other')),
  storage_path text not null, -- path inside the private "learning-materials" bucket: <course_id>/<file>
  downloadable boolean not null default true,
  created_at timestamptz not null default now()
);

-- ───────────────────────── Plans, purchases, entitlements ─────────────────────────
create table public.subscription_plans (
  id uuid primary key default gen_random_uuid(),
  code text unique not null,         -- monthly | termly | annual
  name text not null,
  price_kobo int not null check (price_kobo >= 0),
  duration_days int not null check (duration_days > 0),
  is_active boolean not null default true
);

create table public.course_packages (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  description text,
  price_kobo int not null,
  access_days int,
  is_published boolean not null default false
);
create table public.course_package_items (
  package_id uuid references public.course_packages(id) on delete cascade,
  course_id uuid references public.courses(id) on delete cascade,
  primary key (package_id, course_id)
);

create table public.purchases (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  kind public.purchase_kind not null,
  course_id uuid references public.courses(id),
  package_id uuid references public.course_packages(id),
  plan_id uuid references public.subscription_plans(id),
  amount_kobo int not null,
  currency text not null default 'NGN',
  status public.purchase_status not null default 'pending',
  paystack_reference text unique,
  created_at timestamptz not null default now(),
  paid_at timestamptz
);
create index purchases_user_idx on public.purchases(user_id, created_at desc);

-- One row per thing bought (or granted). Never a global flag.
create table public.access_entitlements (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  scope public.entitlement_scope not null,
  course_id uuid references public.courses(id) on delete cascade,
  plan_id uuid references public.subscription_plans(id),
  label text not null,                       -- what the student sees, e.g. "Mathematics (SS2) — Monthly"
  starts_at timestamptz not null default now(),
  expires_at timestamptz,                    -- null = lifetime
  status public.entitlement_status not null default 'active',
  source_purchase_id uuid references public.purchases(id),
  granted_by uuid references auth.users(id), -- set when an admin grants manually
  created_at timestamptz not null default now(),
  check ((scope = 'course' and course_id is not null) or (scope = 'all_courses' and course_id is null))
);
create index entitlements_user_idx on public.access_entitlements(user_id, status, expires_at);

create or replace function public.has_course_access(_course uuid, _user uuid default auth.uid()) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.access_entitlements e
    where e.user_id = _user and e.status = 'active'
      and e.starts_at <= now() and (e.expires_at is null or e.expires_at > now())
      and (e.scope = 'all_courses' or e.course_id = _course)
  )
$$;

create table public.payment_transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id),
  purchase_id uuid references public.purchases(id),
  booking_id uuid,
  reference text unique not null,
  amount_kobo int not null,
  currency text not null default 'NGN',
  status text not null check (status in ('success','failed','abandoned','reversed')),
  channel text,
  purpose text not null check (purpose in ('course','package','plan','exam_package','tutoring')),
  paid_at timestamptz,
  created_at timestamptz not null default now()
);
create index payments_user_idx on public.payment_transactions(user_id, created_at desc);

-- ───────────────────────── Progress ─────────────────────────
create table public.lesson_progress (
  user_id uuid not null references auth.users(id) on delete cascade,
  lesson_id uuid not null references public.lessons(id) on delete cascade,
  course_id uuid not null references public.courses(id) on delete cascade,
  last_position_seconds int not null default 0 check (last_position_seconds >= 0),
  seconds_watched int not null default 0 check (seconds_watched >= 0),
  completed_at timestamptz,
  updated_at timestamptz not null default now(),
  primary key (user_id, lesson_id)
);
create index lesson_progress_course_idx on public.lesson_progress(user_id, course_id, updated_at desc);

-- Students write progress through this function so they can only record it for lessons they can open,
-- and watched time only ever grows by a sensible amount per call.
create or replace function public.record_lesson_progress(_lesson uuid, _position int, _watched_delta int, _completed boolean default false)
returns void language plpgsql security definer set search_path = public as $$
declare _course uuid; _preview boolean;
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  select course_id, is_preview into _course, _preview from public.lessons where id = _lesson;
  if _course is null then raise exception 'Lesson not found'; end if;
  if not (_preview or public.has_course_access(_course)) then raise exception 'No access to this course'; end if;
  insert into public.lesson_progress as lp (user_id, lesson_id, course_id, last_position_seconds, seconds_watched, completed_at)
  values (auth.uid(), _lesson, _course, greatest(_position,0), least(greatest(_watched_delta,0),120), case when _completed then now() end)
  on conflict (user_id, lesson_id) do update set
    last_position_seconds = greatest(excluded.last_position_seconds, 0),
    seconds_watched = lp.seconds_watched + least(greatest(_watched_delta,0),120),
    completed_at = coalesce(lp.completed_at, case when _completed then now() end),
    updated_at = now();
end $$;

-- Progress per course for the signed-in student (courses they can access or have started).
create or replace function public.my_course_progress()
returns table (course_id uuid, total_lessons int, completed_lessons int, seconds_watched int,
               last_lesson_id uuid, last_accessed_at timestamptz, has_access boolean)
language sql stable security definer set search_path = public as $$
  with mine as (
    select c.id from public.courses c
    where c.is_published and (public.has_course_access(c.id)
       or exists (select 1 from public.lesson_progress p where p.user_id = auth.uid() and p.course_id = c.id))
  )
  select m.id,
         (select count(*)::int from public.lessons l where l.course_id = m.id),
         (select count(*)::int from public.lesson_progress p where p.user_id = auth.uid() and p.course_id = m.id and p.completed_at is not null),
         coalesce((select sum(p.seconds_watched)::int from public.lesson_progress p where p.user_id = auth.uid() and p.course_id = m.id),0),
         (select p.lesson_id from public.lesson_progress p where p.user_id = auth.uid() and p.course_id = m.id order by p.updated_at desc limit 1),
         (select max(p.updated_at) from public.lesson_progress p where p.user_id = auth.uid() and p.course_id = m.id),
         public.has_course_access(m.id)
  from mine m
$$;

-- ───────────────────────── Tutoring (student read side; marketplace is Phase 3) ─────────────────────────
create table public.tutor_bookings (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references auth.users(id),
  tutor_id uuid not null references auth.users(id),
  tutor_name text not null,
  subject text not null,
  level text,
  mode public.lesson_mode not null,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  timezone text not null default 'Africa/Lagos',
  hourly_rate_kobo int not null,
  total_kobo int not null,
  status public.booking_status not null default 'pending_payment',
  meeting_link text,
  location_text text,
  notes text,
  created_at timestamptz not null default now(),
  check (ends_at > starts_at)
);
create index bookings_student_idx on public.tutor_bookings(student_id, starts_at);

-- ───────────────────────── Notifications & certificates ─────────────────────────
create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null default 'general',
  title text not null,
  body text,
  link text,
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index notifications_user_idx on public.notifications(user_id, created_at desc);

create table public.certificates (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id),
  course_id uuid not null references public.courses(id),
  certificate_code text unique not null default upper(substr(replace(gen_random_uuid()::text,'-',''),1,10)),
  student_name text not null,
  course_title text not null,
  issued_at timestamptz not null default now(),
  unique (user_id, course_id)
);

-- ───────────────────────── Row Level Security ─────────────────────────
alter table public.profiles enable row level security;
alter table public.user_roles enable row level security;
alter table public.parent_student_links enable row level security;
alter table public.programmes enable row level security;
alter table public.classes enable row level security;
alter table public.departments enable row level security;
alter table public.subjects enable row level security;
alter table public.courses enable row level security;
alter table public.course_modules enable row level security;
alter table public.lessons enable row level security;
alter table public.lesson_media enable row level security;
alter table public.learning_materials enable row level security;
alter table public.subscription_plans enable row level security;
alter table public.course_packages enable row level security;
alter table public.course_package_items enable row level security;
alter table public.purchases enable row level security;
alter table public.access_entitlements enable row level security;
alter table public.payment_transactions enable row level security;
alter table public.lesson_progress enable row level security;
alter table public.tutor_bookings enable row level security;
alter table public.notifications enable row level security;
alter table public.certificates enable row level security;

-- profiles: own row (read/update), linked parents read, admins read all.
create policy profiles_select on public.profiles for select to authenticated
  using (id = auth.uid() or public.is_parent_of(id) or public.has_role('admin'));
create policy profiles_update on public.profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());

create policy roles_select on public.user_roles for select to authenticated
  using (user_id = auth.uid() or public.has_role('admin'));

create policy links_select on public.parent_student_links for select to authenticated
  using (parent_id = auth.uid() or student_id = auth.uid() or public.has_role('admin'));
create policy links_parent_request on public.parent_student_links for insert to authenticated
  with check (parent_id = auth.uid() and approved = false and public.has_role('parent'));
create policy links_student_approve on public.parent_student_links for update to authenticated
  using (student_id = auth.uid()) with check (student_id = auth.uid());

-- public catalogue
create policy programmes_read on public.programmes for select to anon, authenticated using (true);
create policy classes_read on public.classes for select to anon, authenticated using (true);
create policy departments_read on public.departments for select to anon, authenticated using (true);
create policy subjects_read on public.subjects for select to anon, authenticated using (true);
create policy plans_read on public.subscription_plans for select to anon, authenticated using (is_active);
create policy packages_read on public.course_packages for select to anon, authenticated using (is_published);
create policy package_items_read on public.course_package_items for select to anon, authenticated using (true);
create policy courses_read on public.courses for select to anon, authenticated
  using (is_published or public.has_role('admin') or instructor_id = auth.uid());
create policy modules_read on public.course_modules for select to anon, authenticated
  using (exists (select 1 from public.courses c where c.id = course_id and (c.is_published or public.has_role('admin') or c.instructor_id = auth.uid())));
create policy lessons_read on public.lessons for select to anon, authenticated
  using (exists (select 1 from public.courses c where c.id = course_id and (c.is_published or public.has_role('admin') or c.instructor_id = auth.uid())));

-- protected content
create policy media_read on public.lesson_media for select to authenticated
  using (exists (select 1 from public.lessons l where l.id = lesson_id
                 and (l.is_preview or public.has_course_access(l.course_id) or public.has_role('admin'))));
create policy materials_read on public.learning_materials for select to authenticated
  using (public.has_course_access(course_id) or public.has_role('admin'));

-- the student's own records (writes happen in server functions / Edge Functions with the service role)
create policy purchases_own on public.purchases for select to authenticated
  using (user_id = auth.uid() or public.is_parent_of(user_id) or public.has_role('admin'));
create policy entitlements_own on public.access_entitlements for select to authenticated
  using (user_id = auth.uid() or public.is_parent_of(user_id) or public.has_role('admin'));
create policy payments_own on public.payment_transactions for select to authenticated
  using (user_id = auth.uid() or public.is_parent_of(user_id) or public.has_role('admin'));
create policy progress_own on public.lesson_progress for select to authenticated
  using (user_id = auth.uid() or public.is_parent_of(user_id) or public.has_role('admin'));
create policy bookings_student on public.tutor_bookings for select to authenticated
  using (student_id = auth.uid() or tutor_id = auth.uid() or public.is_parent_of(student_id) or public.has_role('admin'));
create policy notifications_own on public.notifications for select to authenticated using (user_id = auth.uid());
create policy notifications_mark_read on public.notifications for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy certificates_own on public.certificates for select to authenticated
  using (user_id = auth.uid() or public.is_parent_of(user_id) or public.has_role('admin'));

-- Students may only change read_at on notifications and their own profile fields.
revoke update on public.notifications from authenticated;
grant update (read_at) on public.notifications to authenticated;
revoke update on public.profiles from authenticated;
grant update (full_name, phone, avatar_url, school, education_level, class_name, subjects_of_interest, exam_targets, timezone)
  on public.profiles to authenticated;

-- Public certificate check (code → name, course, date only).
create or replace function public.verify_certificate(_code text)
returns table (student_name text, course_title text, issued_at timestamptz)
language sql stable security definer set search_path = public as $$
  select student_name, course_title, issued_at from public.certificates where certificate_code = upper(trim(_code))
$$;

grant execute on function public.verify_certificate(text) to anon, authenticated;
grant execute on function public.record_lesson_progress(uuid,int,int,boolean) to authenticated;
grant execute on function public.my_course_progress() to authenticated;
grant execute on function public.has_course_access(uuid,uuid) to authenticated;
revoke execute on function public.has_course_access(uuid,uuid) from anon;

-- ───────────────────────── Storage: private learning materials ─────────────────────────
insert into storage.buckets (id, name, public) values ('learning-materials','learning-materials', false)
  on conflict (id) do nothing;
insert into storage.buckets (id, name, public) values ('avatars','avatars', true)
  on conflict (id) do nothing;

-- files are stored as <course_id>/<filename>; students with access can create signed URLs to read them
create policy materials_storage_read on storage.objects for select to authenticated
  using (bucket_id = 'learning-materials'
         and exists (select 1 from public.learning_materials m
                     where m.storage_path = name and m.downloadable and public.has_course_access(m.course_id)));
create policy avatars_own_write on storage.objects for insert to authenticated
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);
create policy avatars_own_update on storage.objects for update to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);

-- LifeChanger Tutors — CBT examinations with server-side scoring.
-- Students never read question_options.is_correct directly: they get questions through
-- get_exam_paper() while an attempt is open, and correct answers only through
-- get_attempt_review() after they submit.

create table public.examinations (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  exam_body text not null,                  -- WAEC | NECO | JAMB | BECE | Common Entrance | IJMB | ...
  subject_id uuid references public.subjects(id),
  course_id uuid references public.courses(id), -- set when the exam belongs to a paid course
  description text,
  duration_minutes int not null check (duration_minutes between 1 and 600),
  pass_mark int not null default 50 check (pass_mark between 0 and 100),
  shuffle_questions boolean not null default true,
  is_published boolean not null default false,
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now()
);

create table public.questions (
  id uuid primary key default gen_random_uuid(),
  examination_id uuid not null references public.examinations(id) on delete cascade,
  body text not null,
  explanation text,
  position int not null default 0
);
create index questions_exam_idx on public.questions(examination_id, position);

create table public.question_options (
  id uuid primary key default gen_random_uuid(),
  question_id uuid not null references public.questions(id) on delete cascade,
  label char(1) not null check (label in ('A','B','C','D','E')),
  body text not null,
  is_correct boolean not null default false,
  unique (question_id, label)
);
-- exactly one correct option per question
create unique index one_correct_option on public.question_options(question_id) where is_correct;

create table public.examination_attempts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  examination_id uuid not null references public.examinations(id) on delete cascade,
  question_order uuid[] not null,
  started_at timestamptz not null default now(),
  deadline_at timestamptz not null,
  submitted_at timestamptz,
  status public.attempt_status not null default 'in_progress',
  total_questions int not null,
  correct_count int,
  incorrect_count int,
  unanswered_count int,
  score_percent numeric(5,2),
  time_spent_seconds int
);
create index attempts_user_idx on public.examination_attempts(user_id, started_at desc);

create table public.examination_answers (
  attempt_id uuid not null references public.examination_attempts(id) on delete cascade,
  question_id uuid not null references public.questions(id) on delete cascade,
  option_id uuid references public.question_options(id),
  answered_at timestamptz not null default now(),
  primary key (attempt_id, question_id)
);

alter table public.examinations enable row level security;
alter table public.questions enable row level security;
alter table public.question_options enable row level security;
alter table public.examination_attempts enable row level security;
alter table public.examination_answers enable row level security;

-- Students see the list of published exams; questions and options only through the functions below.
create policy exams_read on public.examinations for select to authenticated
  using (is_published or public.has_role('admin') or public.has_role('instructor'));
create policy questions_staff on public.questions for select to authenticated
  using (public.has_role('admin') or public.has_role('instructor'));
create policy options_staff on public.question_options for select to authenticated
  using (public.has_role('admin') or public.has_role('instructor'));
create policy attempts_read on public.examination_attempts for select to authenticated
  using (user_id = auth.uid() or public.is_parent_of(user_id) or public.has_role('admin'));
create policy answers_read on public.examination_answers for select to authenticated
  using (exists (select 1 from public.examination_attempts a where a.id = attempt_id and a.user_id = auth.uid()));

create or replace function public.can_take_exam(_exam uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.examinations e where e.id = _exam and e.is_published
                 and (e.course_id is null or public.has_course_access(e.course_id)))
$$;

-- Finish an attempt and score it. Internal: called by submit_exam and when an expired attempt is touched.
create or replace function public._finalise_attempt(_attempt uuid) returns void
language plpgsql security definer set search_path = public as $$
declare a public.examination_attempts; _correct int; _answered int;
begin
  select * into a from public.examination_attempts where id = _attempt for update;
  if a.status = 'submitted' then return; end if;
  select count(*) filter (where o.is_correct), count(ans.option_id)
    into _correct, _answered
  from public.examination_answers ans
  left join public.question_options o on o.id = ans.option_id
  where ans.attempt_id = _attempt;
  update public.examination_attempts set
    status = 'submitted',
    submitted_at = least(now(), a.deadline_at),
    correct_count = _correct,
    incorrect_count = _answered - _correct,
    unanswered_count = a.total_questions - _answered,
    score_percent = case when a.total_questions = 0 then 0 else round(_correct * 100.0 / a.total_questions, 2) end,
    time_spent_seconds = extract(epoch from (least(now(), a.deadline_at) - a.started_at))::int
  where id = _attempt;
  insert into public.notifications (user_id, kind, title, body, link)
  select a.user_id, 'result', 'Result ready: ' || e.title,
         'You scored ' || round(_correct * 100.0 / greatest(a.total_questions,1)) || '%.',
         '/student/cbt/result/' || a.id
  from public.examinations e where e.id = a.examination_id;
end $$;

-- Start (or resume) an attempt. Returns the attempt id.
create or replace function public.start_exam(_exam uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare _id uuid; _e public.examinations; _order uuid[];
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  if not public.can_take_exam(_exam) then raise exception 'This examination is not available to you'; end if;
  -- close any open attempt whose time is up
  perform public._finalise_attempt(id) from public.examination_attempts
    where user_id = auth.uid() and examination_id = _exam and status = 'in_progress' and deadline_at <= now();
  select id into _id from public.examination_attempts
    where user_id = auth.uid() and examination_id = _exam and status = 'in_progress' limit 1;
  if _id is not null then return _id; end if;
  select * into _e from public.examinations where id = _exam;
  select case when _e.shuffle_questions then array_agg(id order by random()) else array_agg(id order by position) end
    into _order from public.questions where examination_id = _exam;
  if _order is null then raise exception 'This examination has no questions yet'; end if;
  insert into public.examination_attempts (user_id, examination_id, question_order, deadline_at, total_questions)
  values (auth.uid(), _exam, _order, now() + make_interval(mins => _e.duration_minutes), array_length(_order,1))
  returning id into _id;
  return _id;
end $$;

-- The paper for an open attempt: questions in the attempt's order, options WITHOUT the correct flag,
-- and the student's saved answers.
create or replace function public.get_exam_paper(_attempt uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare a public.examination_attempts; _e public.examinations; _qs jsonb;
begin
  select * into a from public.examination_attempts where id = _attempt and user_id = auth.uid();
  if a.id is null then raise exception 'Attempt not found'; end if;
  if a.status = 'in_progress' and a.deadline_at <= now() then
    perform public._finalise_attempt(_attempt);
    select * into a from public.examination_attempts where id = _attempt;
  end if;
  select * into _e from public.examinations where id = a.examination_id;
  select jsonb_agg(jsonb_build_object(
           'id', q.id, 'body', q.body,
           'selected', (select ans.option_id from public.examination_answers ans where ans.attempt_id = _attempt and ans.question_id = q.id),
           'options', (select jsonb_agg(jsonb_build_object('id', o.id, 'label', o.label, 'body', o.body) order by o.label)
                       from public.question_options o where o.question_id = q.id))
         order by t.ord)
    into _qs
  from unnest(a.question_order) with ordinality as t(qid, ord)
  join public.questions q on q.id = t.qid;
  return jsonb_build_object(
    'attempt_id', a.id, 'status', a.status, 'title', _e.title, 'exam_body', _e.exam_body,
    'deadline_at', a.deadline_at, 'server_now', now(), 'total', a.total_questions,
    'questions', case when a.status = 'in_progress' then coalesce(_qs,'[]'::jsonb) else '[]'::jsonb end);
end $$;

-- Save or change one answer while the attempt is open and in time.
create or replace function public.save_answer(_attempt uuid, _question uuid, _option uuid)
returns void language plpgsql security definer set search_path = public as $$
declare a public.examination_attempts;
begin
  select * into a from public.examination_attempts where id = _attempt and user_id = auth.uid();
  if a.id is null then raise exception 'Attempt not found'; end if;
  if a.status <> 'in_progress' then raise exception 'This attempt has already been submitted'; end if;
  if a.deadline_at <= now() then perform public._finalise_attempt(_attempt); raise exception 'Time is up'; end if;
  if not (_question = any(a.question_order)) then raise exception 'Question is not part of this attempt'; end if;
  if _option is not null and not exists (select 1 from public.question_options where id = _option and question_id = _question) then
    raise exception 'Option does not belong to this question';
  end if;
  insert into public.examination_answers (attempt_id, question_id, option_id)
  values (_attempt, _question, _option)
  on conflict (attempt_id, question_id) do update set option_id = excluded.option_id, answered_at = now();
end $$;

create or replace function public.submit_exam(_attempt uuid) returns uuid
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.examination_attempts where id = _attempt and user_id = auth.uid()) then
    raise exception 'Attempt not found';
  end if;
  perform public._finalise_attempt(_attempt);
  return _attempt;
end $$;

-- Review after submission: every question with the student's choice, the correct option and the explanation.
create or replace function public.get_attempt_review(_attempt uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare a public.examination_attempts; _e public.examinations; _qs jsonb;
begin
  select * into a from public.examination_attempts where id = _attempt
    and (user_id = auth.uid() or public.is_parent_of(user_id) or public.has_role('admin'));
  if a.id is null then raise exception 'Attempt not found'; end if;
  if a.status = 'in_progress' and a.deadline_at <= now() then
    perform public._finalise_attempt(_attempt); select * into a from public.examination_attempts where id = _attempt;
  end if;
  if a.status <> 'submitted' then raise exception 'Submit the examination to see the review'; end if;
  select * into _e from public.examinations where id = a.examination_id;
  select jsonb_agg(jsonb_build_object(
           'id', q.id, 'body', q.body, 'explanation', q.explanation,
           'selected', ans.option_id,
           'correct', (select o.id from public.question_options o where o.question_id = q.id and o.is_correct),
           'options', (select jsonb_agg(jsonb_build_object('id', o.id, 'label', o.label, 'body', o.body) order by o.label)
                       from public.question_options o where o.question_id = q.id))
         order by t.ord) into _qs
  from unnest(a.question_order) with ordinality as t(qid, ord)
  join public.questions q on q.id = t.qid
  left join public.examination_answers ans on ans.attempt_id = a.id and ans.question_id = q.id;
  return jsonb_build_object(
    'attempt_id', a.id, 'title', _e.title, 'exam_body', _e.exam_body, 'pass_mark', _e.pass_mark,
    'total', a.total_questions, 'correct', a.correct_count, 'incorrect', a.incorrect_count,
    'unanswered', a.unanswered_count, 'score_percent', a.score_percent,
    'time_spent_seconds', a.time_spent_seconds, 'submitted_at', a.submitted_at,
    'questions', coalesce(_qs,'[]'::jsonb));
end $$;

revoke execute on function public._finalise_attempt(uuid) from public, anon, authenticated;
grant execute on function public.start_exam(uuid), public.get_exam_paper(uuid), public.save_answer(uuid,uuid,uuid),
  public.submit_exam(uuid), public.get_attempt_review(uuid), public.can_take_exam(uuid) to authenticated;

-- LifeChanger Tutors — seed data.
-- Programmes, classes, subjects and plans are real structure from the academy brief.
-- Courses, lessons, videos and the practice exam below are DEMONSTRATION content to test the
-- dashboard; replace them with the academy's own lessons before launch.

insert into public.programmes (slug, name, position) values
 ('primary','Primary School',1),('jss','Junior Secondary School',2),('sss','Senior Secondary School',3),
 ('university','University / Undergraduate',4),('exam','Examination Preparation',5);

insert into public.classes (programme_id, name, position)
select p.id, c.name, c.pos from public.programmes p
join (values
 ('primary','Primary 1',1),('primary','Primary 2',2),('primary','Primary 3',3),('primary','Primary 4',4),('primary','Primary 5',5),('primary','Primary 6',6),
 ('jss','JSS 1',1),('jss','JSS 2',2),('jss','JSS 3',3),
 ('sss','SS1',1),('sss','SS2',2),('sss','SS3',3),
 ('university','200 Level',1),('university','400 Level',2)
) as c(prog,name,pos) on c.prog = p.slug;

insert into public.departments (programme_id, name)
select id, d from public.programmes, unnest(array['Science','Social Science / Commercial','Arts']) d where slug = 'sss';

insert into public.subjects (slug, name) values
 ('mathematics','Mathematics'),('english','English Language'),('verbal-reasoning','Verbal Reasoning'),
 ('quantitative-reasoning','Quantitative Reasoning'),('basic-science','Basic Science'),('digital-technology','Digital Technology'),
 ('social-studies','Social Studies'),('physics','Physics'),('chemistry','Chemistry'),('biology','Biology'),
 ('further-mathematics','Further Mathematics'),('commerce','Commerce'),('financial-accounting','Financial Accounting'),
 ('marketing','Marketing'),('literature','Literature in English'),('crs','Christian Religious Studies'),('government','Government'),
 ('algebra','Algebra'),('statistics','Statistics'),('calculus','Calculus'),('differential-equations','Differential Equations');

insert into public.subscription_plans (code, name, price_kobo, duration_days) values
 ('monthly','Monthly',500000,30),('termly','Termly (3 months)',1000000,91),('annual','Annual',3500000,365);

-- ── Demonstration courses ──
with p as (select slug, id from public.programmes), c as (select name, id from public.classes), s as (select slug, id from public.subjects),
d as (select id from public.departments where name = 'Science')
insert into public.courses (slug, title, description, objectives, programme_id, class_id, department_id, subject_id, exam_body, instructor_name, price_kobo, access_days, is_published)
values
 ('ss2-physics','SS2 Physics: Mechanics & Motion','Motion, Newton''s laws, work, energy and power with worked WAEC-style calculations. (Demo course)',
   array['Describe motion with equations','Apply Newton''s three laws','Solve work, energy and power problems'],
   (select id from p where slug='sss'),(select id from c where name='SS2'),(select id from d),(select id from s where slug='physics'),'WAEC','LifeChanger Tutors',250000,30,true),
 ('ss2-mathematics','SS2 Mathematics','Quadratic equations, indices, logarithms and sequences. (Demo course)',
   array['Solve quadratic equations three ways','Use laws of indices and logarithms','Find nth terms of sequences'],
   (select id from p where slug='sss'),(select id from c where name='SS2'),null,(select id from s where slug='mathematics'),'WAEC','LifeChanger Tutors',250000,30,true),
 ('jamb-english','JAMB Use of English','Lexis and structure, comprehension and oral English for UTME. (Demo course)',
   array['Answer lexis and structure questions quickly','Read comprehension passages for detail','Master oral English sounds'],
   (select id from p where slug='exam'),null,null,(select id from s where slug='english'),'JAMB','LifeChanger Tutors',400000,120,true);

-- modules and lessons
with m(course, title, pos) as (values
 ('ss2-physics','Motion and Kinematics',1),('ss2-physics','Newton''s Laws of Motion',2),('ss2-physics','Work, Energy and Power',3),
 ('ss2-mathematics','Quadratic Equations',1),('ss2-mathematics','Indices and Logarithms',2),
 ('jamb-english','Lexis and Structure',1),('jamb-english','Comprehension',2))
insert into public.course_modules (course_id, title, position)
select c.id, m.title, m.pos from m join public.courses c on c.slug = m.course;

with l(course, module, title, secs, pos, preview) as (values
 ('ss2-physics','Motion and Kinematics','Distance, displacement, speed and velocity',540,1,true),
 ('ss2-physics','Motion and Kinematics','Equations of uniformly accelerated motion',720,2,false),
 ('ss2-physics','Newton''s Laws of Motion','Newton''s first law and inertia',480,1,false),
 ('ss2-physics','Newton''s Laws of Motion','F = ma: Newton''s second law',660,2,false),
 ('ss2-physics','Newton''s Laws of Motion','Action and reaction',420,3,false),
 ('ss2-physics','Work, Energy and Power','Work done by a force',600,1,false),
 ('ss2-mathematics','Quadratic Equations','Solving by factorisation',600,1,true),
 ('ss2-mathematics','Quadratic Equations','Completing the square',660,2,false),
 ('ss2-mathematics','Quadratic Equations','The quadratic formula',600,3,false),
 ('ss2-mathematics','Indices and Logarithms','Laws of indices',540,1,false),
 ('jamb-english','Lexis and Structure','Synonyms and antonyms',480,1,true),
 ('jamb-english','Lexis and Structure','Concord and tenses',600,2,false),
 ('jamb-english','Comprehension','Reading for the main idea',540,1,false))
insert into public.lessons (course_id, module_id, title, duration_seconds, position, is_preview, description)
select c.id, cm.id, l.title, l.secs, l.pos, l.preview, 'Demo lesson — replace with the academy''s recorded lesson.'
from l join public.courses c on c.slug = l.course
join public.course_modules cm on cm.course_id = c.id and cm.title = l.module;

-- Demo video: a public sample clip so the player and progress tracking can be tested.
insert into public.lesson_media (lesson_id, provider, video_ref)
select id, 'url', 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerBlazes.mp4' from public.lessons;

-- ── Demonstration CBT: JAMB Mathematics practice (10 questions) ──
with e as (
  insert into public.examinations (title, exam_body, subject_id, description, duration_minutes, pass_mark, is_published)
  values ('JAMB Mathematics Practice Test 1','JAMB',(select id from public.subjects where slug='mathematics'),
          'Ten UTME-style questions. Demo practice test.', 15, 50, true)
  returning id
), q(pos, body, expl, a, b, c, d, ans) as (values
 (1,'If 3x − 7 = 2x + 5, find x.','Subtract 2x from both sides: x − 7 = 5, so x = 12.','2','12','−2','5','B'),
 (2,'Simplify 2³ × 2⁴.','Add the indices: 2³⁺⁴ = 2⁷ = 128.','64','128','256','32','B'),
 (3,'Find the roots of x² − 5x + 6 = 0.','(x − 2)(x − 3) = 0, so x = 2 or 3.','2 and 3','−2 and −3','1 and 6','−1 and 6','A'),
 (4,'Evaluate log₁₀ 1000.','10³ = 1000, so log₁₀ 1000 = 3.','2','3','10','100','B'),
 (5,'The mean of 4, 6, 8, 10 and 12 is','Sum = 40; 40 ÷ 5 = 8.','6','7','8','9','C'),
 (6,'Express 0.000345 in standard form.','Move the decimal point 4 places: 3.45 × 10⁻⁴.','3.45 × 10⁻³','3.45 × 10⁻⁴','34.5 × 10⁻⁵','3.45 × 10⁴','B'),
 (7,'Find the 10th term of the sequence 3, 7, 11, 15, …','a = 3, d = 4: T₁₀ = 3 + 9 × 4 = 39.','39','43','40','35','A'),
 (8,'A trader sells a radio for ₦12,000 at a profit of 20%. Find the cost price.','Cost = 12,000 ÷ 1.2 = ₦10,000.','₦9,600','₦10,000','₦14,400','₦11,000','B'),
 (9,'If y varies directly as x and y = 12 when x = 3, find y when x = 5.','k = 12 ÷ 3 = 4, so y = 4 × 5 = 20.','15','20','24','36','B'),
 (10,'Find the area of a circle of radius 7 cm. (Take π = 22/7)','A = πr² = 22/7 × 49 = 154 cm².','44 cm²','154 cm²','308 cm²','22 cm²','B')
), qi as (
  insert into public.questions (examination_id, body, explanation, position)
  select (select id from e), q.body, q.expl, q.pos from q
  returning id, position
)
insert into public.question_options (question_id, label, body, is_correct)
select qi.id, o.label, o.body, o.label = q.ans
from qi join q on q.pos = qi.position
cross join lateral (values ('A', q.a), ('B', q.b), ('C', q.c), ('D', q.d)) as o(label, body);

-- ═════════════ Admin dashboard ═════════════
-- LifeChanger Tutors — Admin dashboard: write access for administrators, audit log, admin functions.
-- Every admin function checks has_role('admin') itself and writes an audit_logs row.

-- ───────────────────────── Audit log ─────────────────────────
create table if not exists public.audit_logs (
  id bigint generated always as identity primary key,
  actor_id uuid references auth.users(id),
  action text not null,
  target_type text,
  target_id text,
  details jsonb not null default '{}',
  created_at timestamptz not null default now()
);
create index if not exists audit_logs_created_idx on public.audit_logs(created_at desc);
alter table public.audit_logs enable row level security;
drop policy if exists audit_admin_read on public.audit_logs;
create policy audit_admin_read on public.audit_logs for select to authenticated using (public.has_role('admin'));

create or replace function public._audit(_action text, _type text, _id text, _details jsonb default '{}')
returns void language sql security definer set search_path = public as $$
  insert into public.audit_logs (actor_id, action, target_type, target_id, details) values (auth.uid(), _action, _type, _id, _details)
$$;
revoke execute on function public._audit(text,text,text,jsonb) from public, anon, authenticated;

create or replace function public._require_admin() returns void language plpgsql stable security definer set search_path = public as $$
begin
  if not public.has_role('admin') then raise exception 'Administrators only'; end if;
end $$;
revoke execute on function public._require_admin() from public, anon;

-- ───────────────────────── Admins can manage content ─────────────────────────
do $$
declare t text;
begin
  foreach t in array array['programmes','classes','departments','subjects','courses','course_modules','lessons','lesson_media',
                           'learning_materials','subscription_plans','course_packages','course_package_items',
                           'examinations','questions','question_options'] loop
    execute format('drop policy if exists %I on public.%I', t || '_admin_write', t);
    execute format('create policy %I on public.%I for all to authenticated using (public.has_role(''admin'')) with check (public.has_role(''admin''))',
                   t || '_admin_write', t);
  end loop;
end $$;

-- Admins may send notifications to anyone.
drop policy if exists notifications_admin_insert on public.notifications;
create policy notifications_admin_insert on public.notifications for insert to authenticated with check (public.has_role('admin'));
drop policy if exists notifications_admin_read on public.notifications;
create policy notifications_admin_read on public.notifications for select to authenticated using (public.has_role('admin'));

-- Uploads: admins put lesson files in the private bucket, course images in a public one.
insert into storage.buckets (id, name, public) values ('course-media','course-media', true) on conflict (id) do nothing;
drop policy if exists materials_admin_write on storage.objects;
create policy materials_admin_write on storage.objects for insert to authenticated
  with check (bucket_id in ('learning-materials','course-media') and public.has_role('admin'));
drop policy if exists materials_admin_update on storage.objects;
create policy materials_admin_update on storage.objects for update to authenticated
  using (bucket_id in ('learning-materials','course-media') and public.has_role('admin'));
drop policy if exists materials_admin_delete on storage.objects;
create policy materials_admin_delete on storage.objects for delete to authenticated
  using (bucket_id in ('learning-materials','course-media') and public.has_role('admin'));
drop policy if exists materials_admin_read on storage.objects;
create policy materials_admin_read on storage.objects for select to authenticated
  using (bucket_id = 'learning-materials' and public.has_role('admin'));

-- ───────────────────────── Overview ─────────────────────────
create or replace function public.admin_overview() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform public._require_admin();
  return jsonb_build_object(
    'students', (select count(*) from public.user_roles where role = 'student'),
    'parents', (select count(*) from public.user_roles where role = 'parent'),
    'tutors', (select count(*) from public.user_roles where role = 'tutor'),
    'new_students_30d', (select count(*) from public.profiles p join public.user_roles r on r.user_id = p.id and r.role = 'student' where p.created_at > now() - interval '30 days'),
    'courses_published', (select count(*) from public.courses where is_published),
    'courses_draft', (select count(*) from public.courses where not is_published),
    'lessons', (select count(*) from public.lessons),
    'active_entitlements', (select count(*) from public.access_entitlements where status = 'active' and starts_at <= now() and (expires_at is null or expires_at > now())),
    'students_with_access', (select count(distinct user_id) from public.access_entitlements where status = 'active' and starts_at <= now() and (expires_at is null or expires_at > now())),
    'expiring_7d', (select count(*) from public.access_entitlements where status = 'active' and expires_at between now() and now() + interval '7 days'),
    'revenue_total_kobo', coalesce((select sum(amount_kobo) from public.payment_transactions where status = 'success'), 0),
    'revenue_30d_kobo', coalesce((select sum(amount_kobo) from public.payment_transactions where status = 'success' and coalesce(paid_at, created_at) > now() - interval '30 days'), 0),
    'tutoring_revenue_kobo', coalesce((select sum(amount_kobo) from public.payment_transactions where status = 'success' and purpose = 'tutoring'), 0),
    'cbt_attempts', (select count(*) from public.examination_attempts where status = 'submitted'),
    'cbt_avg_score', (select round(avg(score_percent)) from public.examination_attempts where status = 'submitted'),
    'exams_published', (select count(*) from public.examinations where is_published),
    'bookings_upcoming', (select count(*) from public.tutor_bookings where starts_at > now() and status in ('confirmed','pending_tutor_confirmation')),
    'bookings_completed', (select count(*) from public.tutor_bookings where status = 'completed'),
    'certificates', (select count(*) from public.certificates)
  );
end $$;

create or replace function public.admin_monthly(_months int default 6)
returns table (month date, registrations int, revenue_kobo bigint, enrolments int)
language plpgsql stable security definer set search_path = public as $$
begin
  perform public._require_admin();
  return query
  with m as (select generate_series(date_trunc('month', now()) - make_interval(months => greatest(_months,1) - 1), date_trunc('month', now()), interval '1 month')::date as month)
  select m.month,
    (select count(*)::int from public.profiles p where date_trunc('month', p.created_at)::date = m.month),
    (select coalesce(sum(t.amount_kobo),0)::bigint from public.payment_transactions t where t.status = 'success' and date_trunc('month', coalesce(t.paid_at, t.created_at))::date = m.month),
    (select count(*)::int from public.access_entitlements e where date_trunc('month', e.created_at)::date = m.month)
  from m order by m.month;
end $$;

create or replace function public.admin_popular_courses(_limit int default 6)
returns table (course_id uuid, title text, students int, lessons_completed int)
language plpgsql stable security definer set search_path = public as $$
begin
  perform public._require_admin();
  return query
  select c.id, c.title,
    (select count(distinct p.user_id)::int from public.lesson_progress p where p.course_id = c.id),
    (select count(*)::int from public.lesson_progress p where p.course_id = c.id and p.completed_at is not null)
  from public.courses c
  order by 3 desc, c.title limit _limit;
end $$;

-- ───────────────────────── Students ─────────────────────────
create or replace function public.admin_list_users(_search text default '', _role public.app_role default null, _limit int default 50, _offset int default 0)
returns table (id uuid, full_name text, email text, phone text, education_level text, class_name text, roles public.app_role[],
               created_at timestamptz, active_access int, last_active timestamptz, total_count bigint)
language plpgsql stable security definer set search_path = public as $$
begin
  perform public._require_admin();
  return query
  with base as (
    select p.*, array(select r.role from public.user_roles r where r.user_id = p.id order by r.role) as rs
    from public.profiles p
    where (_search = '' or p.full_name ilike '%' || _search || '%' or p.email ilike '%' || _search || '%' or coalesce(p.phone,'') ilike '%' || _search || '%')
  )
  select b.id, b.full_name, b.email, b.phone, b.education_level, b.class_name, b.rs, b.created_at,
    (select count(*)::int from public.access_entitlements e where e.user_id = b.id and e.status = 'active' and e.starts_at <= now() and (e.expires_at is null or e.expires_at > now())),
    (select max(lp.updated_at) from public.lesson_progress lp where lp.user_id = b.id),
    count(*) over ()
  from base b
  where _role is null or _role = any(b.rs)
  order by b.created_at desc
  limit least(_limit, 200) offset _offset;
end $$;

create or replace function public.admin_user_detail(_user uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform public._require_admin();
  return jsonb_build_object(
    'profile', (select to_jsonb(p) from public.profiles p where p.id = _user),
    'roles', (select coalesce(jsonb_agg(role), '[]') from public.user_roles where user_id = _user),
    'entitlements', (select coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'label', e.label, 'scope', e.scope, 'course_id', e.course_id,
        'course_title', c.title, 'starts_at', e.starts_at, 'expires_at', e.expires_at, 'status', e.status, 'created_at', e.created_at,
        'granted_by_admin', e.granted_by is not null) order by e.created_at desc), '[]')
      from public.access_entitlements e left join public.courses c on c.id = e.course_id where e.user_id = _user),
    'payments', (select coalesce(jsonb_agg(to_jsonb(t) order by t.created_at desc), '[]') from public.payment_transactions t where t.user_id = _user),
    'progress', (select coalesce(jsonb_agg(jsonb_build_object('course_title', c.title,
        'completed', (select count(*) from public.lesson_progress p where p.user_id = _user and p.course_id = c.id and p.completed_at is not null),
        'total', (select count(*) from public.lessons l where l.course_id = c.id),
        'last', (select max(p.updated_at) from public.lesson_progress p where p.user_id = _user and p.course_id = c.id))), '[]')
      from public.courses c where exists (select 1 from public.lesson_progress p where p.user_id = _user and p.course_id = c.id)),
    'attempts', (select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'title', x.title, 'score_percent', a.score_percent,
        'submitted_at', a.submitted_at, 'status', a.status) order by a.started_at desc), '[]')
      from public.examination_attempts a join public.examinations x on x.id = a.examination_id where a.user_id = _user)
  );
end $$;

-- ───────────────────────── Access ─────────────────────────
-- Grant access by hand. _days null = lifetime. Scope 'all_courses' for a plan, 'course' for one course.
create or replace function public.admin_grant_access(_user uuid, _scope public.entitlement_scope, _course uuid, _plan uuid,
                                                     _days int, _label text, _note text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare _id uuid; _lbl text;
begin
  perform public._require_admin();
  if not exists (select 1 from auth.users where id = _user) then raise exception 'User not found'; end if;
  if _scope = 'course' and _course is null then raise exception 'Choose a course'; end if;
  if _days is not null and _days <= 0 then raise exception 'Days must be more than 0'; end if;
  _lbl := coalesce(nullif(trim(_label), ''),
    case when _scope = 'course' then (select title from public.courses where id = _course) else coalesce((select name from public.subscription_plans where id = _plan), 'All courses') end);
  insert into public.access_entitlements (user_id, scope, course_id, plan_id, label, expires_at, granted_by)
  values (_user, _scope, case when _scope = 'course' then _course end, _plan, _lbl,
          case when _days is null then null else now() + make_interval(days => _days) end, auth.uid())
  returning id into _id;
  insert into public.notifications (user_id, kind, title, body, link)
  values (_user, 'payment', 'Access granted: ' || _lbl,
          case when _days is null then 'You now have lifetime access.' else 'Your access runs for ' || _days || ' days.' end, '/student/subscriptions');
  perform public._audit('grant_access', 'entitlement', _id::text, jsonb_build_object('user', _user, 'label', _lbl, 'days', _days, 'note', _note));
  return _id;
end $$;

create or replace function public.admin_update_access(_entitlement uuid, _action text, _days int default null)
returns void language plpgsql security definer set search_path = public as $$
declare e public.access_entitlements;
begin
  perform public._require_admin();
  select * into e from public.access_entitlements where id = _entitlement for update;
  if e.id is null then raise exception 'Access record not found'; end if;
  if _action = 'extend' then
    if _days is null or _days <= 0 then raise exception 'Enter how many days to add'; end if;
    update public.access_entitlements
      set expires_at = case when expires_at is null then null else greatest(expires_at, now()) + make_interval(days => _days) end, status = 'active'
      where id = _entitlement;
  elsif _action = 'suspend' then update public.access_entitlements set status = 'suspended' where id = _entitlement;
  elsif _action = 'reactivate' then update public.access_entitlements set status = 'active' where id = _entitlement;
  elsif _action = 'revoke' then update public.access_entitlements set status = 'revoked' where id = _entitlement;
  else raise exception 'Unknown action %', _action;
  end if;
  perform public._audit(_action || '_access', 'entitlement', _entitlement::text, jsonb_build_object('user', e.user_id, 'label', e.label, 'days', _days));
end $$;

-- Record a payment made outside the portal (a Paystack payment link, a bank transfer) and unlock access in one step.
-- Safe to run twice with the same reference: the second call is refused.
create or replace function public.admin_record_payment(_email text, _plan uuid, _course uuid, _amount_kobo int, _reference text,
                                                       _channel text default 'paystack_link', _paid_at timestamptz default now(),
                                                       _days int default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare _user uuid; _purchase uuid; _plan_row public.subscription_plans; _course_row public.courses; _d int; _lbl text; _ent uuid;
begin
  perform public._require_admin();
  select id into _user from auth.users where lower(email) = lower(trim(_email));
  if _user is null then raise exception 'No account uses %. Ask the student to register with the email they paid with.', _email; end if;
  if coalesce(trim(_reference), '') = '' then raise exception 'Enter the payment reference from Paystack'; end if;
  if exists (select 1 from public.payment_transactions where reference = trim(_reference)) then
    raise exception 'Reference % has already been recorded', trim(_reference);
  end if;
  if _amount_kobo is null or _amount_kobo <= 0 then raise exception 'Enter the amount paid'; end if;
  if (_plan is null) = (_course is null) then raise exception 'Choose either a plan or a course'; end if;

  if _plan is not null then
    select * into _plan_row from public.subscription_plans where id = _plan;
    _d := coalesce(_days, _plan_row.duration_days); _lbl := _plan_row.name || ' plan';
  else
    select * into _course_row from public.courses where id = _course;
    _d := coalesce(_days, _course_row.access_days); _lbl := _course_row.title;
  end if;

  insert into public.purchases (user_id, kind, course_id, plan_id, amount_kobo, status, paystack_reference, paid_at)
  values (_user, case when _plan is not null then 'plan' else 'course' end::public.purchase_kind, _course, _plan, _amount_kobo, 'paid', trim(_reference), _paid_at)
  returning id into _purchase;
  insert into public.payment_transactions (user_id, purchase_id, reference, amount_kobo, status, channel, purpose, paid_at)
  values (_user, _purchase, trim(_reference), _amount_kobo, 'success', _channel, case when _plan is not null then 'plan' else 'course' end, _paid_at);
  insert into public.access_entitlements (user_id, scope, course_id, plan_id, label, starts_at, expires_at, source_purchase_id, granted_by)
  values (_user, case when _plan is not null then 'all_courses' else 'course' end::public.entitlement_scope, _course, _plan,
          _lbl || case when _d is null then ' — lifetime' else ' — ' || _d || ' days' end, now(),
          case when _d is null then null else now() + make_interval(days => _d) end, _purchase, auth.uid())
  returning id into _ent;
  insert into public.notifications (user_id, kind, title, body, link)
  values (_user, 'payment', 'Payment received',
          '₦' || to_char(_amount_kobo / 100, 'FM999,999,999') || ' for ' || _lbl || '. ' ||
          case when _d is null then 'Lifetime access.' else 'Access runs for ' || _d || ' days.' end, '/student/subscriptions');
  perform public._audit('record_payment', 'purchase', _purchase::text,
    jsonb_build_object('email', _email, 'reference', trim(_reference), 'amount_kobo', _amount_kobo, 'label', _lbl, 'days', _d));
  return _ent;
end $$;

create or replace function public.admin_list_payments(_search text default '', _limit int default 100)
returns table (id uuid, reference text, amount_kobo int, status text, channel text, purpose text, paid_at timestamptz,
               created_at timestamptz, user_id uuid, full_name text, email text)
language plpgsql stable security definer set search_path = public as $$
begin
  perform public._require_admin();
  return query
  select t.id, t.reference, t.amount_kobo, t.status, t.channel, t.purpose, t.paid_at, t.created_at, t.user_id, p.full_name, p.email
  from public.payment_transactions t left join public.profiles p on p.id = t.user_id
  where _search = '' or t.reference ilike '%' || _search || '%' or p.email ilike '%' || _search || '%' or p.full_name ilike '%' || _search || '%'
  order by coalesce(t.paid_at, t.created_at) desc limit least(_limit, 500);
end $$;

-- ───────────────────────── Roles ─────────────────────────
create or replace function public.admin_set_role(_user uuid, _role public.app_role, _on boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public._require_admin();
  if not _on and _user = auth.uid() and _role = 'admin' then raise exception 'You cannot remove your own admin role'; end if;
  if _on then insert into public.user_roles (user_id, role) values (_user, _role) on conflict do nothing;
  else delete from public.user_roles where user_id = _user and role = _role; end if;
  perform public._audit(case when _on then 'add_role' else 'remove_role' end, 'user', _user::text, jsonb_build_object('role', _role));
end $$;

create or replace function public.admin_audit_log(_limit int default 100)
returns table (id bigint, created_at timestamptz, actor text, action text, target_type text, target_id text, details jsonb)
language plpgsql stable security definer set search_path = public as $$
begin
  perform public._require_admin();
  return query select a.id, a.created_at, coalesce(p.full_name, p.email, 'system'), a.action, a.target_type, a.target_id, a.details
  from public.audit_logs a left join public.profiles p on p.id = a.actor_id order by a.created_at desc limit least(_limit, 500);
end $$;

-- Exams: admins read the full question bank (answers included) for editing.
create or replace function public.admin_exam_questions(_exam uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform public._require_admin();
  return coalesce((select jsonb_agg(jsonb_build_object('id', q.id, 'body', q.body, 'explanation', q.explanation, 'position', q.position,
      'options', (select jsonb_agg(jsonb_build_object('id', o.id, 'label', o.label, 'body', o.body, 'is_correct', o.is_correct) order by o.label)
                  from public.question_options o where o.question_id = q.id)) order by q.position)
    from public.questions q where q.examination_id = _exam), '[]');
end $$;

-- Save one question with its options in one call (insert when _question is null).
create or replace function public.admin_save_question(_exam uuid, _question uuid, _body text, _explanation text, _options jsonb, _correct text)
returns uuid language plpgsql security definer set search_path = public as $$
declare _id uuid; o jsonb;
begin
  perform public._require_admin();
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

grant execute on function public.admin_overview(), public.admin_monthly(int), public.admin_popular_courses(int),
  public.admin_list_users(text, public.app_role, int, int), public.admin_user_detail(uuid),
  public.admin_grant_access(uuid, public.entitlement_scope, uuid, uuid, int, text, text), public.admin_update_access(uuid, text, int),
  public.admin_record_payment(text, uuid, uuid, int, text, text, timestamptz, int), public.admin_list_payments(text, int),
  public.admin_set_role(uuid, public.app_role, boolean), public.admin_audit_log(int),
  public.admin_exam_questions(uuid), public.admin_save_question(uuid, uuid, text, text, jsonb, text) to authenticated;


-- ── Accounts that signed up before this setup: give them a profile and a role ──
insert into public.profiles (id, full_name, email, phone, education_level, class_name)
select u.id, coalesce(u.raw_user_meta_data->>'full_name',''), u.email, u.raw_user_meta_data->>'phone',
       u.raw_user_meta_data->>'education_level', u.raw_user_meta_data->>'class_name'
from auth.users u where not exists (select 1 from public.profiles p where p.id = u.id);

insert into public.user_roles (user_id, role)
select u.id, case when u.raw_user_meta_data->>'role' = 'parent' then 'parent' else 'student' end::public.app_role
from auth.users u where not exists (select 1 from public.user_roles r where r.user_id = u.id);

-- ═════════════ Super admin ═════════════
-- LifeChanger Tutors — super admin.
-- A super admin is an admin who can also add and remove other admins.
-- Ordinary admins run the academy (students, payments, courses, CBT) but cannot change who is an admin.
-- Safe to run more than once.

create table if not exists public.super_admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table public.super_admins enable row level security;
-- no policies: only the functions below read or change it

create or replace function public.is_super_admin(_user uuid default auth.uid()) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.super_admins where user_id = _user)
$$;
grant execute on function public.is_super_admin(uuid) to authenticated;

create or replace function public._require_super_admin() returns void language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_super_admin() then raise exception 'Only the super admin can change who is an admin'; end if;
end $$;
revoke execute on function public._require_super_admin() from public, anon, authenticated;

-- Roles: only the super admin may give or take away the admin role, and nobody can take it from a super admin.
create or replace function public.admin_set_role(_user uuid, _role public.app_role, _on boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public._require_admin();
  if _role = 'admin' then
    perform public._require_super_admin();
    if not _on and public.is_super_admin(_user) then raise exception 'The super admin cannot be removed'; end if;
  end if;
  if _on then insert into public.user_roles (user_id, role) values (_user, _role) on conflict do nothing;
  else delete from public.user_roles where user_id = _user and role = _role; end if;
  perform public._audit(case when _on then 'add_role' else 'remove_role' end, 'user', _user::text, jsonb_build_object('role', _role));
end $$;

-- The admin team, for the Admins page.
create or replace function public.admin_list_admins()
returns table (id uuid, full_name text, email text, is_super boolean, admin_since timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  perform public._require_admin();
  return query
    select u.id, coalesce(p.full_name, ''), u.email::text, public.is_super_admin(u.id), r.created_at
    from public.user_roles r join auth.users u on u.id = r.user_id left join public.profiles p on p.id = u.id
    where r.role = 'admin'
    order by public.is_super_admin(u.id) desc, coalesce(p.full_name, u.email::text);
end $$;

-- Super admin adds an admin by the email they registered with.
create or replace function public.admin_add_admin(_email text) returns uuid
language plpgsql security definer set search_path = public as $$
declare _uid uuid;
begin
  perform public._require_super_admin();
  select id into _uid from auth.users where lower(email) = lower(trim(_email));
  if _uid is null then raise exception 'No account uses %. Ask them to register on the portal first, then add them.', trim(_email); end if;
  insert into public.user_roles (user_id, role) values (_uid, 'admin') on conflict do nothing;
  perform public._audit('add_role', 'user', _uid::text, jsonb_build_object('role', 'admin', 'email', trim(_email)));
  return _uid;
end $$;

grant execute on function public.admin_list_admins(), public.admin_add_admin(text) to authenticated;

-- ───────────────────────── The super admin ─────────────────────────
-- The academy's own account. It must have registered on the portal first.
insert into public.user_roles (user_id, role)
select id, 'admin' from auth.users where lower(email) = lower('lifechangertutorial@gmail.com')
on conflict do nothing;
insert into public.super_admins (user_id)
select id from auth.users where lower(email) = lower('lifechangertutorial@gmail.com')
on conflict do nothing;


-- ═════════════ Instructors ═════════════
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


-- ═════════════ Tutor marketplace ═════════════
-- LifeChanger Tutors — Phase 3: tutor marketplace.
-- Tutors apply, an admin verifies them, approved tutors set weekly availability and hourly rates,
-- students book hourly online or physical lessons, tutors accept and complete them, students review.
-- Payment for a booking is recorded by an admin until the Paystack integration (Phase 4) confirms it automatically.
-- All times are stored as timestamptz; availability is weekly wall-clock time in Africa/Lagos.
-- Safe to run more than once.

do $$ begin
  create type public.tutor_status as enum ('submitted','under_review','approved','rejected','suspended');
exception when duplicate_object then null; end $$;

-- ───────────────────────── Tutor profiles ─────────────────────────
create table if not exists public.tutor_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null,
  phone text not null,
  photo_url text,
  city text not null,
  state text not null,
  area text,                                   -- neighbourhood shown publicly for physical lessons
  qualification text not null,
  institution text not null,
  bio text not null default '',
  subjects text[] not null default '{}',
  levels text[] not null default '{}',         -- Primary, JSS, SSS, University, Exam prep …
  experience_years int not null default 0 check (experience_years between 0 and 60),
  teaching_method text not null default 'both' check (teaching_method in ('online','physical','both')),
  rate_online_kobo int check (rate_online_kobo is null or rate_online_kobo > 0),
  rate_physical_kobo int check (rate_physical_kobo is null or rate_physical_kobo > 0),
  working_days text,
  working_hours text,
  status public.tutor_status not null default 'submitted',
  review_note text,                            -- admin's message to the tutor
  approved_at timestamptz,
  rating_avg numeric(3,2),
  rating_count int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists tutor_profiles_status_idx on public.tutor_profiles(status);

-- Bank details are kept apart and only the tutor and admins can read them.
create table if not exists public.tutor_bank_accounts (
  user_id uuid primary key references auth.users(id) on delete cascade,
  bank_name text not null,
  account_number text not null check (account_number ~ '^[0-9]{10}$'),
  account_name text not null,
  verified boolean not null default false,
  updated_at timestamptz not null default now()
);

create table if not exists public.tutor_documents (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null,
  storage_path text not null,                  -- private bucket tutor-documents: <user_id>/<file>
  created_at timestamptz not null default now()
);

create table if not exists public.tutor_availability (
  id uuid primary key default gen_random_uuid(),
  tutor_id uuid not null references auth.users(id) on delete cascade,
  weekday int not null check (weekday between 0 and 6),   -- 0 = Sunday
  start_time time not null,
  end_time time not null,
  mode text not null default 'both' check (mode in ('online','physical','both')),
  check (end_time > start_time)
);
create index if not exists tutor_availability_idx on public.tutor_availability(tutor_id, weekday);

create table if not exists public.tutor_reviews (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null unique references public.tutor_bookings(id) on delete cascade,
  tutor_id uuid not null references auth.users(id) on delete cascade,
  student_id uuid not null references auth.users(id) on delete cascade,
  rating int not null check (rating between 1 and 5),
  comment text,
  is_hidden boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists tutor_reviews_tutor_idx on public.tutor_reviews(tutor_id, created_at desc);

-- Booking lifecycle columns.
alter table public.tutor_bookings add column if not exists tutor_note text;
alter table public.tutor_bookings add column if not exists cancel_reason text;
alter table public.tutor_bookings add column if not exists refund_due boolean not null default false;
alter table public.tutor_bookings add column if not exists paid_at timestamptz;
alter table public.tutor_bookings add column if not exists confirmed_at timestamptz;
alter table public.tutor_bookings add column if not exists completed_at timestamptz;
alter table public.tutor_bookings add column if not exists updated_at timestamptz not null default now();
create index if not exists bookings_tutor_idx on public.tutor_bookings(tutor_id, starts_at);

alter table public.tutor_profiles enable row level security;
alter table public.tutor_bank_accounts enable row level security;
alter table public.tutor_documents enable row level security;
alter table public.tutor_availability enable row level security;
alter table public.tutor_reviews enable row level security;

-- Reads only; every write goes through the functions below.
drop policy if exists tutor_profiles_own on public.tutor_profiles;
create policy tutor_profiles_own on public.tutor_profiles for select to authenticated using (user_id = auth.uid() or public.has_role('admin'));
drop policy if exists tutor_bank_own on public.tutor_bank_accounts;
create policy tutor_bank_own on public.tutor_bank_accounts for select to authenticated using (user_id = auth.uid() or public.has_role('admin'));
drop policy if exists tutor_docs_own on public.tutor_documents;
create policy tutor_docs_own on public.tutor_documents for select to authenticated using (user_id = auth.uid() or public.has_role('admin'));
drop policy if exists tutor_docs_own_delete on public.tutor_documents;
create policy tutor_docs_own_delete on public.tutor_documents for delete to authenticated using (user_id = auth.uid());
drop policy if exists tutor_availability_read on public.tutor_availability;
create policy tutor_availability_read on public.tutor_availability for select to anon, authenticated using (true);
drop policy if exists tutor_reviews_read on public.tutor_reviews;
create policy tutor_reviews_read on public.tutor_reviews for select to authenticated
  using (student_id = auth.uid() or tutor_id = auth.uid() or public.has_role('admin'));

-- Private bucket for qualification documents: <user_id>/<file>.
insert into storage.buckets (id, name, public) values ('tutor-documents','tutor-documents', false) on conflict (id) do nothing;
drop policy if exists tutor_docs_storage_write on storage.objects;
create policy tutor_docs_storage_write on storage.objects for insert to authenticated
  with check (bucket_id = 'tutor-documents' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists tutor_docs_storage_read on storage.objects;
create policy tutor_docs_storage_read on storage.objects for select to authenticated
  using (bucket_id = 'tutor-documents' and ((storage.foldername(name))[1] = auth.uid()::text or public.has_role('admin')));
drop policy if exists tutor_docs_storage_delete on storage.objects;
create policy tutor_docs_storage_delete on storage.objects for delete to authenticated
  using (bucket_id = 'tutor-documents' and (storage.foldername(name))[1] = auth.uid()::text);

-- Sign-ups that choose "I want to teach" get a profile but no role: the tutor role comes with approval.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare _wanted text := new.raw_user_meta_data->>'role';
begin
  insert into public.profiles (id, full_name, email, phone, education_level, class_name)
  values (new.id,
          coalesce(new.raw_user_meta_data->>'full_name',''),
          new.email,
          new.raw_user_meta_data->>'phone',
          new.raw_user_meta_data->>'education_level',
          new.raw_user_meta_data->>'class_name')
  on conflict (id) do nothing;
  if _wanted is distinct from 'tutor' then
    insert into public.user_roles (user_id, role)
    values (new.id, case when _wanted = 'parent' then 'parent'::public.app_role else 'student'::public.app_role end)
    on conflict do nothing;
  end if;
  return new;
end $$;

-- ───────────────────────── Applying ─────────────────────────
-- Create or update one's own application. Status can only move back to "submitted" (after a rejection), never forward.
create or replace function public.save_tutor_application(_p jsonb, _bank jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare _uid uuid := auth.uid(); _cur public.tutor_status;
begin
  if _uid is null then raise exception 'Please sign in first'; end if;
  if coalesce(trim(_p->>'full_name'),'') = '' or coalesce(trim(_p->>'phone'),'') = '' or coalesce(trim(_p->>'city'),'') = ''
     or coalesce(trim(_p->>'qualification'),'') = '' or coalesce(trim(_p->>'institution'),'') = '' then
    raise exception 'Fill in your name, phone, city, qualification and institution';
  end if;
  if jsonb_array_length(coalesce(_p->'subjects','[]')) = 0 then raise exception 'Choose at least one subject'; end if;
  if jsonb_array_length(coalesce(_p->'levels','[]')) = 0 then raise exception 'Choose at least one level'; end if;
  if (_p->>'teaching_method') in ('online','both') and coalesce((_p->>'rate_online_kobo')::int, 0) <= 0 then raise exception 'Set your hourly rate for online lessons'; end if;
  if (_p->>'teaching_method') in ('physical','both') and coalesce((_p->>'rate_physical_kobo')::int, 0) <= 0 then raise exception 'Set your hourly rate for physical lessons'; end if;

  select status into _cur from public.tutor_profiles where user_id = _uid;
  if _cur = 'suspended' then raise exception 'Your tutor account is suspended. Contact the academy.'; end if;

  insert into public.tutor_profiles as t (user_id, full_name, phone, photo_url, city, state, area, qualification, institution, bio, subjects, levels,
      experience_years, teaching_method, rate_online_kobo, rate_physical_kobo, working_days, working_hours)
  values (_uid, trim(_p->>'full_name'), trim(_p->>'phone'), nullif(_p->>'photo_url',''), trim(_p->>'city'), coalesce(nullif(trim(_p->>'state'),''),'Plateau'),
      nullif(trim(_p->>'area'),''), trim(_p->>'qualification'), trim(_p->>'institution'), coalesce(_p->>'bio',''),
      array(select jsonb_array_elements_text(_p->'subjects')), array(select jsonb_array_elements_text(_p->'levels')),
      coalesce((_p->>'experience_years')::int, 0), coalesce(_p->>'teaching_method','both'),
      case when (_p->>'teaching_method') = 'physical' then null else (_p->>'rate_online_kobo')::int end,
      case when (_p->>'teaching_method') = 'online' then null else (_p->>'rate_physical_kobo')::int end,
      nullif(_p->>'working_days',''), nullif(_p->>'working_hours',''))
  on conflict (user_id) do update set
      full_name = excluded.full_name, phone = excluded.phone, photo_url = excluded.photo_url, city = excluded.city, state = excluded.state,
      area = excluded.area, qualification = excluded.qualification, institution = excluded.institution, bio = excluded.bio,
      subjects = excluded.subjects, levels = excluded.levels, experience_years = excluded.experience_years,
      teaching_method = excluded.teaching_method, rate_online_kobo = excluded.rate_online_kobo, rate_physical_kobo = excluded.rate_physical_kobo,
      working_days = excluded.working_days, working_hours = excluded.working_hours, updated_at = now(),
      status = case when t.status = 'rejected' then 'submitted'::public.tutor_status else t.status end;

  if _bank is not null and coalesce(trim(_bank->>'account_number'),'') <> '' then
    insert into public.tutor_bank_accounts as b (user_id, bank_name, account_number, account_name)
    values (_uid, trim(_bank->>'bank_name'), regexp_replace(_bank->>'account_number', '\s', '', 'g'), trim(_bank->>'account_name'))
    on conflict (user_id) do update set bank_name = excluded.bank_name, account_number = excluded.account_number,
      account_name = excluded.account_name, updated_at = now(),
      -- changed details must be checked again before any payout
      verified = b.verified and b.account_number = excluded.account_number and b.bank_name = excluded.bank_name;
  end if;
end $$;

create or replace function public.add_tutor_document(_title text, _path text) returns uuid
language plpgsql security definer set search_path = public as $$
declare _id uuid;
begin
  if split_part(_path, '/', 1) <> auth.uid()::text then raise exception 'Upload to your own folder'; end if;
  if not exists (select 1 from public.tutor_profiles where user_id = auth.uid()) then raise exception 'Save your application first'; end if;
  insert into public.tutor_documents (user_id, title, storage_path) values (auth.uid(), coalesce(nullif(trim(_title),''), 'Document'), _path) returning id into _id;
  return _id;
end $$;

-- Weekly availability: replace all windows at once.
create or replace function public.save_tutor_availability(_windows jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare w jsonb;
begin
  if not exists (select 1 from public.tutor_profiles where user_id = auth.uid()) then raise exception 'Apply as a tutor first'; end if;
  delete from public.tutor_availability where tutor_id = auth.uid();
  for w in select * from jsonb_array_elements(coalesce(_windows, '[]')) loop
    if (w->>'end_time')::time <= (w->>'start_time')::time then raise exception 'Each time slot must end after it starts'; end if;
    insert into public.tutor_availability (tutor_id, weekday, start_time, end_time, mode)
    values (auth.uid(), (w->>'weekday')::int, (w->>'start_time')::time, (w->>'end_time')::time, coalesce(w->>'mode','both'));
  end loop;
end $$;

-- ───────────────────────── Finding tutors (public) ─────────────────────────
create or replace function public.search_tutors(_subject text default null, _level text default null, _mode text default null,
    _city text default null, _q text default null, _limit int default 24, _offset int default 0)
returns table (user_id uuid, full_name text, photo_url text, city text, state text, area text, qualification text, institution text,
    bio text, subjects text[], levels text[], experience_years int, teaching_method text, rate_online_kobo int, rate_physical_kobo int,
    rating_avg numeric, rating_count int, total_count bigint)
language sql stable security definer set search_path = public as $$
  select t.user_id, t.full_name, t.photo_url, t.city, t.state, t.area, t.qualification, t.institution, t.bio, t.subjects, t.levels,
         t.experience_years, t.teaching_method, t.rate_online_kobo, t.rate_physical_kobo, t.rating_avg, t.rating_count, count(*) over ()
  from public.tutor_profiles t
  where t.status = 'approved'
    and (_subject is null or _subject = '' or exists (select 1 from unnest(t.subjects) s where s ilike _subject))
    and (_level is null or _level = '' or exists (select 1 from unnest(t.levels) l where l ilike _level))
    and (_mode is null or _mode = '' or t.teaching_method = 'both' or t.teaching_method = _mode)
    and (_city is null or _city = '' or t.city ilike '%' || _city || '%' or t.state ilike '%' || _city || '%')
    and (_q is null or _q = '' or t.full_name ilike '%' || _q || '%' or t.bio ilike '%' || _q || '%'
         or exists (select 1 from unnest(t.subjects) s where s ilike '%' || _q || '%'))
  order by t.rating_avg desc nulls last, t.rating_count desc, t.approved_at
  limit least(_limit, 60) offset _offset
$$;

create or replace function public.tutor_public_profile(_tutor uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'profile', (select jsonb_build_object('user_id', t.user_id, 'full_name', t.full_name, 'photo_url', t.photo_url, 'city', t.city, 'state', t.state,
        'area', t.area, 'qualification', t.qualification, 'institution', t.institution, 'bio', t.bio, 'subjects', t.subjects, 'levels', t.levels,
        'experience_years', t.experience_years, 'teaching_method', t.teaching_method, 'rate_online_kobo', t.rate_online_kobo,
        'rate_physical_kobo', t.rate_physical_kobo, 'rating_avg', t.rating_avg, 'rating_count', t.rating_count)
      from public.tutor_profiles t where t.user_id = _tutor and t.status = 'approved'),
    'availability', coalesce((select jsonb_agg(jsonb_build_object('weekday', a.weekday, 'start_time', a.start_time, 'end_time', a.end_time, 'mode', a.mode)
        order by a.weekday, a.start_time) from public.tutor_availability a where a.tutor_id = _tutor), '[]'),
    'reviews', coalesce((select jsonb_agg(x) from (
        select jsonb_build_object('rating', r.rating, 'comment', r.comment, 'created_at', r.created_at,
               'student', split_part(coalesce(p.full_name, 'Student'), ' ', 1)) as x
        from public.tutor_reviews r left join public.profiles p on p.id = r.student_id
        where r.tutor_id = _tutor and not r.is_hidden order by r.created_at desc limit 20) s), '[]'))
$$;

-- One-hour start times still free on a date (Lagos), for the requested mode.
create or replace function public.tutor_free_slots(_tutor uuid, _date date, _mode text default null)
returns table (starts_at timestamptz, mode text)
language sql stable security definer set search_path = public as $$
  select distinct on (s.ts) s.ts, s.mode from (
    select (gs at time zone 'Africa/Lagos') as ts, a.mode
    from public.tutor_availability a
    cross join lateral generate_series(_date + a.start_time, _date + a.end_time - interval '1 hour', interval '1 hour') gs
    where a.tutor_id = _tutor and a.weekday = extract(dow from _date)::int
      and (_mode is null or a.mode = 'both' or a.mode = _mode)
  ) s
  where s.ts >= now() + interval '3 hours'
    and exists (select 1 from public.tutor_profiles t where t.user_id = _tutor and t.status = 'approved')
    and not exists (select 1 from public.tutor_bookings b where b.tutor_id = _tutor
                    and b.status not in ('cancelled','refunded')
                    and not (b.status = 'pending_payment' and b.created_at < now() - interval '24 hours')
                    and tstzrange(b.starts_at, b.ends_at) && tstzrange(s.ts, s.ts + interval '1 hour'))
  order by s.ts
$$;

-- ───────────────────────── Booking lifecycle ─────────────────────────
create or replace function public._notify(_user uuid, _kind text, _title text, _body text, _link text) returns void
language sql security definer set search_path = public as $$
  insert into public.notifications (user_id, kind, title, body, link) values (_user, _kind, _title, _body, _link)
$$;
revoke execute on function public._notify(uuid, text, text, text, text) from public, anon, authenticated;

create or replace function public.request_booking(_tutor uuid, _subject text, _level text, _mode text, _starts_at timestamptz,
    _hours int, _notes text default null, _location text default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare t public.tutor_profiles; _rate int; _id uuid; h int; _uid uuid := auth.uid();
begin
  if _uid is null then raise exception 'Please sign in to book'; end if;
  if _uid = _tutor then raise exception 'You cannot book yourself'; end if;
  if _hours not between 1 and 4 then raise exception 'Book between 1 and 4 hours'; end if;
  if _mode not in ('online','physical') then raise exception 'Choose online or physical'; end if;
  if _mode = 'physical' and coalesce(trim(_location), '') = '' then raise exception 'Give the address for the physical lesson'; end if;
  select * into t from public.tutor_profiles where user_id = _tutor and status = 'approved';
  if t.user_id is null then raise exception 'This tutor is not taking bookings'; end if;
  if not (_subject = any (t.subjects)) then raise exception 'This tutor does not teach %', _subject; end if;
  _rate := case _mode when 'online' then t.rate_online_kobo else t.rate_physical_kobo end;
  if _rate is null then raise exception 'This tutor does not offer % lessons', _mode; end if;

  -- one booking at a time per tutor, so two students cannot take the same hour
  perform pg_advisory_xact_lock(hashtext('tutor:' || _tutor::text));
  update public.tutor_bookings set status = 'cancelled', cancel_reason = 'Not paid within 24 hours', updated_at = now()
   where tutor_id = _tutor and status = 'pending_payment' and created_at < now() - interval '24 hours';
  for h in 0 .. _hours - 1 loop
    if not exists (select 1 from public.tutor_free_slots(_tutor, (_starts_at at time zone 'Africa/Lagos')::date, _mode) f
                   where f.starts_at = _starts_at + make_interval(hours => h)) then
      raise exception 'That time is no longer free. Choose another time.';
    end if;
  end loop;

  insert into public.tutor_bookings (student_id, tutor_id, tutor_name, subject, level, mode, starts_at, ends_at, hourly_rate_kobo, total_kobo,
      status, notes, location_text)
  values (_uid, _tutor, t.full_name, _subject, nullif(trim(_level),''), _mode::public.lesson_mode, _starts_at, _starts_at + make_interval(hours => _hours),
      _rate, _rate * _hours, 'pending_payment', nullif(trim(_notes),''), case when _mode = 'physical' then trim(_location) end)
  returning id into _id;
  return _id;
end $$;

-- Student cancels: free before payment; after payment only more than 24 hours ahead (refund is then due).
create or replace function public.cancel_my_booking(_booking uuid, _reason text default null) returns void
language plpgsql security definer set search_path = public as $$
declare b public.tutor_bookings;
begin
  select * into b from public.tutor_bookings where id = _booking and student_id = auth.uid() for update;
  if b.id is null then raise exception 'Booking not found'; end if;
  if b.status = 'pending_payment' then
    update public.tutor_bookings set status = 'cancelled', cancel_reason = coalesce(nullif(trim(_reason),''), 'Cancelled by student'), updated_at = now() where id = b.id;
  elsif b.status in ('pending_tutor_confirmation','confirmed') then
    if b.starts_at < now() + interval '24 hours' then raise exception 'Less than 24 hours to go — contact the academy to cancel'; end if;
    update public.tutor_bookings set status = 'cancelled', refund_due = true, cancel_reason = coalesce(nullif(trim(_reason),''), 'Cancelled by student'), updated_at = now() where id = b.id;
    perform public._notify(b.tutor_id, 'booking', 'Session cancelled', b.subject || ' on ' || to_char(b.starts_at at time zone 'Africa/Lagos', 'Dy DD Mon, HH12:MI AM') || ' was cancelled by the student.', '/tutor/sessions');
  else raise exception 'This booking can no longer be cancelled here'; end if;
end $$;

create or replace function public.tutor_respond_booking(_booking uuid, _accept boolean, _note text default null, _meeting_link text default null) returns void
language plpgsql security definer set search_path = public as $$
declare b public.tutor_bookings;
begin
  select * into b from public.tutor_bookings where id = _booking and tutor_id = auth.uid() for update;
  if b.id is null then raise exception 'Booking not found'; end if;
  if b.status <> 'pending_tutor_confirmation' then raise exception 'This booking is not waiting for you'; end if;
  if _accept then
    update public.tutor_bookings set status = 'confirmed', confirmed_at = now(), tutor_note = nullif(trim(_note),''),
      meeting_link = coalesce(nullif(trim(_meeting_link),''), meeting_link), updated_at = now() where id = b.id;
    perform public._notify(b.student_id, 'booking', 'Your lesson is confirmed', b.tutor_name || ' confirmed ' || b.subject || ' on '
      || to_char(b.starts_at at time zone 'Africa/Lagos', 'Dy DD Mon, HH12:MI AM') || '.', '/student/bookings');
  else
    update public.tutor_bookings set status = 'cancelled', refund_due = true, cancel_reason = 'Declined by tutor' || coalesce(': ' || nullif(trim(_note),''), ''),
      updated_at = now() where id = b.id;
    perform public._notify(b.student_id, 'booking', 'Tutor couldn’t take your lesson', b.tutor_name || ' declined ' || b.subject
      || '. The academy will refund you or help you book another tutor.', '/student/bookings');
  end if;
end $$;

create or replace function public.tutor_update_session(_booking uuid, _meeting_link text default null, _complete boolean default false) returns void
language plpgsql security definer set search_path = public as $$
declare b public.tutor_bookings;
begin
  select * into b from public.tutor_bookings where id = _booking and tutor_id = auth.uid() for update;
  if b.id is null then raise exception 'Booking not found'; end if;
  if b.status not in ('confirmed','in_progress') then raise exception 'Only confirmed sessions can be updated'; end if;
  if _complete then
    if b.starts_at > now() then raise exception 'You can mark it completed once the lesson has started'; end if;
    update public.tutor_bookings set status = 'completed', completed_at = now(), updated_at = now() where id = b.id;
    perform public._notify(b.student_id, 'booking', 'How was your lesson?', 'Rate your ' || b.subject || ' lesson with ' || b.tutor_name || '.', '/student/bookings');
  else
    if _meeting_link is not null and _meeting_link !~* '^https://' then raise exception 'The meeting link must start with https://'; end if;
    update public.tutor_bookings set meeting_link = nullif(trim(_meeting_link),''), updated_at = now() where id = b.id;
    perform public._notify(b.student_id, 'booking', 'Meeting link added', 'Your ' || b.subject || ' lesson link is ready.', '/student/bookings');
  end if;
end $$;

create or replace function public.review_booking(_booking uuid, _rating int, _comment text default null) returns void
language plpgsql security definer set search_path = public as $$
declare b public.tutor_bookings;
begin
  select * into b from public.tutor_bookings where id = _booking and student_id = auth.uid();
  if b.id is null then raise exception 'Booking not found'; end if;
  if b.status <> 'completed' then raise exception 'You can review a lesson after it is completed'; end if;
  if _rating not between 1 and 5 then raise exception 'Choose 1 to 5 stars'; end if;
  insert into public.tutor_reviews (booking_id, tutor_id, student_id, rating, comment)
  values (b.id, b.tutor_id, b.student_id, _rating, nullif(trim(_comment),''))
  on conflict (booking_id) do update set rating = excluded.rating, comment = excluded.comment, created_at = now();
end $$;

create or replace function public._refresh_tutor_rating() returns trigger
language plpgsql security definer set search_path = public as $$
declare _t uuid := coalesce(new.tutor_id, old.tutor_id);
begin
  update public.tutor_profiles set
    rating_avg = (select round(avg(rating)::numeric, 2) from public.tutor_reviews where tutor_id = _t and not is_hidden),
    rating_count = (select count(*) from public.tutor_reviews where tutor_id = _t and not is_hidden)
  where user_id = _t;
  return null;
end $$;
drop trigger if exists tutor_reviews_rating on public.tutor_reviews;
create trigger tutor_reviews_rating after insert or update or delete on public.tutor_reviews
  for each row execute function public._refresh_tutor_rating();

-- The tutor's own dashboard numbers.
create or replace function public.tutor_overview() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'total_bookings', count(*) filter (where status not in ('pending_payment','cancelled','refunded')),
    'requests', count(*) filter (where status = 'pending_tutor_confirmation'),
    'upcoming', count(*) filter (where status = 'confirmed' and ends_at > now()),
    'completed', count(*) filter (where status = 'completed'),
    'students', count(distinct student_id) filter (where status in ('confirmed','completed','in_progress')),
    'hours_taught', coalesce(sum(extract(epoch from ends_at - starts_at) / 3600) filter (where status = 'completed'), 0),
    'booked_value_kobo', coalesce(sum(total_kobo) filter (where status = 'completed'), 0),
    'rating_avg', (select rating_avg from public.tutor_profiles where user_id = auth.uid()),
    'rating_count', (select rating_count from public.tutor_profiles where user_id = auth.uid()))
  from public.tutor_bookings where tutor_id = auth.uid()
$$;

-- Student names for a tutor's own bookings (the tutor cannot read profiles directly).
create or replace function public.tutor_bookings_detail()
returns table (id uuid, student_name text, student_phone text, subject text, level text, mode public.lesson_mode, starts_at timestamptz, ends_at timestamptz,
    total_kobo int, status public.booking_status, meeting_link text, location_text text, notes text, tutor_note text, cancel_reason text, rating int, review text)
language sql stable security definer set search_path = public as $$
  select b.id, coalesce(p.full_name, 'Student'),
         case when b.status in ('confirmed','in_progress') then p.phone end,  -- phone only once the lesson is confirmed
         b.subject, b.level, b.mode, b.starts_at, b.ends_at, b.total_kobo, b.status, b.meeting_link,
         case when b.status in ('pending_tutor_confirmation','confirmed','in_progress','completed') then b.location_text end,
         b.notes, b.tutor_note, b.cancel_reason, r.rating, r.comment
  from public.tutor_bookings b left join public.profiles p on p.id = b.student_id left join public.tutor_reviews r on r.booking_id = b.id
  where b.tutor_id = auth.uid() and b.status <> 'pending_payment'
  order by b.starts_at desc
$$;

-- ───────────────────────── Admin ─────────────────────────
create or replace function public.admin_list_tutors(_status public.tutor_status default null, _search text default null)
returns table (user_id uuid, full_name text, email text, phone text, city text, subjects text[], levels text[], teaching_method text,
    status public.tutor_status, documents int, bank_verified boolean, rating_avg numeric, rating_count int, created_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  perform public._require_admin();
  return query select t.user_id, t.full_name, u.email::text, t.phone, t.city, t.subjects, t.levels, t.teaching_method, t.status,
      (select count(*)::int from public.tutor_documents d where d.user_id = t.user_id), coalesce(ba.verified, false), t.rating_avg, t.rating_count, t.created_at
    from public.tutor_profiles t join auth.users u on u.id = t.user_id left join public.tutor_bank_accounts ba on ba.user_id = t.user_id
    where (_status is null or t.status = _status)
      and (coalesce(_search,'') = '' or t.full_name ilike '%'||_search||'%' or u.email ilike '%'||_search||'%' or t.phone ilike '%'||_search||'%')
    order by case t.status when 'submitted' then 0 when 'under_review' then 1 else 2 end, t.created_at desc;
end $$;

create or replace function public.admin_set_tutor_status(_tutor uuid, _status public.tutor_status, _note text default null) returns void
language plpgsql security definer set search_path = public as $$
declare _name text;
begin
  perform public._require_admin();
  update public.tutor_profiles set status = _status, review_note = nullif(trim(_note),''), updated_at = now(),
    approved_at = case when _status = 'approved' then coalesce(approved_at, now()) else approved_at end
  where user_id = _tutor returning full_name into _name;
  if _name is null then raise exception 'Tutor not found'; end if;
  if _status = 'approved' then insert into public.user_roles (user_id, role) values (_tutor, 'tutor') on conflict do nothing;
  else delete from public.user_roles where user_id = _tutor and role = 'tutor'; end if;
  perform public._notify(_tutor, 'tutor', case _status
      when 'approved' then 'You’re approved as a LifeChanger tutor'
      when 'under_review' then 'Your tutor application is being reviewed'
      when 'rejected' then 'Your tutor application needs changes'
      when 'suspended' then 'Your tutor account is suspended'
      else 'Tutor application update' end,
    coalesce(nullif(trim(_note),''), case when _status = 'approved' then 'Set your weekly availability so students can book you.' end), '/tutor');
  perform public._audit('tutor_' || _status::text, 'tutor', _tutor::text, jsonb_build_object('name', _name, 'note', _note));
end $$;

create or replace function public.admin_verify_bank(_tutor uuid, _verified boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public._require_admin();
  update public.tutor_bank_accounts set verified = _verified, updated_at = now() where user_id = _tutor;
  perform public._audit(case when _verified then 'bank_verified' else 'bank_unverified' end, 'tutor', _tutor::text, '{}');
end $$;

create or replace function public.admin_list_bookings(_status public.booking_status default null, _search text default null)
returns table (id uuid, code text, student_id uuid, student_name text, student_email text, tutor_id uuid, tutor_name text, subject text, level text,
    mode public.lesson_mode, starts_at timestamptz, ends_at timestamptz, total_kobo int, status public.booking_status, refund_due boolean,
    cancel_reason text, paid_at timestamptz, created_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  perform public._require_admin();
  return query select b.id, upper(left(b.id::text, 8)), b.student_id, coalesce(p.full_name, ''), u.email::text, b.tutor_id, b.tutor_name, b.subject, b.level,
      b.mode, b.starts_at, b.ends_at, b.total_kobo, b.status, b.refund_due, b.cancel_reason, b.paid_at, b.created_at
    from public.tutor_bookings b join auth.users u on u.id = b.student_id left join public.profiles p on p.id = b.student_id
    where (_status is null or b.status = _status)
      and (coalesce(_search,'') = '' or b.tutor_name ilike '%'||_search||'%' or p.full_name ilike '%'||_search||'%'
           or u.email ilike '%'||_search||'%' or upper(left(b.id::text, 8)) = upper(trim(_search)))
    order by b.created_at desc limit 300;
end $$;

-- Payment for a lesson, until Paystack confirms it automatically.
create or replace function public.admin_mark_booking_paid(_booking uuid, _reference text, _amount_kobo int, _channel text default 'paystack_link') returns void
language plpgsql security definer set search_path = public as $$
declare b public.tutor_bookings;
begin
  perform public._require_admin();
  select * into b from public.tutor_bookings where id = _booking for update;
  if b.id is null then raise exception 'Booking not found'; end if;
  if b.status not in ('pending_payment','cancelled') then raise exception 'This booking is already paid'; end if;
  if coalesce(trim(_reference),'') = '' then raise exception 'Enter the payment reference'; end if;
  if exists (select 1 from public.payment_transactions where reference = trim(_reference)) then raise exception 'That reference was already recorded'; end if;
  if _amount_kobo < b.total_kobo then raise exception 'Amount is less than the lesson price (%)', b.total_kobo / 100; end if;
  -- the slot may have been taken while an unpaid request was waiting
  if exists (select 1 from public.tutor_bookings o where o.tutor_id = b.tutor_id and o.id <> b.id
             and o.status not in ('pending_payment','cancelled','refunded') and tstzrange(o.starts_at, o.ends_at) && tstzrange(b.starts_at, b.ends_at)) then
    raise exception 'The tutor is already booked at that time. Record the payment as a refund or move the lesson.';
  end if;
  insert into public.payment_transactions (user_id, booking_id, reference, amount_kobo, status, channel, purpose, paid_at)
  values (b.student_id, b.id, trim(_reference), _amount_kobo, 'success', _channel, 'tutoring', now());
  update public.tutor_bookings set status = 'pending_tutor_confirmation', paid_at = now(), cancel_reason = null, updated_at = now() where id = b.id;
  perform public._notify(b.student_id, 'payment', 'Payment received', 'We’ve received your payment for ' || b.subject || '. ' || b.tutor_name || ' will confirm shortly.', '/student/bookings');
  perform public._notify(b.tutor_id, 'booking', 'New lesson request', b.subject || ' on ' || to_char(b.starts_at at time zone 'Africa/Lagos', 'Dy DD Mon, HH12:MI AM') || ' — please accept or decline.', '/tutor/requests');
  perform public._audit('booking_paid', 'booking', b.id::text, jsonb_build_object('reference', trim(_reference), 'amount_kobo', _amount_kobo));
end $$;

create or replace function public.admin_update_booking(_booking uuid, _action text, _note text default null) returns void
language plpgsql security definer set search_path = public as $$
declare b public.tutor_bookings;
begin
  perform public._require_admin();
  select * into b from public.tutor_bookings where id = _booking for update;
  if b.id is null then raise exception 'Booking not found'; end if;
  if _action = 'cancel' then
    if b.status in ('completed','refunded','cancelled') then raise exception 'This booking is already closed'; end if;
    update public.tutor_bookings set status = 'cancelled', refund_due = (b.paid_at is not null), cancel_reason = coalesce(nullif(trim(_note),''), 'Cancelled by the academy'), updated_at = now() where id = b.id;
    perform public._notify(b.student_id, 'booking', 'Lesson cancelled', b.subject || ' with ' || b.tutor_name || ' was cancelled by the academy.', '/student/bookings');
    if b.status <> 'pending_payment' then perform public._notify(b.tutor_id, 'booking', 'Lesson cancelled', b.subject || ' was cancelled by the academy.', '/tutor/sessions'); end if;
  elsif _action = 'refunded' then
    if not b.refund_due then raise exception 'No refund is due on this booking'; end if;
    update public.tutor_bookings set status = 'refunded', refund_due = false, updated_at = now() where id = b.id;
    update public.payment_transactions set status = 'reversed' where booking_id = b.id and status = 'success';
  elsif _action = 'complete' then
    if b.status not in ('confirmed','in_progress') then raise exception 'Only confirmed lessons can be completed'; end if;
    update public.tutor_bookings set status = 'completed', completed_at = now(), updated_at = now() where id = b.id;
  else raise exception 'Unknown action'; end if;
  perform public._audit('booking_' || _action, 'booking', b.id::text, jsonb_build_object('note', _note));
end $$;

create or replace function public.admin_hide_review(_review uuid, _hidden boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public._require_admin();
  update public.tutor_reviews set is_hidden = _hidden where id = _review;
  perform public._audit(case when _hidden then 'review_hidden' else 'review_shown' end, 'review', _review::text, '{}');
end $$;

grant execute on function public.search_tutors(text, text, text, text, text, int, int), public.tutor_public_profile(uuid),
  public.tutor_free_slots(uuid, date, text) to anon, authenticated;
grant execute on function public.save_tutor_application(jsonb, jsonb), public.add_tutor_document(text, text), public.save_tutor_availability(jsonb),
  public.request_booking(uuid, text, text, text, timestamptz, int, text, text), public.cancel_my_booking(uuid, text),
  public.tutor_respond_booking(uuid, boolean, text, text), public.tutor_update_session(uuid, text, boolean), public.review_booking(uuid, int, text),
  public.tutor_overview(), public.tutor_bookings_detail(),
  public.admin_list_tutors(public.tutor_status, text), public.admin_set_tutor_status(uuid, public.tutor_status, text), public.admin_verify_bank(uuid, boolean),
  public.admin_list_bookings(public.booking_status, text), public.admin_mark_booking_paid(uuid, text, int, text),
  public.admin_update_booking(uuid, text, text), public.admin_hide_review(uuid, boolean) to authenticated;


-- ═════════════ Tutor CV ═════════════
-- LifeChanger Tutors — tutor CV.
-- Tutors upload a CV with their application (and can replace it while they wait for approval).
-- Documents now carry a kind so admins can see at a glance whether the CV, certificates and ID are in.
-- Safe to run more than once.

alter table public.tutor_documents add column if not exists kind text not null default 'other';
do $$ begin
  alter table public.tutor_documents add constraint tutor_documents_kind_check check (kind in ('cv','certificate','id','other'));
exception when duplicate_object then null; end $$;

drop function if exists public.add_tutor_document(text, text);
create or replace function public.add_tutor_document(_title text, _path text, _kind text default 'other') returns uuid
language plpgsql security definer set search_path = public as $$
declare _id uuid;
begin
  if split_part(_path, '/', 1) <> auth.uid()::text then raise exception 'Upload to your own folder'; end if;
  if not exists (select 1 from public.tutor_profiles where user_id = auth.uid()) then raise exception 'Save your application first'; end if;
  if _kind not in ('cv','certificate','id','other') then raise exception 'Unknown document type'; end if;
  -- one CV at a time: a new one replaces the old record (the app removes the old file)
  if _kind = 'cv' then delete from public.tutor_documents where user_id = auth.uid() and kind = 'cv'; end if;
  insert into public.tutor_documents (user_id, title, storage_path, kind)
  values (auth.uid(), coalesce(nullif(trim(_title),''), case _kind when 'cv' then 'CV' else 'Document' end), _path, _kind)
  returning id into _id;
  return _id;
end $$;
grant execute on function public.add_tutor_document(text, text, text) to authenticated;

drop function if exists public.admin_list_tutors(public.tutor_status, text);
create or replace function public.admin_list_tutors(_status public.tutor_status default null, _search text default null)
returns table (user_id uuid, full_name text, email text, phone text, city text, subjects text[], levels text[], teaching_method text,
    status public.tutor_status, documents int, has_cv boolean, bank_verified boolean, rating_avg numeric, rating_count int, created_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  perform public._require_admin();
  return query select t.user_id, t.full_name, u.email::text, t.phone, t.city, t.subjects, t.levels, t.teaching_method, t.status,
      (select count(*)::int from public.tutor_documents d where d.user_id = t.user_id),
      exists (select 1 from public.tutor_documents d where d.user_id = t.user_id and d.kind = 'cv'),
      coalesce(ba.verified, false), t.rating_avg, t.rating_count, t.created_at
    from public.tutor_profiles t join auth.users u on u.id = t.user_id left join public.tutor_bank_accounts ba on ba.user_id = t.user_id
    where (_status is null or t.status = _status)
      and (coalesce(_search,'') = '' or t.full_name ilike '%'||_search||'%' or u.email ilike '%'||_search||'%' or t.phone ilike '%'||_search||'%')
    order by case t.status when 'submitted' then 0 when 'under_review' then 1 else 2 end, t.created_at desc;
end $$;
grant execute on function public.admin_list_tutors(public.tutor_status, text) to authenticated;


-- ═════════════ Tutor applications (no account) ═════════════
-- LifeChanger Tutors — apply to teach without an account.
-- Anyone can fill in the tutor application from the website (with CV and documents). The academy reviews it;
-- on approval the "tutor-application-decision" Edge Function creates the tutor's login, copies the application
-- into a tutor profile and emails the login details. Applicants never create an account themselves.
-- Safe to run more than once.

create table if not exists public.tutor_applications (
  id uuid primary key,                                  -- chosen by the browser so files can be uploaded first
  email text not null,
  full_name text not null,
  phone text not null,
  photo_path text,                                      -- tutor-documents: applications/<id>/…
  city text not null,
  state text not null,
  area text,
  qualification text not null,
  institution text not null,
  bio text not null default '',
  subjects text[] not null default '{}',
  levels text[] not null default '{}',
  experience_years int not null default 0 check (experience_years between 0 and 60),
  teaching_method text not null default 'both' check (teaching_method in ('online','physical','both')),
  rate_online_kobo int,
  rate_physical_kobo int,
  working_days text,
  working_hours text,
  bank_name text,
  account_number text check (account_number is null or account_number ~ '^[0-9]{10}$'),
  account_name text,
  cv_path text not null,
  documents jsonb not null default '[]',                -- [{title, kind, path}]
  status text not null default 'pending' check (status in ('pending','under_review','approved','rejected')),
  admin_note text,
  reviewed_by uuid references auth.users(id),
  reviewed_at timestamptz,
  user_id uuid references auth.users(id) on delete set null,   -- the account created on approval
  received_email_at timestamptz,
  decision_email_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists tutor_applications_status_idx on public.tutor_applications(status, created_at desc);
create index if not exists tutor_applications_email_idx on public.tutor_applications(lower(email));
alter table public.tutor_applications enable row level security;
drop policy if exists tutor_applications_admin_read on public.tutor_applications;
create policy tutor_applications_admin_read on public.tutor_applications for select to authenticated using (public.has_role('admin'));

-- Uploads from the public form go to tutor-documents/applications/<application id>/… (write-only for the public).
update storage.buckets set file_size_limit = 10 * 1024 * 1024,
  allowed_mime_types = array['application/pdf','application/msword','application/vnd.openxmlformats-officedocument.wordprocessingml.document',
                             'image/jpeg','image/png','image/webp','image/heic']
where id = 'tutor-documents';
-- Files can only be added before the application is submitted.
create or replace function public._application_submitted(_id text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.tutor_applications a where a.id::text = _id)
$$;
grant execute on function public._application_submitted(text) to anon, authenticated;
drop policy if exists tutor_application_uploads on storage.objects;
create policy tutor_application_uploads on storage.objects for insert to anon, authenticated
  with check (bucket_id = 'tutor-documents' and (storage.foldername(name))[1] = 'applications'
              and (storage.foldername(name))[2] ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
              and not public._application_submitted((storage.foldername(name))[2]));
-- After approval the tutor can open the files that became their documents.
drop policy if exists tutor_docs_linked_read on storage.objects;
create policy tutor_docs_linked_read on storage.objects for select to authenticated
  using (bucket_id = 'tutor-documents' and exists (select 1 from public.tutor_documents d where d.storage_path = name and d.user_id = auth.uid()));
drop policy if exists tutor_docs_linked_delete on storage.objects;
create policy tutor_docs_linked_delete on storage.objects for delete to authenticated
  using (bucket_id = 'tutor-documents' and exists (select 1 from public.tutor_documents d where d.storage_path = name and d.user_id = auth.uid()));

create or replace function public._file_uploaded(_path text) returns boolean
language sql stable security definer set search_path = public, storage as $$
  select exists (select 1 from storage.objects o where o.bucket_id = 'tutor-documents' and o.name = _path)
$$;
revoke execute on function public._file_uploaded(text) from public, anon, authenticated;

-- The public form calls this after uploading the files.
create or replace function public.submit_tutor_application(_id uuid, _a jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare _email text := lower(trim(_a->>'email')); _prefix text := 'applications/' || _id::text || '/'; d jsonb;
begin
  if coalesce(_a->>'website', '') <> '' then raise exception 'Something went wrong. Please try again.'; end if;  -- bots fill hidden fields
  if _email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Enter a valid email address'; end if;
  if exists (select 1 from public.tutor_applications where lower(email) = _email and status in ('pending','under_review')) then
    raise exception 'We already have an application from %. We’ll email you once it has been reviewed.', _email;
  end if;
  if exists (select 1 from public.tutor_profiles t join auth.users u on u.id = t.user_id where lower(u.email) = _email and t.status = 'approved') then
    raise exception 'You’re already a LifeChanger tutor. Log in with %.', _email;
  end if;
  if coalesce(trim(_a->>'full_name'),'') = '' or coalesce(trim(_a->>'phone'),'') = '' or coalesce(trim(_a->>'city'),'') = ''
     or coalesce(trim(_a->>'qualification'),'') = '' or coalesce(trim(_a->>'institution'),'') = '' then
    raise exception 'Fill in your name, phone, city, qualification and institution';
  end if;
  if jsonb_array_length(coalesce(_a->'subjects','[]')) = 0 then raise exception 'Choose at least one subject'; end if;
  if jsonb_array_length(coalesce(_a->'levels','[]')) = 0 then raise exception 'Choose at least one level'; end if;
  if coalesce(_a->>'teaching_method','both') not in ('online','physical','both') then raise exception 'Choose how you teach'; end if;
  if (_a->>'teaching_method') in ('online','both') and coalesce((_a->>'rate_online_kobo')::int, 0) <= 0 then raise exception 'Set your hourly rate for online lessons'; end if;
  if (_a->>'teaching_method') in ('physical','both') and coalesce((_a->>'rate_physical_kobo')::int, 0) <= 0 then raise exception 'Set your hourly rate for physical lessons'; end if;
  if coalesce(_a->>'cv_path','') = '' or left(_a->>'cv_path', length(_prefix)) <> _prefix or not public._file_uploaded(_a->>'cv_path') then
    raise exception 'Upload your CV';
  end if;
  if coalesce(_a->>'photo_path','') <> '' and (left(_a->>'photo_path', length(_prefix)) <> _prefix or not public._file_uploaded(_a->>'photo_path')) then
    raise exception 'Your photo didn’t upload. Please try again.';
  end if;
  for d in select * from jsonb_array_elements(coalesce(_a->'documents','[]')) loop
    if left(d->>'path', length(_prefix)) <> _prefix or not public._file_uploaded(d->>'path') then raise exception 'A document didn’t upload. Please try again.'; end if;
  end loop;

  insert into public.tutor_applications (id, email, full_name, phone, photo_path, city, state, area, qualification, institution, bio, subjects, levels,
      experience_years, teaching_method, rate_online_kobo, rate_physical_kobo, working_days, working_hours, bank_name, account_number, account_name,
      cv_path, documents)
  values (_id, _email, trim(_a->>'full_name'), trim(_a->>'phone'), nullif(_a->>'photo_path',''), trim(_a->>'city'),
      coalesce(nullif(trim(_a->>'state'),''), 'Plateau'), nullif(trim(_a->>'area'),''), trim(_a->>'qualification'), trim(_a->>'institution'),
      coalesce(_a->>'bio',''), array(select jsonb_array_elements_text(_a->'subjects')), array(select jsonb_array_elements_text(_a->'levels')),
      coalesce((_a->>'experience_years')::int, 0), _a->>'teaching_method',
      case when (_a->>'teaching_method') = 'physical' then null else (_a->>'rate_online_kobo')::int end,
      case when (_a->>'teaching_method') = 'online' then null else (_a->>'rate_physical_kobo')::int end,
      nullif(trim(_a->>'working_days'),''), nullif(trim(_a->>'working_hours'),''),
      nullif(trim(_a->>'bank_name'),''), nullif(regexp_replace(coalesce(_a->>'account_number',''), '\s', '', 'g'),''), nullif(trim(_a->>'account_name'),''),
      _a->>'cv_path', coalesce(_a->'documents','[]'));

  -- let the admins know in the portal too
  insert into public.notifications (user_id, kind, title, body, link)
  select r.user_id, 'tutor', 'New tutor application', trim(_a->>'full_name') || ' applied to teach ' || array_to_string(array(select jsonb_array_elements_text(_a->'subjects')), ', ') || '.',
         '/admin/tutors/applications/' || _id
  from public.user_roles r where r.role = 'admin';
end $$;
grant execute on function public.submit_tutor_application(uuid, jsonb) to anon, authenticated;

create or replace function public.admin_set_application_status(_id uuid, _status text, _note text default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public._require_admin();
  if _status not in ('pending','under_review') then raise exception 'Use Approve or Reject for a decision'; end if;
  update public.tutor_applications set status = _status, admin_note = coalesce(nullif(trim(_note),''), admin_note)
   where id = _id and status in ('pending','under_review');
  if not found then raise exception 'This application has already been decided'; end if;
end $$;
grant execute on function public.admin_set_application_status(uuid, text, text) to authenticated;

-- ───────────── Used only by the Edge Function (service role) ─────────────
create or replace function public._user_id_by_email(_email text) returns uuid
language sql stable security definer set search_path = public as $$
  select id from auth.users where lower(email) = lower(trim(_email)) limit 1
$$;

create or replace function public._approve_tutor_application(_id uuid, _user uuid, _admin uuid, _photo_url text default null) returns void
language plpgsql security definer set search_path = public as $$
declare a public.tutor_applications; d jsonb;
begin
  select * into a from public.tutor_applications where id = _id for update;
  if a.id is null then raise exception 'Application not found'; end if;
  if a.status = 'approved' then raise exception 'This application was already approved'; end if;

  update public.profiles set full_name = case when full_name = '' then a.full_name else full_name end, phone = coalesce(phone, a.phone)
   where id = _user;

  insert into public.tutor_profiles as t (user_id, full_name, phone, photo_url, city, state, area, qualification, institution, bio, subjects, levels,
      experience_years, teaching_method, rate_online_kobo, rate_physical_kobo, working_days, working_hours, status, approved_at, review_note)
  values (_user, a.full_name, a.phone, _photo_url, a.city, a.state, a.area, a.qualification, a.institution, a.bio, a.subjects, a.levels,
      a.experience_years, a.teaching_method, a.rate_online_kobo, a.rate_physical_kobo, a.working_days, a.working_hours, 'approved', now(), a.admin_note)
  on conflict (user_id) do update set full_name = excluded.full_name, phone = excluded.phone, photo_url = coalesce(excluded.photo_url, t.photo_url),
      city = excluded.city, state = excluded.state, area = excluded.area, qualification = excluded.qualification, institution = excluded.institution,
      bio = excluded.bio, subjects = excluded.subjects, levels = excluded.levels, experience_years = excluded.experience_years,
      teaching_method = excluded.teaching_method, rate_online_kobo = excluded.rate_online_kobo, rate_physical_kobo = excluded.rate_physical_kobo,
      working_days = excluded.working_days, working_hours = excluded.working_hours, status = 'approved', approved_at = coalesce(t.approved_at, now()), updated_at = now();

  if a.account_number is not null then
    insert into public.tutor_bank_accounts (user_id, bank_name, account_number, account_name)
    values (_user, coalesce(a.bank_name, ''), a.account_number, coalesce(a.account_name, a.full_name))
    on conflict (user_id) do update set bank_name = excluded.bank_name, account_number = excluded.account_number, account_name = excluded.account_name, updated_at = now();
  end if;

  delete from public.tutor_documents where user_id = _user and kind = 'cv';
  insert into public.tutor_documents (user_id, title, storage_path, kind) values (_user, 'CV — ' || a.full_name, a.cv_path, 'cv');
  for d in select * from jsonb_array_elements(a.documents) loop
    insert into public.tutor_documents (user_id, title, storage_path, kind)
    values (_user, coalesce(nullif(d->>'title',''), 'Document'), d->>'path', coalesce(nullif(d->>'kind',''), 'other'));
  end loop;

  insert into public.user_roles (user_id, role) values (_user, 'tutor') on conflict do nothing;
  update public.tutor_applications set status = 'approved', user_id = _user, reviewed_by = _admin, reviewed_at = now() where id = _id;
  insert into public.notifications (user_id, kind, title, body, link)
  values (_user, 'tutor', 'Welcome to LifeChanger Tutors', 'Set your weekly availability so students can book you.', '/tutor/availability');
  insert into public.audit_logs (actor_id, action, target_type, target_id, details)
  values (_admin, 'tutor_application_approved', 'tutor_application', _id::text, jsonb_build_object('email', a.email, 'name', a.full_name));
end $$;

create or replace function public._reject_tutor_application(_id uuid, _admin uuid, _note text) returns void
language plpgsql security definer set search_path = public as $$
declare a public.tutor_applications;
begin
  update public.tutor_applications set status = 'rejected', admin_note = nullif(trim(_note),''), reviewed_by = _admin, reviewed_at = now()
   where id = _id and status in ('pending','under_review') returning * into a;
  if a.id is null then raise exception 'This application has already been decided'; end if;
  insert into public.audit_logs (actor_id, action, target_type, target_id, details)
  values (_admin, 'tutor_application_rejected', 'tutor_application', _id::text, jsonb_build_object('email', a.email, 'name', a.full_name, 'note', _note));
end $$;

revoke execute on function public._user_id_by_email(text), public._approve_tutor_application(uuid, uuid, uuid, text),
  public._reject_tutor_application(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public._user_id_by_email(text), public._approve_tutor_application(uuid, uuid, uuid, text),
  public._reject_tutor_application(uuid, uuid, text) to service_role;


-- ═════════════ Paystack ═════════════
-- LifeChanger Tutors — Phase 4: Paystack checkout.
-- The "paystack" Edge Function starts a checkout (_paystack_start), and when Paystack confirms the payment
-- (signed webhook, or the student returning from checkout) it calls _paystack_fulfil, which unlocks the plan or
-- course, or sends a paid tutor booking to the tutor. Amounts always come from the database, never the browser,
-- and a payment is only fulfilled once. Safe to run more than once.

-- Pending payments are recorded before the student goes to Paystack.
do $$ declare c record; begin
  for c in select conname from pg_constraint where conrelid = 'public.payment_transactions'::regclass and contype = 'c'
           and pg_get_constraintdef(oid) ilike '%status%' loop
    execute format('alter table public.payment_transactions drop constraint %I', c.conname);
  end loop;
end $$;
alter table public.payment_transactions add constraint payment_transactions_status_check
  check (status in ('pending','success','failed','abandoned','reversed'));
alter table public.payment_transactions add column if not exists plan_id uuid references public.subscription_plans(id);
alter table public.payment_transactions add column if not exists course_id uuid references public.courses(id);
alter table public.payment_transactions add column if not exists description text;
alter table public.payment_transactions add column if not exists gateway jsonb;
alter table public.payment_transactions add column if not exists updated_at timestamptz not null default now();
create index if not exists payment_transactions_user_idx on public.payment_transactions(user_id, created_at desc);

-- Academy-wide settings (commission for tutor lessons, used by earnings and payouts).
create table if not exists public.app_settings (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);
alter table public.app_settings enable row level security;
drop policy if exists app_settings_read on public.app_settings;
create policy app_settings_read on public.app_settings for select to authenticated using (true);
drop policy if exists app_settings_admin on public.app_settings;
create policy app_settings_admin on public.app_settings for all to authenticated using (public.has_role('admin')) with check (public.has_role('admin'));
insert into public.app_settings (key, value) values ('tutor_commission_percent', '20') on conflict (key) do nothing;

-- ───────────── Start a checkout (called by the Edge Function for the signed-in student) ─────────────
create or replace function public._paystack_start(_user uuid, _kind text, _id uuid)
returns table (reference text, amount_kobo int, email text, description text)
language plpgsql security definer set search_path = public as $$
declare _email text; _amount int; _desc text; _purpose text; _plan uuid; _course uuid; _booking uuid; _ref text;
        p public.subscription_plans; c public.courses; b public.tutor_bookings;
begin
  select u.email into _email from auth.users u where u.id = _user;
  if _email is null then raise exception 'Account not found'; end if;

  if _kind = 'plan' then
    select * into p from public.subscription_plans where id = _id and is_active;
    if p.id is null then raise exception 'This plan is not available'; end if;
    _amount := p.price_kobo; _desc := p.name || ' plan'; _purpose := 'plan'; _plan := p.id;
  elsif _kind = 'course' then
    select * into c from public.courses where id = _id and is_published;
    if c.id is null then raise exception 'This course is not available'; end if;
    if coalesce(c.price_kobo, 0) <= 0 then raise exception 'This course is only available through a subscription plan'; end if;
    _amount := c.price_kobo; _desc := c.title; _purpose := 'course'; _course := c.id;
  elsif _kind = 'booking' then
    select * into b from public.tutor_bookings where id = _id and student_id = _user;
    if b.id is null then raise exception 'Booking not found'; end if;
    if b.status <> 'pending_payment' then raise exception 'This lesson is already paid or closed'; end if;
    if b.created_at < now() - interval '24 hours' then raise exception 'This booking request expired. Please book the time again.'; end if;
    if b.starts_at < now() + interval '1 hour' then raise exception 'This lesson starts too soon to pay online. Please book another time.'; end if;
    if exists (select 1 from public.tutor_bookings o where o.tutor_id = b.tutor_id and o.id <> b.id
               and o.status not in ('pending_payment','cancelled','refunded') and tstzrange(o.starts_at, o.ends_at) && tstzrange(b.starts_at, b.ends_at)) then
      raise exception 'Sorry, that time has just been taken. Please book another time.';
    end if;
    _amount := b.total_kobo; _desc := b.subject || ' lesson with ' || b.tutor_name; _purpose := 'tutoring'; _booking := b.id;
  else raise exception 'Unknown payment type';
  end if;
  if _amount < 10000 then raise exception 'Amount is too small to pay online'; end if;   -- Paystack minimum ₦100

  _ref := 'LCT-' || upper(substr(_purpose, 1, 2)) || '-' || to_char(now() at time zone 'Africa/Lagos', 'YYMMDD') || '-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10));
  insert into public.payment_transactions (user_id, booking_id, plan_id, course_id, reference, amount_kobo, status, channel, purpose, description)
  values (_user, _booking, _plan, _course, _ref, _amount, 'pending', 'paystack', _purpose, _desc);
  return query select _ref, _amount, _email, _desc;
end $$;

-- ───────────── Fulfil a confirmed payment (once) ─────────────
create or replace function public._paystack_fulfil(_reference text, _amount_kobo int, _channel text default null, _paid_at timestamptz default now(), _gateway jsonb default null)
returns text language plpgsql security definer set search_path = public as $$
declare t public.payment_transactions; _purchase uuid; _d int; _lbl text; _start timestamptz; b public.tutor_bookings;
        p public.subscription_plans; c public.courses;
begin
  select * into t from public.payment_transactions where reference = _reference for update;
  if t.id is null then return 'unknown_reference'; end if;
  if t.status = 'success' then return 'already_fulfilled'; end if;
  if _amount_kobo < t.amount_kobo then
    update public.payment_transactions set gateway = _gateway, updated_at = now() where id = t.id;
    insert into public.audit_logs (action, target_type, target_id, details)
    values ('paystack_amount_mismatch', 'payment', t.id::text, jsonb_build_object('reference', _reference, 'expected', t.amount_kobo, 'paid', _amount_kobo));
    return 'amount_mismatch';
  end if;
  update public.payment_transactions set status = 'success', paid_at = coalesce(_paid_at, now()), channel = coalesce(_channel, channel),
    gateway = _gateway, updated_at = now() where id = t.id;

  if t.purpose in ('plan','course') then
    if t.plan_id is not null then
      select * into p from public.subscription_plans where id = t.plan_id;
      _d := p.duration_days; _lbl := p.name || ' plan';
      -- renewing early: the new period starts when the current one ends
      select max(expires_at) into _start from public.access_entitlements
       where user_id = t.user_id and scope = 'all_courses' and status = 'active' and expires_at > now();
    else
      select * into c from public.courses where id = t.course_id;
      _d := c.access_days; _lbl := c.title;
      select max(expires_at) into _start from public.access_entitlements
       where user_id = t.user_id and scope = 'course' and course_id = t.course_id and status = 'active' and expires_at > now();
    end if;
    _start := greatest(coalesce(_start, now()), now());
    insert into public.purchases (user_id, kind, course_id, plan_id, amount_kobo, status, paystack_reference, paid_at)
    values (t.user_id, t.purpose::public.purchase_kind, t.course_id, t.plan_id, _amount_kobo, 'paid', _reference, coalesce(_paid_at, now()))
    returning id into _purchase;
    update public.payment_transactions set purchase_id = _purchase where id = t.id;
    insert into public.access_entitlements (user_id, scope, course_id, plan_id, label, starts_at, expires_at, source_purchase_id)
    values (t.user_id, case when t.plan_id is not null then 'all_courses' else 'course' end::public.entitlement_scope, t.course_id, t.plan_id,
            _lbl || case when _d is null then ' — lifetime' else ' — ' || _d || ' days' end, _start,
            case when _d is null then null else _start + make_interval(days => _d) end, _purchase);
    insert into public.notifications (user_id, kind, title, body, link)
    values (t.user_id, 'payment', 'Payment successful',
            '₦' || to_char(_amount_kobo / 100, 'FM999,999,999') || ' for ' || _lbl || '. ' ||
            case when _d is null then 'You have lifetime access.' else 'Your access runs for ' || _d || ' days.' end, '/student/subscriptions');
    return 'fulfilled';
  end if;

  -- tutor lesson
  select * into b from public.tutor_bookings where id = t.booking_id for update;
  if b.id is null then return 'fulfilled'; end if;
  if b.status = 'pending_payment' or (b.status = 'cancelled' and b.paid_at is null) then
    if exists (select 1 from public.tutor_bookings o where o.tutor_id = b.tutor_id and o.id <> b.id
               and o.status not in ('pending_payment','cancelled','refunded') and tstzrange(o.starts_at, o.ends_at) && tstzrange(b.starts_at, b.ends_at)) then
      -- someone else paid for the same time first: keep the money on record as a refund
      update public.tutor_bookings set status = 'cancelled', paid_at = now(), refund_due = true,
        cancel_reason = 'The time was taken before your payment completed — refund due', updated_at = now() where id = b.id;
      insert into public.notifications (user_id, kind, title, body, link)
      values (b.student_id, 'payment', 'Payment received — time no longer free',
              'Your payment for ' || b.subject || ' arrived after that time was booked. The academy will refund you or help you rebook.', '/student/bookings');
      return 'fulfilled_refund_due';
    end if;
    update public.tutor_bookings set status = 'pending_tutor_confirmation', paid_at = now(), cancel_reason = null, updated_at = now() where id = b.id;
    insert into public.notifications (user_id, kind, title, body, link) values
      (b.student_id, 'payment', 'Payment successful', 'We’ve received your payment for ' || b.subject || '. ' || b.tutor_name || ' will confirm shortly.', '/student/bookings'),
      (b.tutor_id, 'booking', 'New lesson request', b.subject || ' on ' || to_char(b.starts_at at time zone 'Africa/Lagos', 'Dy DD Mon, HH12:MI AM') || ' — please accept or decline.', '/tutor/requests');
  else
    update public.tutor_bookings set refund_due = true, updated_at = now() where id = b.id and b.paid_at is null;
  end if;
  return 'fulfilled';
end $$;

create or replace function public._paystack_mark(_reference text, _status text, _gateway jsonb default null) returns void
language sql security definer set search_path = public as $$
  update public.payment_transactions set status = _status, gateway = coalesce(_gateway, gateway), updated_at = now()
   where reference = _reference and status = 'pending' and _status in ('failed','abandoned')
$$;

revoke execute on function public._paystack_start(uuid, text, uuid), public._paystack_fulfil(text, int, text, timestamptz, jsonb),
  public._paystack_mark(text, text, jsonb) from public, anon, authenticated;
grant execute on function public._paystack_start(uuid, text, uuid), public._paystack_fulfil(text, int, text, timestamptz, jsonb),
  public._paystack_mark(text, text, jsonb) to service_role;


-- ═════════════ Tutor earnings and payouts ═════════════
-- LifeChanger Tutors — tutor earnings and payouts.
-- The academy keeps a commission on each tutor lesson (35%, editable in Admin → Settings). The rate is fixed on
-- each lesson when it is completed, so a later change never alters past earnings. Tutors request payouts of
-- their available balance; an admin approves, sends the bank transfer and marks it paid with the reference.
-- Safe to run more than once.

-- 35% agreed with the academy; replaces the 20% placeholder but never an admin's later change
insert into public.app_settings (key, value) values ('tutor_commission_percent', '35')
on conflict (key) do update set value = '35', updated_at = now() where public.app_settings.value = '20'::jsonb;
insert into public.app_settings (key, value) values ('tutor_min_payout_kobo', '100000') on conflict (key) do nothing;   -- ₦1,000

alter table public.tutor_bookings add column if not exists commission_percent numeric(5,2);
alter table public.tutor_bookings add column if not exists tutor_earning_kobo int;

create or replace function public._commission_percent() returns numeric
language sql stable security definer set search_path = public as $$
  select coalesce((select (value #>> '{}')::numeric from public.app_settings where key = 'tutor_commission_percent'), 35)
$$;

-- Fix the tutor's share when a lesson is completed.
create or replace function public._set_tutor_earning() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'completed' and new.tutor_earning_kobo is null then
    new.commission_percent := public._commission_percent();
    new.tutor_earning_kobo := floor(new.total_kobo * (100 - new.commission_percent) / 100)::int;
  end if;
  return new;
end $$;
drop trigger if exists tutor_bookings_earning on public.tutor_bookings;
create trigger tutor_bookings_earning before insert or update of status on public.tutor_bookings
  for each row execute function public._set_tutor_earning();
-- lessons completed before this existed
update public.tutor_bookings set commission_percent = public._commission_percent(),
  tutor_earning_kobo = floor(total_kobo * (100 - public._commission_percent()) / 100)::int
where status = 'completed' and tutor_earning_kobo is null;

create table if not exists public.tutor_payouts (
  id uuid primary key default gen_random_uuid(),
  tutor_id uuid not null references auth.users(id) on delete cascade,
  amount_kobo int not null check (amount_kobo > 0),
  status text not null default 'requested' check (status in ('requested','approved','paid','rejected')),
  bank_name text not null,
  account_number text not null,
  account_name text not null,
  transfer_reference text,
  admin_note text,
  decided_by uuid references auth.users(id),
  requested_at timestamptz not null default now(),
  decided_at timestamptz,
  paid_at timestamptz
);
create index if not exists tutor_payouts_tutor_idx on public.tutor_payouts(tutor_id, requested_at desc);
create index if not exists tutor_payouts_status_idx on public.tutor_payouts(status, requested_at);
alter table public.tutor_payouts enable row level security;
drop policy if exists tutor_payouts_read on public.tutor_payouts;
create policy tutor_payouts_read on public.tutor_payouts for select to authenticated using (tutor_id = auth.uid() or public.has_role('admin'));

create or replace function public._tutor_balance(_tutor uuid)
returns table (gross_kobo bigint, commission_kobo bigint, earned_kobo bigint, paid_kobo bigint, pending_kobo bigint, available_kobo bigint)
language sql stable security definer set search_path = public as $$
  with e as (select coalesce(sum(total_kobo), 0)::bigint g, coalesce(sum(tutor_earning_kobo), 0)::bigint t
             from public.tutor_bookings where tutor_id = _tutor and status = 'completed'),
       p as (select coalesce(sum(amount_kobo) filter (where status = 'paid'), 0)::bigint paid,
                    coalesce(sum(amount_kobo) filter (where status in ('requested','approved')), 0)::bigint pending
             from public.tutor_payouts where tutor_id = _tutor)
  select e.g, e.g - e.t, e.t, p.paid, p.pending, e.t - p.paid - p.pending from e, p
$$;
revoke execute on function public._tutor_balance(uuid) from public, anon, authenticated;

create or replace function public.tutor_earnings() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'commission_percent', public._commission_percent(),
    'min_payout_kobo', coalesce((select (value #>> '{}')::int from public.app_settings where key = 'tutor_min_payout_kobo'), 100000),
    'balance', (select to_jsonb(b) from public._tutor_balance(auth.uid()) b),
    'bank', (select jsonb_build_object('bank_name', bank_name, 'account_number', account_number, 'account_name', account_name, 'verified', verified)
             from public.tutor_bank_accounts where user_id = auth.uid()),
    'lessons', coalesce((select jsonb_agg(jsonb_build_object('id', b.id, 'subject', b.subject, 'student', coalesce(p.full_name, 'Student'),
                 'starts_at', b.starts_at, 'total_kobo', b.total_kobo, 'commission_percent', b.commission_percent, 'earning_kobo', b.tutor_earning_kobo,
                 'completed_at', b.completed_at) order by coalesce(b.completed_at, b.starts_at) desc)
               from public.tutor_bookings b left join public.profiles p on p.id = b.student_id
               where b.tutor_id = auth.uid() and b.status = 'completed'), '[]'),
    'payouts', coalesce((select jsonb_agg(to_jsonb(x) order by x.requested_at desc) from public.tutor_payouts x where x.tutor_id = auth.uid()), '[]'))
$$;

create or replace function public.request_payout(_amount_kobo int) returns uuid
language plpgsql security definer set search_path = public as $$
declare bal record; bank public.tutor_bank_accounts; _min int; _id uuid;
begin
  if not public.has_role('tutor') then raise exception 'Only approved tutors can request payouts'; end if;
  perform pg_advisory_xact_lock(hashtext('payout:' || auth.uid()::text));
  select * into bank from public.tutor_bank_accounts where user_id = auth.uid();
  if bank.user_id is null then raise exception 'Add your bank account in Profile & Subjects first'; end if;
  if exists (select 1 from public.tutor_payouts where tutor_id = auth.uid() and status in ('requested','approved')) then
    raise exception 'You already have a payout being processed. You can request another once it is paid.';
  end if;
  select * into bal from public._tutor_balance(auth.uid());
  _min := coalesce((select (value #>> '{}')::int from public.app_settings where key = 'tutor_min_payout_kobo'), 100000);
  if _amount_kobo < _min then raise exception 'The minimum payout is ₦%', to_char(_min / 100, 'FM999,999,999'); end if;
  if _amount_kobo > bal.available_kobo then raise exception 'You can request up to ₦%', to_char(bal.available_kobo / 100.0, 'FM999,999,990.00'); end if;
  insert into public.tutor_payouts (tutor_id, amount_kobo, bank_name, account_number, account_name)
  values (auth.uid(), _amount_kobo, bank.bank_name, bank.account_number, bank.account_name) returning id into _id;
  insert into public.notifications (user_id, kind, title, body, link)
  select r.user_id, 'payout', 'Payout request',
         (select full_name from public.tutor_profiles where user_id = auth.uid()) || ' requested ₦' || to_char(_amount_kobo / 100, 'FM999,999,999') || '.', '/admin/payouts'
  from public.user_roles r where r.role = 'admin';
  return _id;
end $$;

-- ───────────── Admin ─────────────
create or replace function public.admin_list_payouts(_status text default null)
returns table (id uuid, tutor_id uuid, tutor_name text, tutor_email text, amount_kobo int, status text, bank_name text, account_number text,
               account_name text, bank_verified boolean, transfer_reference text, admin_note text, requested_at timestamptz, decided_at timestamptz,
               paid_at timestamptz, available_kobo bigint)
language plpgsql stable security definer set search_path = public as $$
begin
  perform public._require_admin();
  return query select x.id, x.tutor_id, coalesce(t.full_name, ''), u.email::text, x.amount_kobo, x.status, x.bank_name, x.account_number,
      x.account_name, coalesce(ba.verified, false), x.transfer_reference, x.admin_note, x.requested_at, x.decided_at, x.paid_at,
      (select b.available_kobo from public._tutor_balance(x.tutor_id) b)
    from public.tutor_payouts x join auth.users u on u.id = x.tutor_id
    left join public.tutor_profiles t on t.user_id = x.tutor_id left join public.tutor_bank_accounts ba on ba.user_id = x.tutor_id
    where _status is null or x.status = _status
    order by case x.status when 'requested' then 0 when 'approved' then 1 else 2 end, x.requested_at desc
    limit 300;
end $$;

create or replace function public.admin_update_payout(_id uuid, _action text, _reference text default null, _note text default null) returns void
language plpgsql security definer set search_path = public as $$
declare x public.tutor_payouts;
begin
  perform public._require_admin();
  select * into x from public.tutor_payouts where id = _id for update;
  if x.id is null then raise exception 'Payout not found'; end if;
  if _action = 'approve' then
    if x.status <> 'requested' then raise exception 'Only new requests can be approved'; end if;
    update public.tutor_payouts set status = 'approved', decided_by = auth.uid(), decided_at = now(), admin_note = nullif(trim(_note),'') where id = _id;
  elsif _action = 'paid' then
    if x.status not in ('requested','approved') then raise exception 'This payout is already closed'; end if;
    if coalesce(trim(_reference),'') = '' then raise exception 'Enter the bank transfer reference'; end if;
    update public.tutor_payouts set status = 'paid', transfer_reference = trim(_reference), paid_at = now(),
      decided_by = coalesce(decided_by, auth.uid()), decided_at = coalesce(decided_at, now()), admin_note = coalesce(nullif(trim(_note),''), admin_note) where id = _id;
    insert into public.notifications (user_id, kind, title, body, link)
    values (x.tutor_id, 'payout', 'Payout sent', '₦' || to_char(x.amount_kobo / 100, 'FM999,999,999') || ' has been sent to ' || x.bank_name || ' ' || x.account_number || '. Reference: ' || trim(_reference) || '.', '/tutor/earnings');
  elsif _action = 'reject' then
    if x.status not in ('requested','approved') then raise exception 'This payout is already closed'; end if;
    if coalesce(trim(_note),'') = '' then raise exception 'Give the tutor a reason'; end if;
    update public.tutor_payouts set status = 'rejected', admin_note = trim(_note), decided_by = auth.uid(), decided_at = now() where id = _id;
    insert into public.notifications (user_id, kind, title, body, link)
    values (x.tutor_id, 'payout', 'Payout request declined', trim(_note), '/tutor/earnings');
  else raise exception 'Unknown action'; end if;
  perform public._audit('payout_' || _action, 'payout', _id::text, jsonb_build_object('amount_kobo', x.amount_kobo, 'reference', _reference, 'note', _note));
end $$;

create or replace function public.admin_set_commission(_percent numeric) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public._require_admin();
  if _percent is null or _percent < 0 or _percent > 90 then raise exception 'Commission must be between 0 and 90%%'; end if;
  insert into public.app_settings (key, value) values ('tutor_commission_percent', to_jsonb(_percent))
  on conflict (key) do update set value = excluded.value, updated_at = now();
  perform public._audit('commission_changed', 'settings', 'tutor_commission_percent', jsonb_build_object('percent', _percent));
end $$;

grant execute on function public.tutor_earnings(), public.request_payout(int), public.admin_list_payouts(text),
  public.admin_update_payout(uuid, text, text, text), public.admin_set_commission(numeric) to authenticated;


-- ═════════════ Booking and payment emails ═════════════
-- LifeChanger Tutors — automatic emails for bookings and payments.
-- Events queue an email in email_outbox (from triggers, so every path is covered: online payments, admin-recorded
-- payments, bookings). The email Edge Function ("tutor-application-received", action "outbox") sends the queue.
-- It is woken immediately through pg_net when available; the portal also nudges it after bookings and payments.
--   • tutor:   "You've been booked"        when a student books them (awaiting payment)
--   • tutor:   "Your student has paid"     when the lesson is paid
--   • academy: "Payment received"          for every successful payment
--   • student: "Payment receipt"           for every successful payment
-- Safe to run more than once.

create table if not exists public.email_outbox (
  id uuid primary key default gen_random_uuid(),
  to_email text not null,                 -- '@academy' = the ACADEMY_EMAIL secret
  to_name text,
  template text not null,
  data jsonb not null default '{}',
  status text not null default 'queued' check (status in ('queued','sending','sent','failed')),
  attempts int not null default 0,
  last_error text,
  dedupe_key text unique,                 -- one email per event
  created_at timestamptz not null default now(),
  sent_at timestamptz
);
create index if not exists email_outbox_queue_idx on public.email_outbox(status, created_at);
alter table public.email_outbox enable row level security;
drop policy if exists email_outbox_admin_read on public.email_outbox;
create policy email_outbox_admin_read on public.email_outbox for select to authenticated using (public.has_role('admin'));

insert into public.app_settings (key, value)
values ('email_function_url', to_jsonb('https://auasunpvtmavkmdzrftm.supabase.co/functions/v1/tutor-application-received'::text))
on conflict (key) do nothing;

do $$ begin
  create extension if not exists pg_net;
exception when others then raise notice 'pg_net not available: emails will be sent when the portal nudges the queue';
end $$;

-- Wake the sender right after new emails are queued (pg_net sends after the transaction commits).
create or replace function public._wake_email_sender() returns trigger
language plpgsql security definer set search_path = public as $$
declare _url text := (select value #>> '{}' from public.app_settings where key = 'email_function_url');
begin
  if _url is not null and exists (select 1 from pg_extension where extname = 'pg_net') then
    begin
      execute 'select net.http_post(url := $1, body := $2, headers := $3)'
        using _url, '{"action":"outbox"}'::jsonb, '{"Content-Type":"application/json"}'::jsonb;
    exception when others then null;   -- never block the booking or payment because of email
    end;
  end if;
  return null;
end $$;
drop trigger if exists email_outbox_wake on public.email_outbox;
create trigger email_outbox_wake after insert on public.email_outbox for each statement execute function public._wake_email_sender();

create or replace function public._queue_email(_to text, _name text, _template text, _data jsonb, _dedupe text) returns void
language sql security definer set search_path = public as $$
  insert into public.email_outbox (to_email, to_name, template, data, dedupe_key)
  select _to, _name, _template, _data, _dedupe where _to is not null
  on conflict (dedupe_key) do nothing
$$;

create or replace function public._lagos_time(_t timestamptz) returns text language sql immutable as $$
  select to_char(_t at time zone 'Africa/Lagos', 'FMDay, DD Mon YYYY "at" FMHH12:MI AM')
$$;

-- Bookings: tutor hears about a new booking, and again when it is paid.
create or replace function public._email_on_booking() returns trigger
language plpgsql security definer set search_path = public as $$
declare _tutor_email text; _student text; _d jsonb;
begin
  select email into _tutor_email from auth.users where id = new.tutor_id;
  select coalesce(nullif(full_name, ''), 'A student') into _student from public.profiles where id = new.student_id;
  _d := jsonb_build_object('tutor', new.tutor_name, 'student', coalesce(_student, 'A student'), 'subject', new.subject, 'level', new.level,
          'mode', new.mode, 'when', public._lagos_time(new.starts_at), 'hours', round(extract(epoch from new.ends_at - new.starts_at) / 3600, 1),
          'amount_kobo', new.total_kobo, 'code', upper(left(new.id::text, 8)), 'notes', new.notes);
  if tg_op = 'INSERT' and new.status = 'pending_payment' then
    perform public._queue_email(_tutor_email, new.tutor_name, 'tutor_booked', _d, 'booked:' || new.id);
  elsif tg_op = 'UPDATE' and old.paid_at is null and new.paid_at is not null and new.status = 'pending_tutor_confirmation' then
    perform public._queue_email(_tutor_email, new.tutor_name, 'tutor_paid', _d, 'paid:' || new.id);
  end if;
  return null;
end $$;
drop trigger if exists tutor_bookings_email on public.tutor_bookings;
create trigger tutor_bookings_email after insert or update of paid_at, status on public.tutor_bookings
  for each row execute function public._email_on_booking();

-- Payments: academy is told about every successful payment, and the student gets a receipt.
create or replace function public._email_on_payment() returns trigger
language plpgsql security definer set search_path = public as $$
declare _email text; _name text; _what text; _d jsonb;
begin
  if new.status <> 'success' or (tg_op = 'UPDATE' and old.status = 'success') then return null; end if;
  select u.email, coalesce(nullif(p.full_name, ''), u.email) into _email, _name
    from auth.users u left join public.profiles p on p.id = u.id where u.id = new.user_id;
  _what := coalesce(new.description,
             (select b.subject || ' lesson with ' || b.tutor_name from public.tutor_bookings b where b.id = new.booking_id),
             (select s.name || ' plan' from public.purchases pu join public.subscription_plans s on s.id = pu.plan_id where pu.id = new.purchase_id),
             (select c.title from public.purchases pu join public.courses c on c.id = pu.course_id where pu.id = new.purchase_id),
             new.purpose);
  _d := jsonb_build_object('student', _name, 'student_email', _email, 'what', _what, 'purpose', new.purpose, 'amount_kobo', new.amount_kobo,
          'reference', new.reference, 'channel', new.channel, 'when', public._lagos_time(coalesce(new.paid_at, now())));
  perform public._queue_email('@academy', 'LifeChanger Tutors', 'academy_payment', _d, 'pay-academy:' || new.id);
  perform public._queue_email(_email, _name, 'student_receipt', _d, 'pay-receipt:' || new.id);
  return null;
end $$;
drop trigger if exists payment_transactions_email on public.payment_transactions;
create trigger payment_transactions_email after insert or update of status on public.payment_transactions
  for each row execute function public._email_on_payment();

-- The sender claims a batch, then reports back.
create or replace function public._claim_emails(_limit int default 20) returns setof public.email_outbox
language sql security definer set search_path = public as $$
  update public.email_outbox o set status = 'sending', attempts = attempts + 1
  where o.id in (select id from public.email_outbox
                 where (status = 'queued' or (status = 'sending' and created_at < now() - interval '10 minutes')) and attempts < 5
                 order by created_at limit _limit for update skip locked)
  returning o.*
$$;
create or replace function public._email_result(_id uuid, _ok boolean, _error text default null) returns void
language sql security definer set search_path = public as $$
  update public.email_outbox set status = case when _ok then 'sent' when attempts >= 5 then 'failed' else 'queued' end,
    sent_at = case when _ok then now() end, last_error = _error where id = _id
$$;

revoke execute on function public._queue_email(text, text, text, jsonb, text), public._claim_emails(int), public._email_result(uuid, boolean, text)
  from public, anon, authenticated;
grant execute on function public._claim_emails(int), public._email_result(uuid, boolean, text) to service_role;


-- ═════════════ Remove a tutor ═════════════
-- LifeChanger Tutors — admins remove a tutor who no longer teaches.
-- Removing takes the tutor off Find a Tutor for good and closes their tutor dashboard: their profile,
-- weekly hours, documents and bank details are deleted and the tutor role is taken away. Lesson, payment,
-- payout and review history is kept for the academy's records. Their login stays (it may also be a
-- student or parent account), but it no longer opens the tutor area.
-- Lessons still to be taught, and payouts still being processed, must be dealt with first.
-- Safe to run more than once.

drop policy if exists tutor_docs_admin_delete on storage.objects;
create policy tutor_docs_admin_delete on storage.objects for delete to authenticated
  using (bucket_id = 'tutor-documents' and public.has_role('admin'));

-- What stands in the way of removing a tutor (shown before the admin confirms).
create or replace function public.admin_tutor_removal_check(_tutor uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform public._require_admin();
  return jsonb_build_object(
    'name', (select full_name from public.tutor_profiles where user_id = _tutor),
    'upcoming_lessons', (select count(*) from public.tutor_bookings where tutor_id = _tutor
                          and status in ('pending_tutor_confirmation','confirmed','in_progress') and ends_at > now()),
    'unpaid_requests', (select count(*) from public.tutor_bookings where tutor_id = _tutor and status = 'pending_payment'),
    'open_payouts', (select count(*) from public.tutor_payouts where tutor_id = _tutor and status in ('requested','approved')),
    'available_kobo', coalesce((select available_kobo from public._tutor_balance(_tutor)), 0),
    'completed_lessons', (select count(*) from public.tutor_bookings where tutor_id = _tutor and status = 'completed'));
end $$;

-- Returns the document files to delete from storage.
create or replace function public.admin_remove_tutor(_tutor uuid, _reason text, _earnings_settled boolean default false) returns text[]
language plpgsql security definer set search_path = public as $$
declare c jsonb; _paths text[]; _name text;
begin
  perform public._require_admin();
  c := public.admin_tutor_removal_check(_tutor);
  _name := c->>'name';
  if _name is null then raise exception 'Tutor not found'; end if;
  if coalesce(trim(_reason), '') = '' then raise exception 'Give a reason for the records'; end if;
  if (c->>'upcoming_lessons')::int > 0 then
    raise exception '% still has % paid lesson(s) to teach. Cancel or complete them in Tutor Bookings first.', _name, c->>'upcoming_lessons';
  end if;
  if (c->>'open_payouts')::int > 0 then
    raise exception '% has a payout request being processed. Mark it paid or decline it in Tutor Payouts first.', _name;
  end if;
  if (c->>'available_kobo')::int > 0 and not _earnings_settled then
    raise exception '% still has ₦% of earnings not paid out. Settle it, then confirm.', _name, to_char((c->>'available_kobo')::int / 100.0, 'FM999,999,990.00');
  end if;

  -- unpaid requests can't go ahead any more
  update public.tutor_bookings set status = 'cancelled', cancel_reason = 'This tutor is no longer available', updated_at = now()
   where tutor_id = _tutor and status = 'pending_payment';

  select coalesce(array_agg(storage_path), '{}') into _paths from public.tutor_documents where user_id = _tutor;
  delete from public.tutor_documents where user_id = _tutor;
  delete from public.tutor_availability where tutor_id = _tutor;
  delete from public.tutor_bank_accounts where user_id = _tutor;
  delete from public.tutor_profiles where user_id = _tutor;
  delete from public.user_roles where user_id = _tutor and role = 'tutor';
  update public.tutor_reviews set is_hidden = true where tutor_id = _tutor;

  perform public._audit('tutor_removed', 'tutor', _tutor::text,
    jsonb_build_object('name', _name, 'reason', trim(_reason), 'earnings_settled', _earnings_settled, 'available_kobo', c->'available_kobo',
                       'completed_lessons', c->'completed_lessons'));
  return _paths;
end $$;

grant execute on function public.admin_tutor_removal_check(uuid), public.admin_remove_tutor(uuid, text, boolean) to authenticated;


-- ═════════════ Website contact form ═════════════
-- LifeChanger Tutors — website contact form by email (no WhatsApp).
-- The website sends the form to the email Edge Function, which calls _submit_contact. The message is saved,
-- the academy is emailed, and the visitor gets "we've received your message". Limits stop the form being
-- used to flood anyone's inbox. Safe to run more than once.

create table if not exists public.contact_messages (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  email text not null,
  phone text,
  topic text,
  message text not null,
  status text not null default 'new' check (status in ('new','replied','closed')),
  created_at timestamptz not null default now()
);
create index if not exists contact_messages_email_idx on public.contact_messages(lower(email), created_at desc);
alter table public.contact_messages enable row level security;
drop policy if exists contact_messages_admin on public.contact_messages;
create policy contact_messages_admin on public.contact_messages for all to authenticated using (public.has_role('admin')) with check (public.has_role('admin'));

create or replace function public._submit_contact(_name text, _email text, _phone text, _topic text, _message text) returns uuid
language plpgsql security definer set search_path = public as $$
declare _id uuid; _e text := lower(trim(_email)); _d jsonb;
begin
  if coalesce(trim(_name), '') = '' or length(_name) > 120 then raise exception 'Enter your name'; end if;
  if _e !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or length(_e) > 200 then raise exception 'Enter a valid email address so we can reply'; end if;
  if coalesce(trim(_message), '') = '' then raise exception 'Write your message'; end if;
  if length(_message) > 4000 then raise exception 'Please keep your message under 4,000 characters'; end if;
  if (select count(*) from public.contact_messages where lower(email) = _e and created_at > now() - interval '1 hour') >= 3 then
    raise exception 'We’ve received your messages and will reply soon.';
  end if;
  if (select count(*) from public.contact_messages where created_at > now() - interval '10 minutes') >= 30 then
    raise exception 'We’re receiving a lot of messages right now. Please try again in a few minutes.';
  end if;
  insert into public.contact_messages (name, email, phone, topic, message)
  values (trim(_name), _e, nullif(trim(_phone), ''), nullif(trim(_topic), ''), trim(_message)) returning id into _id;
  _d := jsonb_build_object('name', trim(_name), 'email', _e, 'phone', nullif(trim(_phone), ''), 'topic', nullif(trim(_topic), ''),
          'message', trim(_message), 'when', public._lagos_time(now()));
  perform public._queue_email('@academy', 'LifeChanger Tutors', 'contact_academy', _d, 'contact:' || _id);
  -- one acknowledgement per address per day
  perform public._queue_email(_e, trim(_name), 'contact_reply', _d, 'contact-reply:' || _e || ':' || to_char(now() at time zone 'Africa/Lagos', 'YYYY-MM-DD'));
  return _id;
end $$;
revoke execute on function public._submit_contact(text, text, text, text, text) from public, anon, authenticated;
grant execute on function public._submit_contact(text, text, text, text, text) to service_role;


-- ═════════════ Storage upload fix ═════════════
-- LifeChanger Tutors — fix "new row violates row-level security policy" when uploading a course cover image.
-- Storage needs read permission on a file to save it, and admins had none on the course-media bucket.
-- Also lets instructors upload covers and files for their own courses. Safe to run more than once.

drop policy if exists course_media_staff_read on storage.objects;
create policy course_media_staff_read on storage.objects for select to authenticated
  using (bucket_id = 'course-media' and (public.has_role('admin') or public.has_role('instructor')));

drop policy if exists course_media_instructor_write on storage.objects;
create policy course_media_instructor_write on storage.objects for insert to authenticated
  with check (bucket_id = 'course-media' and public.has_role('instructor'));

-- ═════════════ Reviews after lessons ═════════════
-- LifeChanger Tutors — students can always review a lesson once it has taken place.
-- Before, a review was only possible after the tutor clicked "Mark completed". Now:
--   • a student can rate a lesson as soon as its time has passed (rating a confirmed lesson completes it);
--   • lessons are completed automatically 12 hours after they end if nobody marked them (pg_cron, hourly);
--   • when a lesson is completed, the student is emailed a "How was your lesson? Rate it" link.
-- Safe to run more than once.

create or replace function public.review_booking(_booking uuid, _rating int, _comment text default null) returns void
language plpgsql security definer set search_path = public as $$
declare b public.tutor_bookings;
begin
  select * into b from public.tutor_bookings where id = _booking and student_id = auth.uid() for update;
  if b.id is null then raise exception 'Booking not found'; end if;
  if _rating not between 1 and 5 then raise exception 'Choose 1 to 5 stars'; end if;
  if b.status not in ('completed','confirmed','in_progress') or (b.status <> 'completed' and b.ends_at > now()) then
    raise exception 'You can rate a lesson once it has taken place';
  end if;
  -- save the review first, so completing the lesson below doesn't ask for a review that was just given
  insert into public.tutor_reviews (booking_id, tutor_id, student_id, rating, comment)
  values (b.id, b.tutor_id, b.student_id, _rating, nullif(trim(_comment), ''))
  on conflict (booking_id) do update set rating = excluded.rating, comment = excluded.comment, created_at = now();
  if b.status <> 'completed' then
    -- the lesson has taken place: the student's rating completes it
    update public.tutor_bookings set status = 'completed', completed_at = now(), updated_at = now() where id = b.id;
  end if;
end $$;

-- Lessons nobody marked: complete them 12 hours after they end.
create or replace function public._auto_complete_lessons() returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  with done as (
    update public.tutor_bookings set status = 'completed', completed_at = now(), updated_at = now()
    where status in ('confirmed','in_progress') and ends_at < now() - interval '12 hours'
    returning id
  ) select count(*) into n from done;
  return n;
end $$;
revoke execute on function public._auto_complete_lessons() from public, anon, authenticated;

do $$ begin
  create extension if not exists pg_cron;
  perform cron.unschedule(jobid) from cron.job where jobname = 'lct-auto-complete-lessons';
  perform cron.schedule('lct-auto-complete-lessons', '17 * * * *', 'select public._auto_complete_lessons()');
exception when others then
  raise notice 'pg_cron not available: lessons are completed by the tutor, the admin, or the student''s rating';
end $$;

-- Ask the student for a review when a lesson is completed.
create or replace function public._email_review_request() returns trigger
language plpgsql security definer set search_path = public as $$
declare _email text; _name text;
begin
  if new.status = 'completed' and old.status is distinct from 'completed'
     and not exists (select 1 from public.tutor_reviews r where r.booking_id = new.id) then
    select u.email, coalesce(nullif(p.full_name, ''), 'there') into _email, _name
      from auth.users u left join public.profiles p on p.id = u.id where u.id = new.student_id;
    perform public._queue_email(_email, _name, 'student_review_request',
      jsonb_build_object('student', _name, 'tutor', new.tutor_name, 'subject', new.subject, 'when', public._lagos_time(new.starts_at)),
      'review:' || new.id);
  end if;
  return null;
end $$;
drop trigger if exists tutor_bookings_review_email on public.tutor_bookings;
create trigger tutor_bookings_review_email after update of status on public.tutor_bookings
  for each row execute function public._email_review_request();


-- ═════════════ Booking safeguards ═════════════
-- LifeChanger Tutors — booking safeguards.
-- 1. A tutor must accept a paid lesson within 12 hours (or 2 hours before it starts, if sooner). Halfway, they get
--    a reminder email. If they still don't respond, the booking is cancelled, the student is told, and the tutor's
--    missed requests are counted. Runs every 10 minutes (pg_cron) and whenever bookings pages are opened.
-- 2. When a paid lesson is cancelled (declined, expired, cancelled by the student >24 h ahead or by the academy),
--    the student chooses: lesson credit (instant, used automatically at the next checkout) or a refund
--    (the academy is emailed and sends the money).
-- Safe to run more than once.

alter table public.tutor_bookings add column if not exists accept_by timestamptz;
alter table public.tutor_bookings add column if not exists reminder_sent_at timestamptz;
alter table public.tutor_bookings add column if not exists refund_choice text;
do $$ begin
  alter table public.tutor_bookings add constraint tutor_bookings_refund_choice_check check (refund_choice in ('credit','refund'));
exception when duplicate_object then null; end $$;
alter table public.tutor_profiles add column if not exists missed_requests int not null default 0;
alter table public.payment_transactions add column if not exists credit_used_kobo int not null default 0;

-- ───────────── Lesson credit ─────────────
create table if not exists public.student_credits (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  amount_kobo int not null,                 -- + added, − used
  reason text not null,
  booking_id uuid references public.tutor_bookings(id) on delete set null,
  payment_id uuid references public.payment_transactions(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists student_credits_user_idx on public.student_credits(user_id, created_at desc);
alter table public.student_credits enable row level security;
drop policy if exists student_credits_read on public.student_credits;
create policy student_credits_read on public.student_credits for select to authenticated using (user_id = auth.uid() or public.has_role('admin'));

create or replace function public._credit_balance(_user uuid) returns int
language sql stable security definer set search_path = public as $$
  select coalesce(sum(amount_kobo), 0)::int from public.student_credits where user_id = _user
$$;
-- credit not already set aside for a checkout that is still open (last hour)
create or replace function public._available_credit(_user uuid) returns int
language sql stable security definer set search_path = public as $$
  select greatest(0, public._credit_balance(_user) - coalesce((select sum(credit_used_kobo) from public.payment_transactions
     where user_id = _user and status = 'pending' and created_at > now() - interval '1 hour'), 0))::int
$$;
revoke execute on function public._credit_balance(uuid), public._available_credit(uuid) from public, anon, authenticated;
create or replace function public.my_credit() returns int
language sql stable security definer set search_path = public as $$ select public._available_credit(auth.uid()) $$;
grant execute on function public.my_credit() to authenticated;

-- ───────────── Accept deadline ─────────────
create or replace function public._set_accept_by() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'pending_tutor_confirmation' and new.paid_at is not null and (new.accept_by is null or old.status is distinct from 'pending_tutor_confirmation') then
    new.accept_by := greatest(least(now() + interval '12 hours', new.starts_at - interval '2 hours'), least(now() + interval '1 hour', new.starts_at));
    new.reminder_sent_at := null;
  end if;
  return new;
end $$;
drop trigger if exists tutor_bookings_accept_by on public.tutor_bookings;
create trigger tutor_bookings_accept_by before insert or update of status, paid_at on public.tutor_bookings
  for each row execute function public._set_accept_by();
update public.tutor_bookings set accept_by = greatest(least(coalesce(paid_at, now()) + interval '12 hours', starts_at - interval '2 hours'), least(now() + interval '1 hour', starts_at))
 where status = 'pending_tutor_confirmation' and accept_by is null;

-- Reminders and expiry. Idempotent; safe for anyone to trigger.
create or replace function public.run_booking_deadlines() returns int
language plpgsql security definer set search_path = public as $$
declare b record; n int := 0; _email text;
begin
  -- halfway reminder
  for b in select * from public.tutor_bookings where status = 'pending_tutor_confirmation' and reminder_sent_at is null and accept_by > now()
             and now() >= paid_at + (accept_by - paid_at) / 2 for update skip locked loop
    select email into _email from auth.users where id = b.tutor_id;
    perform public._queue_email(_email, b.tutor_name, 'tutor_accept_reminder',
      jsonb_build_object('tutor', b.tutor_name, 'subject', b.subject, 'when', public._lagos_time(b.starts_at), 'deadline', public._lagos_time(b.accept_by),
                         'amount_kobo', b.total_kobo, 'code', upper(left(b.id::text, 8))), 'remind:' || b.id);
    update public.tutor_bookings set reminder_sent_at = now() where id = b.id;
    insert into public.notifications (user_id, kind, title, body, link)
    values (b.tutor_id, 'booking', 'Reminder: accept your lesson request', b.subject || ' on ' || public._lagos_time(b.starts_at) || ' — accept by ' || public._lagos_time(b.accept_by) || '.', '/tutor/requests');
  end loop;
  -- expiry
  for b in select * from public.tutor_bookings where status = 'pending_tutor_confirmation' and accept_by <= now() for update skip locked loop
    update public.tutor_bookings set status = 'cancelled', refund_due = true, cancel_reason = 'The tutor didn’t respond in time', updated_at = now() where id = b.id;
    update public.tutor_profiles set missed_requests = missed_requests + 1 where user_id = b.tutor_id;
    select email into _email from auth.users where id = b.tutor_id;
    perform public._queue_email(_email, b.tutor_name, 'tutor_request_expired',
      jsonb_build_object('tutor', b.tutor_name, 'subject', b.subject, 'when', public._lagos_time(b.starts_at)), 'expired:' || b.id);
    insert into public.notifications (user_id, kind, title, body, link) values
      (b.student_id, 'booking', 'Your tutor didn’t confirm in time', b.subject || ' with ' || b.tutor_name || ' was cancelled. Choose lesson credit or a refund.', '/student/bookings'),
      (b.tutor_id, 'booking', 'Lesson request expired', b.subject || ' on ' || public._lagos_time(b.starts_at) || ' was cancelled because it wasn’t accepted in time.', '/tutor/requests');
    n := n + 1;
  end loop;
  return n;
end $$;
grant execute on function public.run_booking_deadlines() to authenticated;

do $$ begin
  create extension if not exists pg_cron;
  perform cron.unschedule(jobid) from cron.job where jobname = 'lct-booking-deadlines';
  perform cron.schedule('lct-booking-deadlines', '*/10 * * * *', 'select public.run_booking_deadlines()');
exception when others then
  raise notice 'pg_cron not available: deadlines run whenever booking pages are opened';
end $$;

-- ───────────── Credit or refund ─────────────
create or replace function public.choose_refund_option(_booking uuid, _choice text) returns void
language plpgsql security definer set search_path = public as $$
declare b public.tutor_bookings; _name text; _email text;
begin
  select * into b from public.tutor_bookings where id = _booking and student_id = auth.uid() for update;
  if b.id is null then raise exception 'Booking not found'; end if;
  if not b.refund_due or b.paid_at is null then raise exception 'Nothing is owed on this booking'; end if;
  if b.refund_choice is not null then raise exception 'You have already chosen'; end if;
  if _choice = 'credit' then
    insert into public.student_credits (user_id, amount_kobo, reason, booking_id)
    values (b.student_id, b.total_kobo, 'Credit from cancelled lesson: ' || b.subject || ' with ' || b.tutor_name, b.id);
    update public.tutor_bookings set refund_choice = 'credit', refund_due = false, updated_at = now() where id = b.id;
    insert into public.notifications (user_id, kind, title, body, link)
    values (b.student_id, 'payment', 'Lesson credit added', '₦' || to_char(b.total_kobo / 100, 'FM999,999,999') || ' is ready to use on your next booking or plan.', '/student/find-tutor');
  elsif _choice = 'refund' then
    update public.tutor_bookings set refund_choice = 'refund', updated_at = now() where id = b.id;
    select u.email, coalesce(nullif(p.full_name, ''), u.email) into _email, _name from auth.users u left join public.profiles p on p.id = u.id where u.id = b.student_id;
    perform public._queue_email('@academy', 'LifeChanger Tutors', 'academy_refund_request',
      jsonb_build_object('student', _name, 'student_email', _email, 'subject', b.subject, 'tutor', b.tutor_name, 'amount_kobo', b.total_kobo,
                         'code', upper(left(b.id::text, 8)), 'reason', b.cancel_reason), 'refund-request:' || b.id);
    insert into public.notifications (user_id, kind, title, body, link)
    select r.user_id, 'payment', 'Refund requested', _name || ' asked for a refund of ₦' || to_char(b.total_kobo / 100, 'FM999,999,999') || ' (booking ' || upper(left(b.id::text, 8)) || ').', '/admin/bookings'
    from public.user_roles r where r.role = 'admin';
  else raise exception 'Choose credit or refund';
  end if;
end $$;
grant execute on function public.choose_refund_option(uuid, text) to authenticated;

-- Tell the student when a paid lesson is cancelled, with the credit-or-refund choice.
create or replace function public._email_lesson_cancelled() returns trigger
language plpgsql security definer set search_path = public as $$
declare _email text; _name text;
begin
  if new.status = 'cancelled' and new.refund_due and new.paid_at is not null and (old.status is distinct from 'cancelled' or not old.refund_due) then
    select u.email, coalesce(nullif(p.full_name, ''), 'there') into _email, _name from auth.users u left join public.profiles p on p.id = u.id where u.id = new.student_id;
    perform public._queue_email(_email, _name, 'student_lesson_cancelled',
      jsonb_build_object('student', _name, 'tutor', new.tutor_name, 'subject', new.subject, 'when', public._lagos_time(new.starts_at),
                         'amount_kobo', new.total_kobo, 'reason', new.cancel_reason), 'cancelled:' || new.id);
  end if;
  return null;
end $$;
drop trigger if exists tutor_bookings_cancel_email on public.tutor_bookings;
create trigger tutor_bookings_cancel_email after update of status, refund_due on public.tutor_bookings
  for each row execute function public._email_lesson_cancelled();

-- Admin: "Refund sent" only when the student asked for money back (or hasn't chosen yet).
create or replace function public.admin_update_booking(_booking uuid, _action text, _note text default null) returns void
language plpgsql security definer set search_path = public as $$
declare b public.tutor_bookings;
begin
  perform public._require_admin();
  select * into b from public.tutor_bookings where id = _booking for update;
  if b.id is null then raise exception 'Booking not found'; end if;
  if _action = 'cancel' then
    if b.status in ('completed','refunded','cancelled') then raise exception 'This booking is already closed'; end if;
    update public.tutor_bookings set status = 'cancelled', refund_due = (b.paid_at is not null), cancel_reason = coalesce(nullif(trim(_note),''), 'Cancelled by the academy'), updated_at = now() where id = b.id;
    insert into public.notifications (user_id, kind, title, body, link)
    values (b.student_id, 'booking', 'Lesson cancelled', b.subject || ' with ' || b.tutor_name || ' was cancelled by the academy.', '/student/bookings');
    if b.status <> 'pending_payment' then
      insert into public.notifications (user_id, kind, title, body, link) values (b.tutor_id, 'booking', 'Lesson cancelled', b.subject || ' was cancelled by the academy.', '/tutor/sessions');
    end if;
  elsif _action = 'refunded' then
    if not b.refund_due then raise exception 'No refund is due on this booking'; end if;
    if b.refund_choice = 'credit' then raise exception 'The student took lesson credit instead'; end if;
    update public.tutor_bookings set status = 'refunded', refund_due = false, refund_choice = 'refund', updated_at = now() where id = b.id;
    update public.payment_transactions set status = 'reversed' where booking_id = b.id and status = 'success';
    insert into public.notifications (user_id, kind, title, body, link)
    values (b.student_id, 'payment', 'Refund sent', '₦' || to_char(b.total_kobo / 100, 'FM999,999,999') || ' for ' || b.subject || ' has been refunded.', '/student/payments');
  elsif _action = 'complete' then
    if b.status not in ('confirmed','in_progress') then raise exception 'Only confirmed lessons can be completed'; end if;
    update public.tutor_bookings set status = 'completed', completed_at = now(), updated_at = now() where id = b.id;
  else raise exception 'Unknown action'; end if;
  perform public._audit('booking_' || _action, 'booking', b.id::text, jsonb_build_object('note', _note));
end $$;

drop function if exists public.admin_list_bookings(public.booking_status, text);
create or replace function public.admin_list_bookings(_status public.booking_status default null, _search text default null)
returns table (id uuid, code text, student_id uuid, student_name text, student_email text, tutor_id uuid, tutor_name text, subject text, level text,
    mode public.lesson_mode, starts_at timestamptz, ends_at timestamptz, total_kobo int, status public.booking_status, refund_due boolean,
    refund_choice text, cancel_reason text, paid_at timestamptz, accept_by timestamptz, created_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  perform public._require_admin();
  return query select b.id, upper(left(b.id::text, 8)), b.student_id, coalesce(p.full_name, ''), u.email::text, b.tutor_id, b.tutor_name, b.subject, b.level,
      b.mode, b.starts_at, b.ends_at, b.total_kobo, b.status, b.refund_due, b.refund_choice, b.cancel_reason, b.paid_at, b.accept_by, b.created_at
    from public.tutor_bookings b join auth.users u on u.id = b.student_id left join public.profiles p on p.id = b.student_id
    where (_status is null or b.status = _status)
      and (coalesce(_search,'') = '' or b.tutor_name ilike '%'||_search||'%' or p.full_name ilike '%'||_search||'%'
           or u.email ilike '%'||_search||'%' or upper(left(b.id::text, 8)) = upper(trim(_search)))
    order by (b.refund_choice = 'refund' and b.refund_due) desc, b.created_at desc limit 300;
end $$;
grant execute on function public.admin_list_bookings(public.booking_status, text) to authenticated;

-- Tutor sees the deadline on each request.
drop function if exists public.tutor_bookings_detail();
create or replace function public.tutor_bookings_detail()
returns table (id uuid, student_name text, student_phone text, subject text, level text, mode public.lesson_mode, starts_at timestamptz, ends_at timestamptz,
    total_kobo int, status public.booking_status, meeting_link text, location_text text, notes text, tutor_note text, cancel_reason text, rating int, review text,
    accept_by timestamptz)
language sql stable security definer set search_path = public as $$
  select b.id, coalesce(p.full_name, 'Student'),
         case when b.status in ('confirmed','in_progress') then p.phone end,
         b.subject, b.level, b.mode, b.starts_at, b.ends_at, b.total_kobo, b.status, b.meeting_link,
         case when b.status in ('pending_tutor_confirmation','confirmed','in_progress','completed') then b.location_text end,
         b.notes, b.tutor_note, b.cancel_reason, r.rating, r.comment, b.accept_by
  from public.tutor_bookings b left join public.profiles p on p.id = b.student_id left join public.tutor_reviews r on r.booking_id = b.id
  where b.tutor_id = auth.uid() and b.status <> 'pending_payment'
  order by b.starts_at desc
$$;
grant execute on function public.tutor_bookings_detail() to authenticated;

-- ───────────── Checkout uses credit ─────────────
drop function if exists public._paystack_start(uuid, text, uuid);
create or replace function public._paystack_start(_user uuid, _kind text, _id uuid)
returns table (reference text, amount_kobo int, email text, description text, credit_kobo int)
language plpgsql security definer set search_path = public as $$
declare _credit int; _cash int; _email text; _amount int; _desc text; _purpose text; _plan uuid; _course uuid; _booking uuid; _ref text;
        p public.subscription_plans; c public.courses; b public.tutor_bookings;
begin
  select u.email into _email from auth.users u where u.id = _user;
  if _email is null then raise exception 'Account not found'; end if;

  if _kind = 'plan' then
    select * into p from public.subscription_plans where id = _id and is_active;
    if p.id is null then raise exception 'This plan is not available'; end if;
    _amount := p.price_kobo; _desc := p.name || ' plan'; _purpose := 'plan'; _plan := p.id;
  elsif _kind = 'course' then
    select * into c from public.courses where id = _id and is_published;
    if c.id is null then raise exception 'This course is not available'; end if;
    if coalesce(c.price_kobo, 0) <= 0 then raise exception 'This course is only available through a subscription plan'; end if;
    _amount := c.price_kobo; _desc := c.title; _purpose := 'course'; _course := c.id;
  elsif _kind = 'booking' then
    select * into b from public.tutor_bookings where id = _id and student_id = _user;
    if b.id is null then raise exception 'Booking not found'; end if;
    if b.status <> 'pending_payment' then raise exception 'This lesson is already paid or closed'; end if;
    if b.created_at < now() - interval '24 hours' then raise exception 'This booking request expired. Please book the time again.'; end if;
    if b.starts_at < now() + interval '1 hour' then raise exception 'This lesson starts too soon to pay online. Please book another time.'; end if;
    if exists (select 1 from public.tutor_bookings o where o.tutor_id = b.tutor_id and o.id <> b.id
               and o.status not in ('pending_payment','cancelled','refunded') and tstzrange(o.starts_at, o.ends_at) && tstzrange(b.starts_at, b.ends_at)) then
      raise exception 'Sorry, that time has just been taken. Please book another time.';
    end if;
    _amount := b.total_kobo; _desc := b.subject || ' lesson with ' || b.tutor_name; _purpose := 'tutoring'; _booking := b.id;
  else raise exception 'Unknown payment type';
  end if;
  if _amount <= 0 then raise exception 'Nothing to pay'; end if;

  -- use the student's lesson credit first; Paystack charges at least ₦100, so never leave less than that to pay
  _credit := least(public._available_credit(_user), _amount);
  _cash := _amount - _credit;
  if _cash > 0 and _cash < 10000 then _credit := greatest(0, _amount - 10000); _cash := _amount - _credit; end if;
  _ref := 'LCT-' || upper(substr(_purpose, 1, 2)) || '-' || to_char(now() at time zone 'Africa/Lagos', 'YYMMDD') || '-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10));
  insert into public.payment_transactions (user_id, booking_id, plan_id, course_id, reference, amount_kobo, credit_used_kobo, status, channel, purpose, description)
  values (_user, _booking, _plan, _course, _ref, _cash, _credit, 'pending', case when _cash = 0 then 'credit' else 'paystack' end, _purpose, _desc);
  return query select _ref, _cash, _email, _desc, _credit;
end $$;

create or replace function public._paystack_fulfil(_reference text, _amount_kobo int, _channel text default null, _paid_at timestamptz default now(), _gateway jsonb default null)
returns text language plpgsql security definer set search_path = public as $$
declare t public.payment_transactions; _purchase uuid; _d int; _lbl text; _start timestamptz; b public.tutor_bookings;
        p public.subscription_plans; c public.courses;
begin
  select * into t from public.payment_transactions where reference = _reference for update;
  if t.id is null then return 'unknown_reference'; end if;
  if t.status = 'success' then return 'already_fulfilled'; end if;
  if _amount_kobo < t.amount_kobo then
    update public.payment_transactions set gateway = _gateway, updated_at = now() where id = t.id;
    insert into public.audit_logs (action, target_type, target_id, details)
    values ('paystack_amount_mismatch', 'payment', t.id::text, jsonb_build_object('reference', _reference, 'expected', t.amount_kobo, 'paid', _amount_kobo));
    return 'amount_mismatch';
  end if;
  update public.payment_transactions set status = 'success', paid_at = coalesce(_paid_at, now()), channel = coalesce(_channel, channel),
    gateway = _gateway, updated_at = now() where id = t.id;
  if t.credit_used_kobo > 0 then
    insert into public.student_credits (user_id, amount_kobo, reason, payment_id)
    values (t.user_id, -least(t.credit_used_kobo, greatest(public._credit_balance(t.user_id), 0)), 'Used for ' || coalesce(t.description, t.purpose), t.id);
  end if;

  if t.purpose in ('plan','course') then
    if t.plan_id is not null then
      select * into p from public.subscription_plans where id = t.plan_id;
      _d := p.duration_days; _lbl := p.name || ' plan';
      -- renewing early: the new period starts when the current one ends
      select max(expires_at) into _start from public.access_entitlements
       where user_id = t.user_id and scope = 'all_courses' and status = 'active' and expires_at > now();
    else
      select * into c from public.courses where id = t.course_id;
      _d := c.access_days; _lbl := c.title;
      select max(expires_at) into _start from public.access_entitlements
       where user_id = t.user_id and scope = 'course' and course_id = t.course_id and status = 'active' and expires_at > now();
    end if;
    _start := greatest(coalesce(_start, now()), now());
    insert into public.purchases (user_id, kind, course_id, plan_id, amount_kobo, status, paystack_reference, paid_at)
    values (t.user_id, t.purpose::public.purchase_kind, t.course_id, t.plan_id, _amount_kobo + t.credit_used_kobo, 'paid', _reference, coalesce(_paid_at, now()))
    returning id into _purchase;
    update public.payment_transactions set purchase_id = _purchase where id = t.id;
    insert into public.access_entitlements (user_id, scope, course_id, plan_id, label, starts_at, expires_at, source_purchase_id)
    values (t.user_id, case when t.plan_id is not null then 'all_courses' else 'course' end::public.entitlement_scope, t.course_id, t.plan_id,
            _lbl || case when _d is null then ' — lifetime' else ' — ' || _d || ' days' end, _start,
            case when _d is null then null else _start + make_interval(days => _d) end, _purchase);
    insert into public.notifications (user_id, kind, title, body, link)
    values (t.user_id, 'payment', 'Payment successful',
            '₦' || to_char((_amount_kobo + t.credit_used_kobo) / 100, 'FM999,999,999') || ' for ' || _lbl || '. ' ||
            case when _d is null then 'You have lifetime access.' else 'Your access runs for ' || _d || ' days.' end, '/student/subscriptions');
    return 'fulfilled';
  end if;

  -- tutor lesson
  select * into b from public.tutor_bookings where id = t.booking_id for update;
  if b.id is null then return 'fulfilled'; end if;
  if b.status = 'pending_payment' or (b.status = 'cancelled' and b.paid_at is null) then
    if exists (select 1 from public.tutor_bookings o where o.tutor_id = b.tutor_id and o.id <> b.id
               and o.status not in ('pending_payment','cancelled','refunded') and tstzrange(o.starts_at, o.ends_at) && tstzrange(b.starts_at, b.ends_at)) then
      -- someone else paid for the same time first: keep the money on record as a refund
      update public.tutor_bookings set status = 'cancelled', paid_at = now(), refund_due = true,
        cancel_reason = 'The time was taken before your payment completed — refund due', updated_at = now() where id = b.id;
      insert into public.notifications (user_id, kind, title, body, link)
      values (b.student_id, 'payment', 'Payment received — time no longer free',
              'Your payment for ' || b.subject || ' arrived after that time was booked. The academy will refund you or help you rebook.', '/student/bookings');
      return 'fulfilled_refund_due';
    end if;
    update public.tutor_bookings set status = 'pending_tutor_confirmation', paid_at = now(), cancel_reason = null, updated_at = now() where id = b.id;
    insert into public.notifications (user_id, kind, title, body, link) values
      (b.student_id, 'payment', 'Payment successful', 'We’ve received your payment for ' || b.subject || '. ' || b.tutor_name || ' will confirm shortly.', '/student/bookings'),
      (b.tutor_id, 'booking', 'New lesson request', b.subject || ' on ' || to_char(b.starts_at at time zone 'Africa/Lagos', 'Dy DD Mon, HH12:MI AM') || ' — please accept or decline.', '/tutor/requests');
  else
    update public.tutor_bookings set refund_due = true, updated_at = now() where id = b.id and b.paid_at is null;
  end if;
  return 'fulfilled';
end $$;

-- payment emails show the full value when credit paid part of it
create or replace function public._email_on_payment() returns trigger
language plpgsql security definer set search_path = public as $$
declare _email text; _name text; _what text; _d jsonb;
begin
  if new.status <> 'success' or (tg_op = 'UPDATE' and old.status = 'success') then return null; end if;
  select u.email, coalesce(nullif(p.full_name, ''), u.email) into _email, _name
    from auth.users u left join public.profiles p on p.id = u.id where u.id = new.user_id;
  _what := coalesce(new.description,
             (select b.subject || ' lesson with ' || b.tutor_name from public.tutor_bookings b where b.id = new.booking_id),
             (select s.name || ' plan' from public.purchases pu join public.subscription_plans s on s.id = pu.plan_id where pu.id = new.purchase_id),
             (select c.title from public.purchases pu join public.courses c on c.id = pu.course_id where pu.id = new.purchase_id),
             new.purpose);
  _d := jsonb_build_object('student', _name, 'student_email', _email, 'what', _what, 'purpose', new.purpose, 'amount_kobo', new.amount_kobo + coalesce(new.credit_used_kobo, 0), 'credit_kobo', coalesce(new.credit_used_kobo, 0),
          'reference', new.reference, 'channel', new.channel, 'when', public._lagos_time(coalesce(new.paid_at, now())));
  perform public._queue_email('@academy', 'LifeChanger Tutors', 'academy_payment', _d, 'pay-academy:' || new.id);
  perform public._queue_email(_email, _name, 'student_receipt', _d, 'pay-receipt:' || new.id);
  return null;
end $$;

revoke execute on function public._paystack_start(uuid, text, uuid), public._paystack_fulfil(text, int, text, timestamptz, jsonb) from public, anon, authenticated;
grant execute on function public._paystack_start(uuid, text, uuid), public._paystack_fulfil(text, int, text, timestamptz, jsonb) to service_role;


-- ═════════════ Children registered by a parent ═════════════
-- Children registered by a parent.
-- There is no parent account or parent dashboard. A parent signs up each child separately, and each child gets
-- their own student portal and their own payments. The child logs in with a USERNAME (on the parent's phone,
-- for example). Their login address is <username>@learners.lifechangertutors.com, which is not a real mailbox,
-- so every email for that child goes to the parent's email instead.
-- Re-runnable.

alter table public.profiles
  add column if not exists username text,
  add column if not exists parent_name text,
  add column if not exists parent_email text,
  add column if not exists parent_phone text,
  add column if not exists parent_relationship text;
create unique index if not exists profiles_username_key on public.profiles (lower(username)) where username is not null;
create index if not exists profiles_parent_email_idx on public.profiles (lower(parent_email)) where parent_email is not null;

-- New accounts are always students (or tutors, who are set up separately). Parent fields come from the sign-up data.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare m jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
begin
  insert into public.profiles (id, full_name, email, phone, education_level, class_name,
                               username, parent_name, parent_email, parent_phone, parent_relationship)
  values (new.id, coalesce(m->>'full_name',''), new.email, nullif(m->>'phone',''), m->>'education_level', m->>'class_name',
          nullif(lower(m->>'username'),''), nullif(m->>'parent_name',''), nullif(lower(m->>'parent_email'),''),
          nullif(m->>'parent_phone',''), nullif(m->>'parent_relationship',''))
  on conflict (id) do nothing;
  if (m->>'role') is distinct from 'tutor' then
    insert into public.user_roles (user_id, role) values (new.id, 'student') on conflict do nothing;
  end if;
  return new;
end $$;

-- The real address to email for a login address: the parent's email for a child account, otherwise unchanged.
create or replace function public._contact_email(_email text) returns text
language plpgsql stable security definer set search_path = public as $$
declare r text;
begin
  if _email is null or _email not ilike '%@learners.lifechangertutors.com' then return _email; end if;
  select nullif(p.parent_email, '') into r from public.profiles p join auth.users u on u.id = p.id where lower(u.email) = lower(_email);
  return coalesce(r, _email);
end $$;
revoke all on function public._contact_email(text) from public, anon, authenticated;
grant execute on function public._contact_email(text) to service_role;

-- Every queued email (receipts, cancellations, review requests…) is redirected to the parent automatically.
create or replace function public._outbox_contact() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.to_email := public._contact_email(new.to_email);
  return new;
end $$;
drop trigger if exists email_outbox_contact on public.email_outbox;
create trigger email_outbox_contact before insert on public.email_outbox for each row execute function public._outbox_contact();

-- Admin list: children show their username and parent's email, and the search also finds parents' names, emails and phones.
create or replace function public.admin_list_users(_search text default '', _role public.app_role default null, _limit int default 50, _offset int default 0)
returns table (id uuid, full_name text, email text, phone text, education_level text, class_name text, roles public.app_role[],
               created_at timestamptz, active_access int, last_active timestamptz, total_count bigint)
language plpgsql stable security definer set search_path = public as $$
begin
  perform public._require_admin();
  return query
  with base as (
    select p.*, array(select r.role from public.user_roles r where r.user_id = p.id order by r.role) as rs
    from public.profiles p
    where (_search = '' or p.full_name ilike '%' || _search || '%' or p.email ilike '%' || _search || '%' or coalesce(p.phone,'') ilike '%' || _search || '%'
           or coalesce(p.username,'') ilike '%' || _search || '%' or coalesce(p.parent_name,'') ilike '%' || _search || '%'
           or coalesce(p.parent_email,'') ilike '%' || _search || '%' or coalesce(p.parent_phone,'') ilike '%' || _search || '%')
  )
  select b.id, b.full_name,
    case when b.username is not null then b.username || ' · parent ' || coalesce(b.parent_email, '') else b.email end,
    coalesce(b.phone, b.parent_phone), b.education_level, b.class_name, b.rs, b.created_at,
    (select count(*)::int from public.access_entitlements e where e.user_id = b.id and e.status = 'active' and e.starts_at <= now() and (e.expires_at is null or e.expires_at > now())),
    (select max(lp.updated_at) from public.lesson_progress lp where lp.user_id = b.id),
    count(*) over ()
  from base b
  where _role is null or _role = any(b.rs)
  order by b.created_at desc
  limit least(_limit, 200) offset _offset;
end $$;

-- ═════════════ Lesson reminders ═════════════
-- Lesson reminders: the student (or their parent, for a child's account) and the tutor get an email and a
-- notification 24 hours and 1 hour before every confirmed lesson. Runs every 5 minutes; re-runnable.

alter table public.tutor_bookings
  add column if not exists reminded_24h_at timestamptz,
  add column if not exists reminded_1h_at timestamptz;

create or replace function public.run_lesson_reminders() returns int
language plpgsql security definer set search_path = public as $$
declare b record; n int := 0; _win text; _d jsonb; _s_email text; _s_name text; _t_email text; _hours numeric;
begin
  for b in
    select * from public.tutor_bookings
    where status = 'confirmed' and starts_at > now()
      and ((reminded_1h_at is null and starts_at <= now() + interval '65 minutes')
        or (reminded_24h_at is null and starts_at <= now() + interval '24 hours'))
    order by starts_at
    for update skip locked
  loop
    -- inside the last hour only the 1-hour reminder goes out (never two emails at once)
    _win := case when b.starts_at <= now() + interval '65 minutes' then '1h' else '24h' end;
    select u.email, coalesce(nullif(p.full_name, ''), 'there') into _s_email, _s_name
      from auth.users u left join public.profiles p on p.id = u.id where u.id = b.student_id;
    select email into _t_email from auth.users where id = b.tutor_id;
    _hours := round(extract(epoch from (b.ends_at - b.starts_at)) / 3600.0, 1);
    _d := jsonb_build_object('window', _win, 'student', _s_name, 'tutor', b.tutor_name, 'subject', b.subject, 'level', b.level,
            'when', public._lagos_time(b.starts_at), 'hours', _hours, 'mode', b.mode, 'meeting_link', b.meeting_link,
            'location', b.location_text, 'code', upper(left(b.id::text, 8)));
    perform public._queue_email(_s_email, _s_name, 'lesson_reminder', _d || jsonb_build_object('to', 'student'), 'remind-' || _win || ':' || b.id || ':' || extract(epoch from b.starts_at)::bigint || ':s');
    perform public._queue_email(_t_email, b.tutor_name, 'lesson_reminder', _d || jsonb_build_object('to', 'tutor'), 'remind-' || _win || ':' || b.id || ':' || extract(epoch from b.starts_at)::bigint || ':t');
    insert into public.notifications (user_id, kind, title, body, link) values
      (b.student_id, 'booking', case when _win = '1h' then 'Your lesson starts in 1 hour' else 'Lesson tomorrow' end,
       b.subject || ' with ' || b.tutor_name || ', ' || public._lagos_time(b.starts_at) || '.', '/student/bookings'),
      (b.tutor_id, 'booking', case when _win = '1h' then 'Your lesson starts in 1 hour' else 'Lesson tomorrow' end,
       b.subject || ' with ' || _s_name || ', ' || public._lagos_time(b.starts_at) || '.', '/tutor/sessions');
    if _win = '1h' then
      update public.tutor_bookings set reminded_1h_at = now(), reminded_24h_at = coalesce(reminded_24h_at, now()) where id = b.id;
    else
      update public.tutor_bookings set reminded_24h_at = now() where id = b.id;
    end if;
    n := n + 1;
  end loop;
  return n;
end $$;
grant execute on function public.run_lesson_reminders() to authenticated;

-- A lesson moved to a new time gets fresh reminders.
create or replace function public._reset_lesson_reminders() returns trigger
language plpgsql as $$
begin
  if new.starts_at is distinct from old.starts_at then
    new.reminded_24h_at := null; new.reminded_1h_at := null;
  end if;
  return new;
end $$;
drop trigger if exists tutor_bookings_reset_reminders on public.tutor_bookings;
create trigger tutor_bookings_reset_reminders before update of starts_at on public.tutor_bookings
  for each row execute function public._reset_lesson_reminders();

do $$ begin
  create extension if not exists pg_cron;
  perform cron.unschedule(jobid) from cron.job where jobname = 'lct-lesson-reminders';
  perform cron.schedule('lct-lesson-reminders', '*/5 * * * *', 'select public.run_lesson_reminders()');
exception when others then
  raise notice 'pg_cron not available: reminders go out whenever booking pages are opened';
end $$;


-- ═════════════ Certificates ═════════════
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


-- ═════════════ Go-live hardening ═════════════
-- Go-live hardening: the scheduled jobs can be nudged by signed-in users only, not anonymous visitors. Re-runnable.
revoke execute on function public.run_booking_deadlines(), public.run_lesson_reminders() from public, anon;
grant execute on function public.run_booking_deadlines(), public.run_lesson_reminders() to authenticated, service_role;

-- ═════════════ Website content ═════════════
-- Website Content: things the admin can change on the public website without a developer.
-- Exam preparation (exams, dates, subjects, photos) and their packages (subjects included, price),
-- testimonials, announcements (a strip at the top of the website) and FAQs.
-- Plain tables: a developer can also edit them directly in Supabase (Table Editor) or in code. Re-runnable.

create table if not exists public.site_exams (
  id uuid primary key default gen_random_uuid(),
  name text not null,                       -- e.g. JAMB / UTME
  audience text,                            -- e.g. University entry, SS3 candidates
  description text,
  image_url text,                           -- full URL or a website path like photos/lc-exam-hd.webp
  status text not null default 'open' check (status in ('open', 'coming_soon', 'closed')),
  registration_closes date,
  classes_start date,
  exam_starts date,
  exam_ends date,
  subjects text[] not null default '{}',    -- subjects offered for this exam
  sort_order int not null default 0,
  is_published boolean not null default true,
  updated_at timestamptz not null default now()
);

create table if not exists public.site_exam_packages (
  id uuid primary key default gen_random_uuid(),
  exam_id uuid not null references public.site_exams(id) on delete cascade,
  name text not null,                       -- e.g. JAMB Standard
  subjects text[] not null default '{}',    -- subjects included
  subjects_note text,                       -- e.g. Use of English + Mathematics + any 2 subjects
  features text[] not null default '{}',    -- what is included: mock exams, weekly classes…
  duration text,                            -- e.g. 12 weeks
  price_kobo int check (price_kobo is null or price_kobo >= 0),   -- empty = "price on request"
  price_note text,                          -- e.g. one-off payment
  is_featured boolean not null default false,
  sort_order int not null default 0,
  is_published boolean not null default true,
  updated_at timestamptz not null default now()
);
create index if not exists site_exam_packages_exam_idx on public.site_exam_packages (exam_id, sort_order);

create table if not exists public.site_testimonials (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  role text,                                -- e.g. Parent of an SS3 student · JAMB 2026, scored 289
  quote text not null,
  photo_url text,
  rating int check (rating between 1 and 5),
  sort_order int not null default 0,
  is_published boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.site_announcements (
  id uuid primary key default gen_random_uuid(),
  message text not null,
  link_text text,
  link_url text,
  tone text not null default 'info' check (tone in ('info', 'success', 'urgent')),
  starts_at timestamptz,
  ends_at timestamptz,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.site_faqs (
  id uuid primary key default gen_random_uuid(),
  question text not null,
  answer text not null,
  sort_order int not null default 0,
  is_published boolean not null default true,
  updated_at timestamptz not null default now()
);

-- Admins manage everything; everyone may read what is published.
do $$ declare t text; begin
  foreach t in array array['site_exams','site_exam_packages','site_testimonials','site_announcements','site_faqs'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists %I on public.%I', t || '_admin', t);
    execute format('create policy %I on public.%I for all to authenticated using (public.has_role(''admin'')) with check (public.has_role(''admin''))', t || '_admin', t);
    execute format('grant select on public.%I to anon, authenticated', t);
    execute format('grant insert, update, delete on public.%I to authenticated', t);
  end loop;
end $$;
drop policy if exists site_exams_public on public.site_exams;
create policy site_exams_public on public.site_exams for select using (is_published);
drop policy if exists site_exam_packages_public on public.site_exam_packages;
create policy site_exam_packages_public on public.site_exam_packages for select using (is_published);
drop policy if exists site_testimonials_public on public.site_testimonials;
create policy site_testimonials_public on public.site_testimonials for select using (is_published);
drop policy if exists site_faqs_public on public.site_faqs;
create policy site_faqs_public on public.site_faqs for select using (is_published);
drop policy if exists site_announcements_public on public.site_announcements;
create policy site_announcements_public on public.site_announcements for select
  using (is_active and (starts_at is null or starts_at <= now()) and (ends_at is null or ends_at > now()));

-- Admins can upload website pictures (exam photos, testimonial photos) into the public course-media bucket.
drop policy if exists course_media_admin_write on storage.objects;
create policy course_media_admin_write on storage.objects for insert to authenticated
  with check (bucket_id = 'course-media' and public.has_role('admin'));

-- Everything the public website shows, in one call.
create or replace function public.public_site_content() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'exams', coalesce((select jsonb_agg(jsonb_build_object(
        'id', e.id, 'name', e.name, 'audience', e.audience, 'description', e.description, 'image_url', e.image_url,
        'status', e.status, 'registration_closes', e.registration_closes, 'classes_start', e.classes_start,
        'exam_starts', e.exam_starts, 'exam_ends', e.exam_ends, 'subjects', e.subjects,
        'packages', coalesce((select jsonb_agg(jsonb_build_object(
            'id', p.id, 'name', p.name, 'subjects', p.subjects, 'subjects_note', p.subjects_note, 'features', p.features,
            'duration', p.duration, 'price_kobo', p.price_kobo, 'price_note', p.price_note, 'is_featured', p.is_featured)
            order by p.sort_order, p.name) from public.site_exam_packages p where p.exam_id = e.id and p.is_published), '[]'::jsonb))
        order by e.sort_order, e.name) from public.site_exams e where e.is_published), '[]'::jsonb),
    'testimonials', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name, 'role', t.role, 'quote', t.quote, 'photo_url', t.photo_url, 'rating', t.rating)
        order by t.sort_order, t.created_at desc) from public.site_testimonials t where t.is_published), '[]'::jsonb),
    'faqs', coalesce((select jsonb_agg(jsonb_build_object('q', f.question, 'a', f.answer) order by f.sort_order, f.updated_at)
        from public.site_faqs f where f.is_published), '[]'::jsonb),
    'announcements', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'message', a.message, 'link_text', a.link_text, 'link_url', a.link_url, 'tone', a.tone)
        order by a.created_at desc) from public.site_announcements a
        where a.is_active and (a.starts_at is null or a.starts_at <= now()) and (a.ends_at is null or a.ends_at > now())), '[]'::jsonb)
  )
$$;
grant execute on function public.public_site_content() to anon, authenticated, service_role;

-- Starting content = what the website showed before, so nothing changes until the admin edits it.
insert into public.site_exams (name, audience, description, image_url, subjects, sort_order)
select * from (values
  ('WAEC', 'SS3 candidates', 'West African Senior School Certificate Examination — theory and objective practice in every core subject.', 'photos/lc-new-sss.webp', array['English Language','Mathematics','Physics','Chemistry','Biology','Further Mathematics','Agricultural Science','Economics','Government','Commerce','Financial Accounting','Geography','Literature in English','Civic Education','CRS','IRS']::text[], 0),
  ('NECO', 'SS3 candidates', 'Senior School Certificate Examination revision with past questions and timed papers.', 'photos/lc-new-neco.webp', array['English Language','Mathematics','Physics','Chemistry','Biology','Further Mathematics','Agricultural Science','Economics','Government','Commerce','Financial Accounting','Geography','Literature in English','Civic Education','CRS','IRS']::text[], 10),
  ('JAMB / UTME', 'University entry', 'Use of English plus three subjects in the exact CBT format, with full timed mocks.', 'photos/lc-new-jamb.webp', array['Use of English','Mathematics','Physics','Chemistry','Biology','Agricultural Science','Economics','Government','Commerce','Principles of Accounts','Geography','Literature in English','CRS','IRS']::text[], 20),
  ('BECE', 'JSS 3 candidates', 'Basic Education Certificate preparation across core junior secondary subjects.', 'photos/lc-new-bece.webp', array['English Studies','Mathematics','Basic Science','Basic Technology','Social Studies','Civic Education','Business Studies','Computer Studies','Agricultural Science','CRS','IRS']::text[], 30),
  ('Common Entrance', 'Primary 5–6', 'Mathematics, English, Verbal and Quantitative Reasoning for secondary school entry.', 'photos/lc-new-common-entrance.webp', array['Mathematics','English Language','Verbal Reasoning','Quantitative Reasoning','General Knowledge']::text[], 40),
  ('IJMB', 'Direct entry', 'Foundation-level coursework support for 200-level direct entry.', 'photos/lc-new-ijmb.webp', array['Biology','Chemistry','Physics','Mathematics','Economics','Government','Accounting','Literature in English']::text[], 50)
) v(name, audience, description, image_url, subjects, sort_order)
where not exists (select 1 from public.site_exams);

insert into public.site_exam_packages (exam_id, name, subjects, subjects_note, features, duration, sort_order, is_published)
select e.id, v.name, v.subjects, v.note, v.features, v.duration, v.sort_order, false
from (values
  ('JAMB / UTME', 'JAMB UTME Package', array['Use of English','Mathematics']::text[], 'Use of English + Mathematics + any 2 subjects for your course',
     array['Weekly classes','Full CBT mock exams in the real JAMB format','Past questions with explanations']::text[], '12 weeks', 0),
  ('WAEC', 'WAEC Full Package', array['English Language','Mathematics','Civic Education']::text[], 'English, Mathematics and Civic Education + 6 subjects of your choice (9 in total)',
     array['Theory and objective practice','Past questions with marking-scheme tips','Timed practice papers']::text[], '16 weeks', 0)
) v(exam, name, subjects, note, features, duration, sort_order)
join public.site_exams e on e.name = v.exam
where not exists (select 1 from public.site_exam_packages);

insert into public.site_faqs (question, answer, sort_order)
select * from (values
  ('What is the difference between online courses and private tutoring?', 'Online courses are recorded lessons, notes and quizzes you study at your own pace. Private tutoring is a live one-to-one lesson with a tutor, online or in person, booked and paid by the hour.', 0),
  ('How much does it cost?', 'Plans are ₦5,000 monthly, ₦10,000 per term (3 months) or ₦35,000 per year. Exam preparation packages and tutor hourly rates are priced separately.', 10),
  ('How do tutor payments work?', 'You pay LifeChanger Tutors through Paystack. The tutor is paid by the academy after the session is completed, which protects both families and tutors.', 20),
  ('Can a tutor come to my home?', 'Yes. In-person lessons are not limited to Jos: you can book a tutor anywhere in Nigeria or abroad, wherever a tutor near you offers physical lessons. Search by your city, choose "Physical" when booking and add the address or meeting point. Online lessons work from anywhere in the world.', 30),
  ('Can I register my child?', 'Yes. On the Register page choose “My child”, enter your details and your child’s, and pick a username for them. Each child gets their own student portal and their own payments, and you can register all your children with the same email. Your child logs in with the username on your phone, and you can log in the same way any time to see their lessons, CBT results and payments.', 40),
  ('Are your certificates official exam certificates?', 'No. Our certificates confirm course completion with LifeChanger Online Academy. Official results come only from WAEC, NECO, JAMB and other examination bodies.', 50)
) v(question, answer, sort_order)
where not exists (select 1 from public.site_faqs);


-- ═════════════ Tutor listing and profile change review ═════════════
-- Tutors on the website:
-- 1. "Show on website" is a separate admin switch. Approving a tutor gives them the dashboard; the admin
--    publishes them when their profile is ready, and can hide them for a while without suspending them.
-- 2. Once a tutor is approved, changes to their NAME, PHOTO or BIO wait for the admin's approval; the website
--    keeps showing the approved version. Everything else (subjects, rates, availability) changes straight away.
-- Re-runnable.

do $$ begin
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'tutor_profiles' and column_name = 'is_listed') then
    alter table public.tutor_profiles add column is_listed boolean not null default false, add column listed_at timestamptz;
    -- tutors already approved stay on the website
    update public.tutor_profiles set is_listed = true, listed_at = now() where status = 'approved';
  end if;
end $$;
alter table public.tutor_profiles
  add column if not exists pending_changes jsonb,          -- {"full_name":…, "photo_url":…, "bio":…} waiting for the admin
  add column if not exists pending_since timestamptz,
  add column if not exists changes_note text;              -- admin's note when changes were not accepted

-- ───────── public listing: approved AND shown on the website ─────────
create or replace function public.search_tutors(_subject text default null, _level text default null, _mode text default null,
    _city text default null, _q text default null, _limit int default 24, _offset int default 0)
returns table (user_id uuid, full_name text, photo_url text, city text, state text, area text, qualification text, institution text,
    bio text, subjects text[], levels text[], experience_years int, teaching_method text, rate_online_kobo int, rate_physical_kobo int,
    rating_avg numeric, rating_count int, total_count bigint)
language sql stable security definer set search_path = public as $$
  select t.user_id, t.full_name, t.photo_url, t.city, t.state, t.area, t.qualification, t.institution, t.bio, t.subjects, t.levels,
         t.experience_years, t.teaching_method, t.rate_online_kobo, t.rate_physical_kobo, t.rating_avg, t.rating_count, count(*) over ()
  from public.tutor_profiles t
  where t.status = 'approved' and t.is_listed
    and (_subject is null or _subject = '' or exists (select 1 from unnest(t.subjects) s where s ilike _subject))
    and (_level is null or _level = '' or exists (select 1 from unnest(t.levels) l where l ilike _level))
    and (_mode is null or _mode = '' or t.teaching_method = 'both' or t.teaching_method = _mode)
    and (_city is null or _city = '' or t.city ilike '%' || _city || '%' or t.state ilike '%' || _city || '%')
    and (_q is null or _q = '' or t.full_name ilike '%' || _q || '%' or t.bio ilike '%' || _q || '%'
         or exists (select 1 from unnest(t.subjects) s where s ilike '%' || _q || '%'))
  order by t.rating_avg desc nulls last, t.rating_count desc, t.approved_at
  limit least(_limit, 60) offset _offset
$$;

create or replace function public.tutor_public_profile(_tutor uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'profile', (select jsonb_build_object('user_id', t.user_id, 'full_name', t.full_name, 'photo_url', t.photo_url, 'city', t.city, 'state', t.state,
        'area', t.area, 'qualification', t.qualification, 'institution', t.institution, 'bio', t.bio, 'subjects', t.subjects, 'levels', t.levels,
        'experience_years', t.experience_years, 'teaching_method', t.teaching_method, 'rate_online_kobo', t.rate_online_kobo,
        'rate_physical_kobo', t.rate_physical_kobo, 'rating_avg', t.rating_avg, 'rating_count', t.rating_count)
      from public.tutor_profiles t where t.user_id = _tutor and t.status = 'approved' and t.is_listed),
    'availability', coalesce((select jsonb_agg(jsonb_build_object('weekday', a.weekday, 'start_time', a.start_time, 'end_time', a.end_time, 'mode', a.mode)
        order by a.weekday, a.start_time) from public.tutor_availability a where a.tutor_id = _tutor), '[]'),
    'reviews', coalesce((select jsonb_agg(x) from (
        select jsonb_build_object('rating', r.rating, 'comment', r.comment, 'created_at', r.created_at,
               'student', split_part(coalesce(p.full_name, 'Student'), ' ', 1)) as x
        from public.tutor_reviews r left join public.profiles p on p.id = r.student_id
        where r.tutor_id = _tutor and not r.is_hidden order by r.created_at desc limit 20) s), '[]'))
$$;

-- A hidden tutor can't be booked, even with an old link.
create or replace function public._booking_needs_listed_tutor() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.tutor_profiles t where t.user_id = new.tutor_id and t.status = 'approved' and t.is_listed) then
    raise exception 'This tutor is not taking bookings at the moment';
  end if;
  return new;
end $$;
drop trigger if exists tutor_bookings_listed on public.tutor_bookings;
create trigger tutor_bookings_listed before insert on public.tutor_bookings for each row execute function public._booking_needs_listed_tutor();

-- ───────── tutor saves their profile ─────────
create or replace function public.save_tutor_application(_p jsonb, _bank jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare _uid uuid := auth.uid(); cur public.tutor_profiles; _pend jsonb := '{}'::jsonb; _name text; _photo text; _bio text; _was_pending boolean;
begin
  if _uid is null then raise exception 'Please sign in first'; end if;
  if coalesce(trim(_p->>'full_name'),'') = '' or coalesce(trim(_p->>'phone'),'') = '' or coalesce(trim(_p->>'city'),'') = ''
     or coalesce(trim(_p->>'qualification'),'') = '' or coalesce(trim(_p->>'institution'),'') = '' then
    raise exception 'Fill in your name, phone, city, qualification and institution';
  end if;
  if jsonb_array_length(coalesce(_p->'subjects','[]')) = 0 then raise exception 'Choose at least one subject'; end if;
  if jsonb_array_length(coalesce(_p->'levels','[]')) = 0 then raise exception 'Choose at least one level'; end if;
  if (_p->>'teaching_method') in ('online','both') and coalesce((_p->>'rate_online_kobo')::int, 0) <= 0 then raise exception 'Set your hourly rate for online lessons'; end if;
  if (_p->>'teaching_method') in ('physical','both') and coalesce((_p->>'rate_physical_kobo')::int, 0) <= 0 then raise exception 'Set your hourly rate for physical lessons'; end if;

  select * into cur from public.tutor_profiles where user_id = _uid;
  if cur.status = 'suspended' then raise exception 'Your tutor account is suspended. Contact the academy.'; end if;

  _name := trim(_p->>'full_name'); _photo := nullif(_p->>'photo_url',''); _bio := coalesce(_p->>'bio','');
  if cur.status = 'approved' then
    -- name, photo and bio wait for the academy; the website keeps the approved version meanwhile
    if _name is distinct from cur.full_name then _pend := _pend || jsonb_build_object('full_name', _name); end if;
    if _photo is distinct from cur.photo_url then _pend := _pend || jsonb_build_object('photo_url', _photo); end if;
    if _bio is distinct from coalesce(cur.bio, '') then _pend := _pend || jsonb_build_object('bio', _bio); end if;
    _name := cur.full_name; _photo := cur.photo_url; _bio := coalesce(cur.bio, '');
  end if;

  insert into public.tutor_profiles as t (user_id, full_name, phone, photo_url, city, state, area, qualification, institution, bio, subjects, levels,
      experience_years, teaching_method, rate_online_kobo, rate_physical_kobo, working_days, working_hours)
  values (_uid, _name, trim(_p->>'phone'), _photo, trim(_p->>'city'), coalesce(nullif(trim(_p->>'state'),''),'Plateau'),
      nullif(trim(_p->>'area'),''), trim(_p->>'qualification'), trim(_p->>'institution'), _bio,
      array(select jsonb_array_elements_text(_p->'subjects')), array(select jsonb_array_elements_text(_p->'levels')),
      coalesce((_p->>'experience_years')::int, 0), coalesce(_p->>'teaching_method','both'),
      case when (_p->>'teaching_method') = 'physical' then null else (_p->>'rate_online_kobo')::int end,
      case when (_p->>'teaching_method') = 'online' then null else (_p->>'rate_physical_kobo')::int end,
      nullif(_p->>'working_days',''), nullif(_p->>'working_hours',''))
  on conflict (user_id) do update set
      full_name = excluded.full_name, phone = excluded.phone, photo_url = excluded.photo_url, city = excluded.city, state = excluded.state,
      area = excluded.area, qualification = excluded.qualification, institution = excluded.institution, bio = excluded.bio,
      subjects = excluded.subjects, levels = excluded.levels, experience_years = excluded.experience_years,
      teaching_method = excluded.teaching_method, rate_online_kobo = excluded.rate_online_kobo, rate_physical_kobo = excluded.rate_physical_kobo,
      working_days = excluded.working_days, working_hours = excluded.working_hours, updated_at = now(),
      status = case when t.status = 'rejected' then 'submitted'::public.tutor_status else t.status end;

  if cur.status = 'approved' then
    _was_pending := cur.pending_changes is not null;
    update public.tutor_profiles
       set pending_changes = case when _pend = '{}'::jsonb then null else _pend end,
           pending_since = case when _pend = '{}'::jsonb then null else coalesce(pending_since, now()) end,
           changes_note = case when _pend = '{}'::jsonb then changes_note else null end
     where user_id = _uid;
    if _pend <> '{}'::jsonb and (not _was_pending or cur.pending_changes is distinct from _pend) then
      perform public._queue_email('@academy', 'LifeChanger Tutors', 'tutor_changes_to_review',
        jsonb_build_object('tutor', cur.full_name, 'tutor_id', _uid, 'fields', (select string_agg(case k when 'full_name' then 'name' when 'photo_url' then 'photo' else k end, ', ') from jsonb_object_keys(_pend) k)),
        'tutor-changes:' || _uid || ':' || md5(_pend::text));
    end if;
  end if;

  if _bank is not null and coalesce(trim(_bank->>'account_number'),'') <> '' then
    insert into public.tutor_bank_accounts as b (user_id, bank_name, account_number, account_name)
    values (_uid, trim(_bank->>'bank_name'), regexp_replace(_bank->>'account_number', '\s', '', 'g'), trim(_bank->>'account_name'))
    on conflict (user_id) do update set bank_name = excluded.bank_name, account_number = excluded.account_number,
      account_name = excluded.account_name, updated_at = now(),
      -- changed details must be checked again before any payout
      verified = b.verified and b.account_number = excluded.account_number and b.bank_name = excluded.bank_name;
  end if;
end $$;
grant execute on function public.save_tutor_application(jsonb, jsonb) to authenticated;

-- ───────── admin ─────────
create or replace function public.admin_set_tutor_listed(_tutor uuid, _listed boolean) returns void
language plpgsql security definer set search_path = public as $$
declare t public.tutor_profiles;
begin
  perform public._require_admin();
  select * into t from public.tutor_profiles where user_id = _tutor;
  if t.user_id is null then raise exception 'Tutor not found'; end if;
  if _listed and t.status <> 'approved' then raise exception 'Approve the tutor first, then show them on the website'; end if;
  update public.tutor_profiles set is_listed = _listed, listed_at = case when _listed then now() else listed_at end, updated_at = now() where user_id = _tutor;
  if _listed and not t.is_listed then
    perform public._notify(_tutor, 'tutor', 'You’re on the website! 🎉', 'Your profile is now live in Find a Tutor. Keep your availability up to date so students can book you.', '/tutor');
  elsif not _listed and t.is_listed then
    perform public._notify(_tutor, 'tutor', 'Your profile is hidden for now', 'The academy has hidden your profile from the website. Existing lessons are not affected.', '/tutor');
  end if;
  perform public._audit(case when _listed then 'tutor.listed' else 'tutor.unlisted' end, 'tutor', _tutor::text, '{}'::jsonb);
end $$;

create or replace function public.admin_review_tutor_changes(_tutor uuid, _approve boolean, _note text default null) returns void
language plpgsql security definer set search_path = public as $$
declare t public.tutor_profiles;
begin
  perform public._require_admin();
  select * into t from public.tutor_profiles where user_id = _tutor for update;
  if t.pending_changes is null then raise exception 'There are no changes waiting'; end if;
  if _approve then
    update public.tutor_profiles set
      full_name = coalesce(nullif(trim(t.pending_changes->>'full_name'), ''), full_name),
      photo_url = case when t.pending_changes ? 'photo_url' then nullif(t.pending_changes->>'photo_url', '') else photo_url end,
      bio = case when t.pending_changes ? 'bio' then coalesce(t.pending_changes->>'bio', '') else bio end,
      pending_changes = null, pending_since = null, changes_note = null, updated_at = now()
    where user_id = _tutor;
    perform public._notify(_tutor, 'tutor', 'Profile changes approved', 'Your new details are now showing on the website.', '/tutor/profile');
  else
    update public.tutor_profiles set pending_changes = null, pending_since = null, changes_note = nullif(trim(_note), ''), updated_at = now() where user_id = _tutor;
    perform public._notify(_tutor, 'tutor', 'Profile changes not accepted',
      coalesce(nullif(trim(_note), ''), 'The academy kept your previous name, photo and bio.') , '/tutor/profile');
  end if;
  perform public._audit(case when _approve then 'tutor.changes_approved' else 'tutor.changes_rejected' end, 'tutor', _tutor::text, jsonb_build_object('changes', t.pending_changes, 'note', _note));
end $$;
grant execute on function public.admin_set_tutor_listed(uuid, boolean), public.admin_review_tutor_changes(uuid, boolean, text) to authenticated;

-- The admin list shows who is on the website and who has changes waiting (changes waiting come first).
drop function if exists public.admin_list_tutors(public.tutor_status, text);
create function public.admin_list_tutors(_status public.tutor_status default null, _search text default null)
returns table (user_id uuid, full_name text, email text, phone text, city text, subjects text[], levels text[], teaching_method text,
    status public.tutor_status, documents int, has_cv boolean, bank_verified boolean, rating_avg numeric, rating_count int, created_at timestamptz,
    is_listed boolean, has_pending_changes boolean)
language plpgsql stable security definer set search_path = public as $$
begin
  perform public._require_admin();
  return query select t.user_id, t.full_name, u.email::text, t.phone, t.city, t.subjects, t.levels, t.teaching_method, t.status,
      (select count(*)::int from public.tutor_documents d where d.user_id = t.user_id),
      exists (select 1 from public.tutor_documents d where d.user_id = t.user_id and d.kind = 'cv'),
      coalesce(ba.verified, false), t.rating_avg, t.rating_count, t.created_at, t.is_listed, t.pending_changes is not null
    from public.tutor_profiles t join auth.users u on u.id = t.user_id left join public.tutor_bank_accounts ba on ba.user_id = t.user_id
    where (_status is null or t.status = _status)
      and (coalesce(_search,'') = '' or t.full_name ilike '%'||_search||'%' or u.email ilike '%'||_search||'%' or t.phone ilike '%'||_search||'%')
    order by case when t.pending_changes is not null then 0 when t.status = 'submitted' then 1 when t.status = 'under_review' then 2
                  when t.status = 'approved' and not t.is_listed then 3 else 4 end, t.created_at desc;
end $$;
grant execute on function public.admin_list_tutors(public.tutor_status, text) to authenticated;

-- ===== client corrections =====
-- Client corrections (Dec 2026):
-- 1. Achievements: the big numbers in the "Our achievements and what families say" section, editable in
--    admin → Website content → Achievements. Starts with three true facts about the platform.
-- 2. The "Can a tutor come to my home?" FAQ no longer says lessons are only in Jos.
-- Re-runnable.

create table if not exists public.site_achievements (
  id uuid primary key default gen_random_uuid(),
  value text not null,                      -- the big text, e.g. 500+  or  P1 – 400L
  label text not null,                      -- the line under it
  sort_order int not null default 0,
  is_published boolean not null default true,
  created_at timestamptz not null default now()
);
alter table public.site_achievements enable row level security;
drop policy if exists site_achievements_admin on public.site_achievements;
create policy site_achievements_admin on public.site_achievements for all to authenticated
  using (public.has_role('admin')) with check (public.has_role('admin'));
drop policy if exists site_achievements_public on public.site_achievements;
create policy site_achievements_public on public.site_achievements for select using (is_published);
grant select on public.site_achievements to anon, authenticated;
grant insert, update, delete on public.site_achievements to authenticated;

insert into public.site_achievements (value, label, sort_order)
select * from (values
  ('P1 – 400L', 'Every class from Primary 1 to university, on one platform', 0),
  ('6', 'Exam bodies covered: WAEC, NECO, JAMB, BECE, Common Entrance and IJMB', 10),
  ('Anywhere', 'Online lessons worldwide, and in-person tutors near you', 20)
) v(value, label, sort_order)
where not exists (select 1 from public.site_achievements);

-- Everything the public website shows, in one call (now with achievements).
create or replace function public.public_site_content() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'exams', coalesce((select jsonb_agg(jsonb_build_object(
        'id', e.id, 'name', e.name, 'audience', e.audience, 'description', e.description, 'image_url', e.image_url,
        'status', e.status, 'registration_closes', e.registration_closes, 'classes_start', e.classes_start,
        'exam_starts', e.exam_starts, 'exam_ends', e.exam_ends, 'subjects', e.subjects,
        'packages', coalesce((select jsonb_agg(jsonb_build_object(
            'id', p.id, 'name', p.name, 'subjects', p.subjects, 'subjects_note', p.subjects_note, 'features', p.features,
            'duration', p.duration, 'price_kobo', p.price_kobo, 'price_note', p.price_note, 'is_featured', p.is_featured)
            order by p.sort_order, p.name) from public.site_exam_packages p where p.exam_id = e.id and p.is_published), '[]'::jsonb))
        order by e.sort_order, e.name) from public.site_exams e where e.is_published), '[]'::jsonb),
    'testimonials', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name, 'role', t.role, 'quote', t.quote, 'photo_url', t.photo_url, 'rating', t.rating)
        order by t.sort_order, t.created_at desc) from public.site_testimonials t where t.is_published), '[]'::jsonb),
    'achievements', coalesce((select jsonb_agg(jsonb_build_object('value', a.value, 'label', a.label) order by a.sort_order, a.created_at)
        from public.site_achievements a where a.is_published), '[]'::jsonb),
    'faqs', coalesce((select jsonb_agg(jsonb_build_object('q', f.question, 'a', f.answer) order by f.sort_order, f.updated_at)
        from public.site_faqs f where f.is_published), '[]'::jsonb),
    'announcements', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'message', a.message, 'link_text', a.link_text, 'link_url', a.link_url, 'tone', a.tone)
        order by a.created_at desc) from public.site_announcements a
        where a.is_active and (a.starts_at is null or a.starts_at <= now()) and (a.ends_at is null or a.ends_at > now())), '[]'::jsonb)
  )
$$;
grant execute on function public.public_site_content() to anon, authenticated, service_role;

update public.site_faqs set answer = $faq$Yes. In-person lessons are not limited to Jos: you can book a tutor anywhere in Nigeria or abroad, wherever a tutor near you offers physical lessons. Search by your city, choose "Physical" when booking and add the address or meeting point. Online lessons work from anywhere in the world.$faq$, updated_at = now()
 where question = 'Can a tutor come to my home?' and answer like '%parts of Jos%';

-- ===== books & materials =====
-- Books & materials for sale: the "Books" page on the website, managed in admin → Website content → Books.
-- For now each book has an "Order" button that sends an order request to the academy through the contact form.
-- Online payment (Paystack) can be switched on later without changing this table.
-- Re-runnable.

create table if not exists public.site_books (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  author text,
  description text,
  cover_url text,
  format text not null default 'print' check (format in ('print', 'digital')),   -- printed book or digital download (PDF)
  level text,                               -- Primary, JSS, SSS, University, Exam prep, All levels
  subject text,
  price_kobo int check (price_kobo is null or price_kobo >= 0),               -- empty = "price on request"
  in_stock boolean not null default true,
  sort_order int not null default 0,
  is_published boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.site_books enable row level security;
drop policy if exists site_books_admin on public.site_books;
create policy site_books_admin on public.site_books for all to authenticated
  using (public.has_role('admin')) with check (public.has_role('admin'));
drop policy if exists site_books_public on public.site_books;
create policy site_books_public on public.site_books for select using (is_published);
grant select on public.site_books to anon, authenticated;
grant insert, update, delete on public.site_books to authenticated;

-- Everything the public website shows, in one call (now with books).
create or replace function public.public_site_content() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'exams', coalesce((select jsonb_agg(jsonb_build_object(
        'id', e.id, 'name', e.name, 'audience', e.audience, 'description', e.description, 'image_url', e.image_url,
        'status', e.status, 'registration_closes', e.registration_closes, 'classes_start', e.classes_start,
        'exam_starts', e.exam_starts, 'exam_ends', e.exam_ends, 'subjects', e.subjects,
        'packages', coalesce((select jsonb_agg(jsonb_build_object(
            'id', p.id, 'name', p.name, 'subjects', p.subjects, 'subjects_note', p.subjects_note, 'features', p.features,
            'duration', p.duration, 'price_kobo', p.price_kobo, 'price_note', p.price_note, 'is_featured', p.is_featured)
            order by p.sort_order, p.name) from public.site_exam_packages p where p.exam_id = e.id and p.is_published), '[]'::jsonb))
        order by e.sort_order, e.name) from public.site_exams e where e.is_published), '[]'::jsonb),
    'testimonials', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name, 'role', t.role, 'quote', t.quote, 'photo_url', t.photo_url, 'rating', t.rating)
        order by t.sort_order, t.created_at desc) from public.site_testimonials t where t.is_published), '[]'::jsonb),
    'achievements', coalesce((select jsonb_agg(jsonb_build_object('value', a.value, 'label', a.label) order by a.sort_order, a.created_at)
        from public.site_achievements a where a.is_published), '[]'::jsonb),
    'books', coalesce((select jsonb_agg(jsonb_build_object('id', b.id, 'title', b.title, 'author', b.author, 'description', b.description,
        'cover_url', b.cover_url, 'format', b.format, 'level', b.level, 'subject', b.subject, 'price_kobo', b.price_kobo, 'in_stock', b.in_stock)
        order by b.sort_order, b.title) from public.site_books b where b.is_published), '[]'::jsonb),
    'faqs', coalesce((select jsonb_agg(jsonb_build_object('q', f.question, 'a', f.answer) order by f.sort_order, f.updated_at)
        from public.site_faqs f where f.is_published), '[]'::jsonb),
    'announcements', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'message', a.message, 'link_text', a.link_text, 'link_url', a.link_url, 'tone', a.tone)
        order by a.created_at desc) from public.site_announcements a
        where a.is_active and (a.starts_at is null or a.starts_at <= now()) and (a.ends_at is null or a.ends_at > now())), '[]'::jsonb)
  )
$$;
grant execute on function public.public_site_content() to anon, authenticated, service_role;

notify pgrst, 'reload schema';
