-- LifeChanger Tutors — BOOKS & MATERIALS (the Books page on the website + the Books tab in admin → Website content)
-- Paste this whole file into Supabase → SQL Editor → New query, then click Run.
-- Safe to run more than once. Run client_corrections_setup.sql first if you haven't.

-- Books & materials for sale: the "Books" page on the website, managed in admin → Website content → Books.
-- For now each book has an "Order" button that sends an order request to the academy through the contact form.
-- Online payment (Paystack) can be switched on later without changing this table.
-- Re-runnable.

create table if not exists public.site_books (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  author text,
  description text,
  cover_url text,
  format text not null default 'print' check (format in ('print', 'digital')),   -- printed book or digital download (PDF)
  level text,                               -- Primary, JSS, SSS, University, Exam prep, All levels
  subject text,
  price_kobo int check (price_kobo is null or price_kobo >= 0),               -- empty = "price on request"
  in_stock boolean not null default true,
  sort_order int not null default 0,
  is_published boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.site_books enable row level security;
drop policy if exists site_books_admin on public.site_books;
create policy site_books_admin on public.site_books for all to authenticated
  using (public.has_role('admin')) with check (public.has_role('admin'));
drop policy if exists site_books_public on public.site_books;
create policy site_books_public on public.site_books for select using (is_published);
grant select on public.site_books to anon, authenticated;
grant insert, update, delete on public.site_books to authenticated;

-- Everything the public website shows, in one call (now with books).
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
    'books', coalesce((select jsonb_agg(jsonb_build_object('id', b.id, 'title', b.title, 'author', b.author, 'description', b.description,
        'cover_url', b.cover_url, 'format', b.format, 'level', b.level, 'subject', b.subject, 'price_kobo', b.price_kobo, 'in_stock', b.in_stock)
        order by b.sort_order, b.title) from public.site_books b where b.is_published), '[]'::jsonb),
    'faqs', coalesce((select jsonb_agg(jsonb_build_object('q', f.question, 'a', f.answer) order by f.sort_order, f.updated_at)
        from public.site_faqs f where f.is_published), '[]'::jsonb),
    'announcements', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'message', a.message, 'link_text', a.link_text, 'link_url', a.link_url, 'tone', a.tone)
        order by a.created_at desc) from public.site_announcements a
        where a.is_active and (a.starts_at is null or a.starts_at <= now()) and (a.ends_at is null or a.ends_at > now())), '[]'::jsonb)
  )
$$;
grant execute on function public.public_site_content() to anon, authenticated, service_role;

notify pgrst, 'reload schema';
