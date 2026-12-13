-- Go-live hardening: the scheduled jobs can be nudged by signed-in users only, not anonymous visitors. Re-runnable.
revoke execute on function public.run_booking_deadlines(), public.run_lesson_reminders() from public, anon;
grant execute on function public.run_booking_deadlines(), public.run_lesson_reminders() to authenticated, service_role;
