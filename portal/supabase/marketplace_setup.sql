-- Paste this whole file into Supabase → SQL Editor → New query → Run (click Run query on the warning).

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

notify pgrst, 'reload schema';
