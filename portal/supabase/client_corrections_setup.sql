-- LifeChanger Tutors — CLIENT CORRECTIONS (achievements on the website + FAQ no longer limited to Jos)
-- Paste this whole file into Supabase → SQL Editor → New query, then click Run.
-- Safe to run more than once.

-- Client corrections (Dec 2026):
-- 1. Achievements: the big numbers in the "Our achievements and what families say" section, editable in
--    admin → Website content → Achievements. Starts with three true facts about the platform.
-- 2. The "Can a tutor come to my home?" FAQ no longer says lessons are only in Jos.
-- Re-runnable.

create table if not exists public.site_achievements (
  id uuid primary key default gen_random_uuid(),
  value text not null,                      -- the big text, e.g. 500+  or  P1 – 400L
  label text not null,                      -- the line under it
  sort_order int not null default 0,
  is_published boolean not null default true,
  created_at timestamptz not null default now()
);
alter table public.site_achievements enable row level security;
drop policy if exists site_achievements_admin on public.site_achievements;
create policy site_achievements_admin on public.site_achievements for all to authenticated
  using (public.has_role('admin')) with check (public.has_role('admin'));
drop policy if exists site_achievements_public on public.site_achievements;
create policy site_achievements_public on public.site_achievements for select using (is_published);
grant select on public.site_achievements to anon, authenticated;
grant insert, update, delete on public.site_achievements to authenticated;

insert into public.site_achievements (value, label, sort_order)
select * from (values
  ('P1 – 400L', 'Every class from Primary 1 to university, on one platform', 0),
  ('6', 'Exam bodies covered: WAEC, NECO, JAMB, BECE, Common Entrance and IJMB', 10),
  ('Anywhere', 'Online lessons worldwide, and in-person tutors near you', 20)
) v(value, label, sort_order)
where not exists (select 1 from public.site_achievements);

-- Everything the public website shows, in one call (now with achievements).
create or replace function public.public_site_content() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'exams', coalesce((select jsonb_agg(jsonb_build_object(
        'id', e.id, 'name', e.name, 'audience', e.audience, 'description', e.description, 'image_url', e.image_url,
        'status', e.status, 'registration_closes', e.registration_closes, 'classes_start', e.classes_start,
        'exam_starts', e.exam_starts, 'exam_ends', e.exam_ends, 'subjects', e.subjects,
        'packages', coalesce((select jsonb_agg(jsonb_build_object(
            'id', p.id, 'name', p.name, 'subjects', p.subjects, 'subjects_note', p.subjects_note, 'features', p.features,
            'duration', p.duration, 'price_kobo', p.price_kobo, 'price_note', p.price_note, 'is_featured', p.is_featured)
            order by p.sort_order, p.name) from public.site_exam_packages p where p.exam_id = e.id and p.is_published), '[]'::jsonb))
        order by e.sort_order, e.name) from public.site_exams e where e.is_published), '[]'::jsonb),
    'testimonials', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name, 'role', t.role, 'quote', t.quote, 'photo_url', t.photo_url, 'rating', t.rating)
        order by t.sort_order, t.created_at desc) from public.site_testimonials t where t.is_published), '[]'::jsonb),
    'achievements', coalesce((select jsonb_agg(jsonb_build_object('value', a.value, 'label', a.label) order by a.sort_order, a.created_at)
        from public.site_achievements a where a.is_published), '[]'::jsonb),
    'faqs', coalesce((select jsonb_agg(jsonb_build_object('q', f.question, 'a', f.answer) order by f.sort_order, f.updated_at)
        from public.site_faqs f where f.is_published), '[]'::jsonb),
    'announcements', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'message', a.message, 'link_text', a.link_text, 'link_url', a.link_url, 'tone', a.tone)
        order by a.created_at desc) from public.site_announcements a
        where a.is_active and (a.starts_at is null or a.starts_at <= now()) and (a.ends_at is null or a.ends_at > now())), '[]'::jsonb)
  )
$$;
grant execute on function public.public_site_content() to anon, authenticated, service_role;

update public.site_faqs set answer = $faq$Yes. In-person lessons are not limited to Jos: you can book a tutor anywhere in Nigeria or abroad, wherever a tutor near you offers physical lessons. Search by your city, choose "Physical" when booking and add the address or meeting point. Online lessons work from anywhere in the world.$faq$, updated_at = now()
 where question = 'Can a tutor come to my home?' and answer like '%parts of Jos%';

notify pgrst, 'reload schema';
