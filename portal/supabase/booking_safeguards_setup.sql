-- Paste this whole file into Supabase → SQL Editor → New query → Run (click Run query on the warning).
-- Needs reviews_setup.sql and the earlier setup files to have been run first.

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

notify pgrst, 'reload schema';
