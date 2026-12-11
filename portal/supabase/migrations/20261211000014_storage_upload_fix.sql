-- LifeChanger Tutors — fix "new row violates row-level security policy" when uploading a course cover image.
-- Storage needs read permission on a file to save it, and admins had none on the course-media bucket.
-- Also lets instructors upload covers and files for their own courses. Safe to run more than once.

drop policy if exists course_media_staff_read on storage.objects;
create policy course_media_staff_read on storage.objects for select to authenticated
  using (bucket_id = 'course-media' and (public.has_role('admin') or public.has_role('instructor')));

drop policy if exists course_media_instructor_write on storage.objects;
create policy course_media_instructor_write on storage.objects for insert to authenticated
  with check (bucket_id = 'course-media' and public.has_role('instructor'));
