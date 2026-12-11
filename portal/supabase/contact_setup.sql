-- Paste this whole file into Supabase → SQL Editor → New query → Run (click Run query on the warning).
-- Needs booking_emails_setup.sql to have been run first.

-- LifeChanger Tutors — website contact form by email (no WhatsApp).
-- The website sends the form to the email Edge Function, which calls _submit_contact. The message is saved,
-- the academy is emailed, and the visitor gets "we've received your message". Limits stop the form being
-- used to flood anyone's inbox. Safe to run more than once.

create table if not exists public.contact_messages (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  email text not null,
  phone text,
  topic text,
  message text not null,
  status text not null default 'new' check (status in ('new','replied','closed')),
  created_at timestamptz not null default now()
);
create index if not exists contact_messages_email_idx on public.contact_messages(lower(email), created_at desc);
alter table public.contact_messages enable row level security;
drop policy if exists contact_messages_admin on public.contact_messages;
create policy contact_messages_admin on public.contact_messages for all to authenticated using (public.has_role('admin')) with check (public.has_role('admin'));

create or replace function public._submit_contact(_name text, _email text, _phone text, _topic text, _message text) returns uuid
language plpgsql security definer set search_path = public as $$
declare _id uuid; _e text := lower(trim(_email)); _d jsonb;
begin
  if coalesce(trim(_name), '') = '' or length(_name) > 120 then raise exception 'Enter your name'; end if;
  if _e !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or length(_e) > 200 then raise exception 'Enter a valid email address so we can reply'; end if;
  if coalesce(trim(_message), '') = '' then raise exception 'Write your message'; end if;
  if length(_message) > 4000 then raise exception 'Please keep your message under 4,000 characters'; end if;
  if (select count(*) from public.contact_messages where lower(email) = _e and created_at > now() - interval '1 hour') >= 3 then
    raise exception 'We’ve received your messages and will reply soon.';
  end if;
  if (select count(*) from public.contact_messages where created_at > now() - interval '10 minutes') >= 30 then
    raise exception 'We’re receiving a lot of messages right now. Please try again in a few minutes.';
  end if;
  insert into public.contact_messages (name, email, phone, topic, message)
  values (trim(_name), _e, nullif(trim(_phone), ''), nullif(trim(_topic), ''), trim(_message)) returning id into _id;
  _d := jsonb_build_object('name', trim(_name), 'email', _e, 'phone', nullif(trim(_phone), ''), 'topic', nullif(trim(_topic), ''),
          'message', trim(_message), 'when', public._lagos_time(now()));
  perform public._queue_email('@academy', 'LifeChanger Tutors', 'contact_academy', _d, 'contact:' || _id);
  -- one acknowledgement per address per day
  perform public._queue_email(_e, trim(_name), 'contact_reply', _d, 'contact-reply:' || _e || ':' || to_char(now() at time zone 'Africa/Lagos', 'YYYY-MM-DD'));
  return _id;
end $$;
revoke execute on function public._submit_contact(text, text, text, text, text) from public, anon, authenticated;
grant execute on function public._submit_contact(text, text, text, text, text) to service_role;

notify pgrst, 'reload schema';
