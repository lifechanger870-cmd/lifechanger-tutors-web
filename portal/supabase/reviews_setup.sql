-- Paste this whole file into Supabase → SQL Editor → New query → Run (click Run query on the warning).

-- LifeChanger Tutors — students can always review a lesson once it has taken place.
-- Before, a review was only possible after the tutor clicked "Mark completed". Now:
--   • a student can rate a lesson as soon as its time has passed (rating a confirmed lesson completes it);
--   • lessons are completed automatically 12 hours after they end if nobody marked them (pg_cron, hourly);
--   • when a lesson is completed, the student is emailed a "How was your lesson? Rate it" link.
-- Safe to run more than once.

create or replace function public.review_booking(_booking uuid, _rating int, _comment text default null) returns void
language plpgsql security definer set search_path = public as $$
declare b public.tutor_bookings;
begin
  select * into b from public.tutor_bookings where id = _booking and student_id = auth.uid() for update;
  if b.id is null then raise exception 'Booking not found'; end if;
  if _rating not between 1 and 5 then raise exception 'Choose 1 to 5 stars'; end if;
  if b.status not in ('completed','confirmed','in_progress') or (b.status <> 'completed' and b.ends_at > now()) then
    raise exception 'You can rate a lesson once it has taken place';
  end if;
  -- save the review first, so completing the lesson below doesn't ask for a review that was just given
  insert into public.tutor_reviews (booking_id, tutor_id, student_id, rating, comment)
  values (b.id, b.tutor_id, b.student_id, _rating, nullif(trim(_comment), ''))
  on conflict (booking_id) do update set rating = excluded.rating, comment = excluded.comment, created_at = now();
  if b.status <> 'completed' then
    -- the lesson has taken place: the student's rating completes it
    update public.tutor_bookings set status = 'completed', completed_at = now(), updated_at = now() where id = b.id;
  end if;
end $$;

-- Lessons nobody marked: complete them 12 hours after they end.
create or replace function public._auto_complete_lessons() returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  with done as (
    update public.tutor_bookings set status = 'completed', completed_at = now(), updated_at = now()
    where status in ('confirmed','in_progress') and ends_at < now() - interval '12 hours'
    returning id
  ) select count(*) into n from done;
  return n;
end $$;
revoke execute on function public._auto_complete_lessons() from public, anon, authenticated;

do $$ begin
  create extension if not exists pg_cron;
  perform cron.unschedule(jobid) from cron.job where jobname = 'lct-auto-complete-lessons';
  perform cron.schedule('lct-auto-complete-lessons', '17 * * * *', 'select public._auto_complete_lessons()');
exception when others then
  raise notice 'pg_cron not available: lessons are completed by the tutor, the admin, or the student''s rating';
end $$;

-- Ask the student for a review when a lesson is completed.
create or replace function public._email_review_request() returns trigger
language plpgsql security definer set search_path = public as $$
declare _email text; _name text;
begin
  if new.status = 'completed' and old.status is distinct from 'completed'
     and not exists (select 1 from public.tutor_reviews r where r.booking_id = new.id) then
    select u.email, coalesce(nullif(p.full_name, ''), 'there') into _email, _name
      from auth.users u left join public.profiles p on p.id = u.id where u.id = new.student_id;
    perform public._queue_email(_email, _name, 'student_review_request',
      jsonb_build_object('student', _name, 'tutor', new.tutor_name, 'subject', new.subject, 'when', public._lagos_time(new.starts_at)),
      'review:' || new.id);
  end if;
  return null;
end $$;
drop trigger if exists tutor_bookings_review_email on public.tutor_bookings;
create trigger tutor_bookings_review_email after update of status on public.tutor_bookings
  for each row execute function public._email_review_request();

notify pgrst, 'reload schema';
