-- LifeChanger Tutors — CHILDREN REGISTERED BY A PARENT
-- Paste this whole file into Supabase → SQL Editor → New query, then click Run (and "Run query" on the warning).
-- Safe to run more than once. Run booking_safeguards_setup.sql first if you haven't.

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
