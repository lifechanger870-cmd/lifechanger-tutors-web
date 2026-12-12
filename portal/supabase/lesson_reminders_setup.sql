-- LifeChanger Tutors — LESSON REMINDERS (24 hours and 1 hour before each confirmed lesson)
-- Paste this whole file into Supabase → SQL Editor → New query, then click Run (and "Run query" on the warning).
-- Safe to run more than once.

-- Lesson reminders: the student (or their parent, for a child's account) and the tutor get an email and a
-- notification 24 hours and 1 hour before every confirmed lesson. Runs every 5 minutes; re-runnable.

alter table public.tutor_bookings
  add column if not exists reminded_24h_at timestamptz,
  add column if not exists reminded_1h_at timestamptz;

create or replace function public.run_lesson_reminders() returns int
language plpgsql security definer set search_path = public as $$
declare b record; n int := 0; _win text; _d jsonb; _s_email text; _s_name text; _t_email text; _hours numeric;
begin
  for b in
    select * from public.tutor_bookings
    where status = 'confirmed' and starts_at > now()
      and ((reminded_1h_at is null and starts_at <= now() + interval '65 minutes')
        or (reminded_24h_at is null and starts_at <= now() + interval '24 hours'))
    order by starts_at
    for update skip locked
  loop
    -- inside the last hour only the 1-hour reminder goes out (never two emails at once)
    _win := case when b.starts_at <= now() + interval '65 minutes' then '1h' else '24h' end;
    select u.email, coalesce(nullif(p.full_name, ''), 'there') into _s_email, _s_name
      from auth.users u left join public.profiles p on p.id = u.id where u.id = b.student_id;
    select email into _t_email from auth.users where id = b.tutor_id;
    _hours := round(extract(epoch from (b.ends_at - b.starts_at)) / 3600.0, 1);
    _d := jsonb_build_object('window', _win, 'student', _s_name, 'tutor', b.tutor_name, 'subject', b.subject, 'level', b.level,
            'when', public._lagos_time(b.starts_at), 'hours', _hours, 'mode', b.mode, 'meeting_link', b.meeting_link,
            'location', b.location_text, 'code', upper(left(b.id::text, 8)));
    perform public._queue_email(_s_email, _s_name, 'lesson_reminder', _d || jsonb_build_object('to', 'student'), 'remind-' || _win || ':' || b.id || ':' || extract(epoch from b.starts_at)::bigint || ':s');
    perform public._queue_email(_t_email, b.tutor_name, 'lesson_reminder', _d || jsonb_build_object('to', 'tutor'), 'remind-' || _win || ':' || b.id || ':' || extract(epoch from b.starts_at)::bigint || ':t');
    insert into public.notifications (user_id, kind, title, body, link) values
      (b.student_id, 'booking', case when _win = '1h' then 'Your lesson starts in 1 hour' else 'Lesson tomorrow' end,
       b.subject || ' with ' || b.tutor_name || ', ' || public._lagos_time(b.starts_at) || '.', '/student/bookings'),
      (b.tutor_id, 'booking', case when _win = '1h' then 'Your lesson starts in 1 hour' else 'Lesson tomorrow' end,
       b.subject || ' with ' || _s_name || ', ' || public._lagos_time(b.starts_at) || '.', '/tutor/sessions');
    if _win = '1h' then
      update public.tutor_bookings set reminded_1h_at = now(), reminded_24h_at = coalesce(reminded_24h_at, now()) where id = b.id;
    else
      update public.tutor_bookings set reminded_24h_at = now() where id = b.id;
    end if;
    n := n + 1;
  end loop;
  return n;
end $$;
grant execute on function public.run_lesson_reminders() to authenticated;

-- A lesson moved to a new time gets fresh reminders.
create or replace function public._reset_lesson_reminders() returns trigger
language plpgsql as $$
begin
  if new.starts_at is distinct from old.starts_at then
    new.reminded_24h_at := null; new.reminded_1h_at := null;
  end if;
  return new;
end $$;
drop trigger if exists tutor_bookings_reset_reminders on public.tutor_bookings;
create trigger tutor_bookings_reset_reminders before update of starts_at on public.tutor_bookings
  for each row execute function public._reset_lesson_reminders();

do $$ begin
  create extension if not exists pg_cron;
  perform cron.unschedule(jobid) from cron.job where jobname = 'lct-lesson-reminders';
  perform cron.schedule('lct-lesson-reminders', '*/5 * * * *', 'select public.run_lesson_reminders()');
exception when others then
  raise notice 'pg_cron not available: reminders go out whenever booking pages are opened';
end $$;

notify pgrst, 'reload schema';
