-- Paste this whole file into Supabase → SQL Editor → New query → Run (click Run query on the warning).
-- Needs marketplace_setup.sql to have been run first.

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

notify pgrst, 'reload schema';
