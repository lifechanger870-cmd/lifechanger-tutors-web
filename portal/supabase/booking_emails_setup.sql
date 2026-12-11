-- Paste this whole file into Supabase → SQL Editor → New query → Run (click Run query on the warning).
-- Needs paystack_setup.sql and payouts_setup.sql to have been run first.

-- LifeChanger Tutors — automatic emails for bookings and payments.
-- Events queue an email in email_outbox (from triggers, so every path is covered: online payments, admin-recorded
-- payments, bookings). The email Edge Function ("tutor-application-received", action "outbox") sends the queue.
-- It is woken immediately through pg_net when available; the portal also nudges it after bookings and payments.
--   • tutor:   "You've been booked"        when a student books them (awaiting payment)
--   • tutor:   "Your student has paid"     when the lesson is paid
--   • academy: "Payment received"          for every successful payment
--   • student: "Payment receipt"           for every successful payment
-- Safe to run more than once.

create table if not exists public.email_outbox (
  id uuid primary key default gen_random_uuid(),
  to_email text not null,                 -- '@academy' = the ACADEMY_EMAIL secret
  to_name text,
  template text not null,
  data jsonb not null default '{}',
  status text not null default 'queued' check (status in ('queued','sending','sent','failed')),
  attempts int not null default 0,
  last_error text,
  dedupe_key text unique,                 -- one email per event
  created_at timestamptz not null default now(),
  sent_at timestamptz
);
create index if not exists email_outbox_queue_idx on public.email_outbox(status, created_at);
alter table public.email_outbox enable row level security;
drop policy if exists email_outbox_admin_read on public.email_outbox;
create policy email_outbox_admin_read on public.email_outbox for select to authenticated using (public.has_role('admin'));

insert into public.app_settings (key, value)
values ('email_function_url', to_jsonb('https://auasunpvtmavkmdzrftm.supabase.co/functions/v1/tutor-application-received'::text))
on conflict (key) do nothing;

do $$ begin
  create extension if not exists pg_net;
exception when others then raise notice 'pg_net not available: emails will be sent when the portal nudges the queue';
end $$;

-- Wake the sender right after new emails are queued (pg_net sends after the transaction commits).
create or replace function public._wake_email_sender() returns trigger
language plpgsql security definer set search_path = public as $$
declare _url text := (select value #>> '{}' from public.app_settings where key = 'email_function_url');
begin
  if _url is not null and exists (select 1 from pg_extension where extname = 'pg_net') then
    begin
      execute 'select net.http_post(url := $1, body := $2, headers := $3)'
        using _url, '{"action":"outbox"}'::jsonb, '{"Content-Type":"application/json"}'::jsonb;
    exception when others then null;   -- never block the booking or payment because of email
    end;
  end if;
  return null;
end $$;
drop trigger if exists email_outbox_wake on public.email_outbox;
create trigger email_outbox_wake after insert on public.email_outbox for each statement execute function public._wake_email_sender();

create or replace function public._queue_email(_to text, _name text, _template text, _data jsonb, _dedupe text) returns void
language sql security definer set search_path = public as $$
  insert into public.email_outbox (to_email, to_name, template, data, dedupe_key)
  select _to, _name, _template, _data, _dedupe where _to is not null
  on conflict (dedupe_key) do nothing
$$;

create or replace function public._lagos_time(_t timestamptz) returns text language sql immutable as $$
  select to_char(_t at time zone 'Africa/Lagos', 'FMDay, DD Mon YYYY "at" FMHH12:MI AM')
$$;

-- Bookings: tutor hears about a new booking, and again when it is paid.
create or replace function public._email_on_booking() returns trigger
language plpgsql security definer set search_path = public as $$
declare _tutor_email text; _student text; _d jsonb;
begin
  select email into _tutor_email from auth.users where id = new.tutor_id;
  select coalesce(nullif(full_name, ''), 'A student') into _student from public.profiles where id = new.student_id;
  _d := jsonb_build_object('tutor', new.tutor_name, 'student', coalesce(_student, 'A student'), 'subject', new.subject, 'level', new.level,
          'mode', new.mode, 'when', public._lagos_time(new.starts_at), 'hours', round(extract(epoch from new.ends_at - new.starts_at) / 3600, 1),
          'amount_kobo', new.total_kobo, 'code', upper(left(new.id::text, 8)), 'notes', new.notes);
  if tg_op = 'INSERT' and new.status = 'pending_payment' then
    perform public._queue_email(_tutor_email, new.tutor_name, 'tutor_booked', _d, 'booked:' || new.id);
  elsif tg_op = 'UPDATE' and old.paid_at is null and new.paid_at is not null and new.status = 'pending_tutor_confirmation' then
    perform public._queue_email(_tutor_email, new.tutor_name, 'tutor_paid', _d, 'paid:' || new.id);
  end if;
  return null;
end $$;
drop trigger if exists tutor_bookings_email on public.tutor_bookings;
create trigger tutor_bookings_email after insert or update of paid_at, status on public.tutor_bookings
  for each row execute function public._email_on_booking();

-- Payments: academy is told about every successful payment, and the student gets a receipt.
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
  _d := jsonb_build_object('student', _name, 'student_email', _email, 'what', _what, 'purpose', new.purpose, 'amount_kobo', new.amount_kobo,
          'reference', new.reference, 'channel', new.channel, 'when', public._lagos_time(coalesce(new.paid_at, now())));
  perform public._queue_email('@academy', 'LifeChanger Tutors', 'academy_payment', _d, 'pay-academy:' || new.id);
  perform public._queue_email(_email, _name, 'student_receipt', _d, 'pay-receipt:' || new.id);
  return null;
end $$;
drop trigger if exists payment_transactions_email on public.payment_transactions;
create trigger payment_transactions_email after insert or update of status on public.payment_transactions
  for each row execute function public._email_on_payment();

-- The sender claims a batch, then reports back.
create or replace function public._claim_emails(_limit int default 20) returns setof public.email_outbox
language sql security definer set search_path = public as $$
  update public.email_outbox o set status = 'sending', attempts = attempts + 1
  where o.id in (select id from public.email_outbox
                 where (status = 'queued' or (status = 'sending' and created_at < now() - interval '10 minutes')) and attempts < 5
                 order by created_at limit _limit for update skip locked)
  returning o.*
$$;
create or replace function public._email_result(_id uuid, _ok boolean, _error text default null) returns void
language sql security definer set search_path = public as $$
  update public.email_outbox set status = case when _ok then 'sent' when attempts >= 5 then 'failed' else 'queued' end,
    sent_at = case when _ok then now() end, last_error = _error where id = _id
$$;

revoke execute on function public._queue_email(text, text, text, jsonb, text), public._claim_emails(int), public._email_result(uuid, boolean, text)
  from public, anon, authenticated;
grant execute on function public._claim_emails(int), public._email_result(uuid, boolean, text) to service_role;

notify pgrst, 'reload schema';
