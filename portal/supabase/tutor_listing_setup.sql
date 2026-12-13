-- LifeChanger Tutors — TUTOR LISTING (admin "Show on website" switch; name/photo/bio changes reviewed by the admin)
-- Paste this whole file into Supabase → SQL Editor → New query, then click Run (and "Run query" on the warning).
-- Safe to run more than once. Tutors already approved stay on the website.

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

notify pgrst, 'reload schema';
