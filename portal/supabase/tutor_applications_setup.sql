-- Paste this whole file into Supabase → SQL Editor → New query → Run (click Run query on the warning).
-- Needs marketplace_setup.sql and tutor_cv_setup.sql to have been run first.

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

notify pgrst, 'reload schema';
