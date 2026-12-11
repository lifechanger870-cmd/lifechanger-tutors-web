-- Paste this whole file into Supabase → SQL Editor → New query → Run (click Run query on the warning).
-- Needs payouts_setup.sql to have been run first.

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

notify pgrst, 'reload schema';
