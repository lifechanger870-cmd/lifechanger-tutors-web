-- Paste this whole file into Supabase → SQL Editor → New query → Run (click Run query on the warning).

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

notify pgrst, 'reload schema';
