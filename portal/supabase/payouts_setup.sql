-- Paste this whole file into Supabase → SQL Editor → New query → Run (click Run query on the warning).
-- Needs paystack_setup.sql to have been run first.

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

notify pgrst, 'reload schema';
