-- LifeChanger Tutors — GO-LIVE CLEAN-UP
-- Run this ONCE, just before switching Paystack to live keys. It removes everything created while testing,
-- so real students start with clean records and the admin money totals start from ₦0.
--
-- It DELETES:  all payments and receipts, purchases, course/plan access, tutor bookings, reviews, payouts,
--              student credits, lesson progress, CBT attempts, certificates, notifications, queued emails,
--              contact-form messages and the admin activity log.
-- It KEEPS:    every account and login, admins, tutors and their profiles, availability, CVs and bank details,
--              tutor applications, your courses, lessons, materials, CBT tests and questions, plans and settings.
--
-- Optional (switch at the top of the block):
--   remove_demo_courses — deletes the 3 sample courses that came with the setup (SS2 Physics: Mechanics & Motion,
--                         SS2 Mathematics, JAMB Use of English) and the sample "JAMB Mathematics Practice Test 1".
--
-- Test ACCOUNTS are not deleted here: remove them in Supabase → Authentication → Users (tick them → Delete),
-- so you can see exactly which ones go. Keep your own admin login!
--
-- Paste into Supabase → SQL Editor → New query → Run (then "Run query" on the warning).
-- Everything happens in one go: if anything fails, nothing is deleted.

do $$
declare
  remove_demo_courses boolean := true;   -- change to false to keep the 3 sample courses
begin
  delete from public.student_credits;
  delete from public.tutor_reviews;
  delete from public.tutor_bookings;
  delete from public.tutor_payouts;
  delete from public.access_entitlements;
  delete from public.payment_transactions;
  delete from public.purchases;
  delete from public.examination_attempts;        -- answers go with them
  delete from public.lesson_progress;
  delete from public.certificates;
  delete from public.notifications;
  delete from public.email_outbox;
  delete from public.contact_messages;
  delete from public.audit_logs;
  update public.tutor_profiles set rating_avg = 0, rating_count = 0, missed_requests = 0;

  if remove_demo_courses then
    delete from public.examinations where title = 'JAMB Mathematics Practice Test 1'
       or course_id in (select id from public.courses where title in ('SS2 Physics: Mechanics & Motion', 'SS2 Mathematics', 'JAMB Use of English'));
    delete from public.courses where title in ('SS2 Physics: Mechanics & Motion', 'SS2 Mathematics', 'JAMB Use of English');
  end if;
end $$;

-- Security tidy-up: only signed-in users can nudge the scheduled jobs.
revoke execute on function public.run_booking_deadlines(), public.run_lesson_reminders() from public, anon;
grant execute on function public.run_booking_deadlines(), public.run_lesson_reminders() to authenticated, service_role;

-- What is left (should be 0 for everything except your content):
select
  (select count(*) from public.payment_transactions) as payments,
  (select count(*) from public.tutor_bookings)       as bookings,
  (select count(*) from public.access_entitlements)  as course_access,
  (select count(*) from public.certificates)         as certificates,
  (select count(*) from public.courses)              as courses_kept,
  (select count(*) from public.examinations)         as cbt_tests_kept,
  (select count(*) from public.tutor_profiles)       as tutors_kept,
  (select count(*) from auth.users)                  as accounts_kept;
