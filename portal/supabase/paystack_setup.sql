-- Paste this whole file into Supabase → SQL Editor → New query → Run (click Run query on the warning).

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

notify pgrst, 'reload schema';
