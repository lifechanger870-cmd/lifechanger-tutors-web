-- LifeChanger Tutors — WEBSITE CONTENT (Admin → Website Content: exam prep, packages, testimonials, announcements, FAQ)
-- Paste this whole file into Supabase → SQL Editor → New query, then click Run (and "Run query" on the warning).
-- Safe to run more than once.

-- Website Content: things the admin can change on the public website without a developer.
-- Exam preparation (exams, dates, subjects, photos) and their packages (subjects included, price),
-- testimonials, announcements (a strip at the top of the website) and FAQs.
-- Plain tables: a developer can also edit them directly in Supabase (Table Editor) or in code. Re-runnable.

create table if not exists public.site_exams (
  id uuid primary key default gen_random_uuid(),
  name text not null,                       -- e.g. JAMB / UTME
  audience text,                            -- e.g. University entry, SS3 candidates
  description text,
  image_url text,                           -- full URL or a website path like photos/lc-exam-hd.webp
  status text not null default 'open' check (status in ('open', 'coming_soon', 'closed')),
  registration_closes date,
  classes_start date,
  exam_starts date,
  exam_ends date,
  subjects text[] not null default '{}',    -- subjects offered for this exam
  sort_order int not null default 0,
  is_published boolean not null default true,
  updated_at timestamptz not null default now()
);

create table if not exists public.site_exam_packages (
  id uuid primary key default gen_random_uuid(),
  exam_id uuid not null references public.site_exams(id) on delete cascade,
  name text not null,                       -- e.g. JAMB Standard
  subjects text[] not null default '{}',    -- subjects included
  subjects_note text,                       -- e.g. Use of English + Mathematics + any 2 subjects
  features text[] not null default '{}',    -- what is included: mock exams, weekly classes…
  duration text,                            -- e.g. 12 weeks
  price_kobo int check (price_kobo is null or price_kobo >= 0),   -- empty = "price on request"
  price_note text,                          -- e.g. one-off payment
  is_featured boolean not null default false,
  sort_order int not null default 0,
  is_published boolean not null default true,
  updated_at timestamptz not null default now()
);
create index if not exists site_exam_packages_exam_idx on public.site_exam_packages (exam_id, sort_order);

create table if not exists public.site_testimonials (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  role text,                                -- e.g. Parent of an SS3 student · JAMB 2026, scored 289
  quote text not null,
  photo_url text,
  rating int check (rating between 1 and 5),
  sort_order int not null default 0,
  is_published boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.site_announcements (
  id uuid primary key default gen_random_uuid(),
  message text not null,
  link_text text,
  link_url text,
  tone text not null default 'info' check (tone in ('info', 'success', 'urgent')),
  starts_at timestamptz,
  ends_at timestamptz,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.site_faqs (
  id uuid primary key default gen_random_uuid(),
  question text not null,
  answer text not null,
  sort_order int not null default 0,
  is_published boolean not null default true,
  updated_at timestamptz not null default now()
);

-- Admins manage everything; everyone may read what is published.
do $$ declare t text; begin
  foreach t in array array['site_exams','site_exam_packages','site_testimonials','site_announcements','site_faqs'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists %I on public.%I', t || '_admin', t);
    execute format('create policy %I on public.%I for all to authenticated using (public.has_role(''admin'')) with check (public.has_role(''admin''))', t || '_admin', t);
    execute format('grant select on public.%I to anon, authenticated', t);
    execute format('grant insert, update, delete on public.%I to authenticated', t);
  end loop;
end $$;
drop policy if exists site_exams_public on public.site_exams;
create policy site_exams_public on public.site_exams for select using (is_published);
drop policy if exists site_exam_packages_public on public.site_exam_packages;
create policy site_exam_packages_public on public.site_exam_packages for select using (is_published);
drop policy if exists site_testimonials_public on public.site_testimonials;
create policy site_testimonials_public on public.site_testimonials for select using (is_published);
drop policy if exists site_faqs_public on public.site_faqs;
create policy site_faqs_public on public.site_faqs for select using (is_published);
drop policy if exists site_announcements_public on public.site_announcements;
create policy site_announcements_public on public.site_announcements for select
  using (is_active and (starts_at is null or starts_at <= now()) and (ends_at is null or ends_at > now()));

-- Admins can upload website pictures (exam photos, testimonial photos) into the public course-media bucket.
drop policy if exists course_media_admin_write on storage.objects;
create policy course_media_admin_write on storage.objects for insert to authenticated
  with check (bucket_id = 'course-media' and public.has_role('admin'));

-- Everything the public website shows, in one call.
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
    'faqs', coalesce((select jsonb_agg(jsonb_build_object('q', f.question, 'a', f.answer) order by f.sort_order, f.updated_at)
        from public.site_faqs f where f.is_published), '[]'::jsonb),
    'announcements', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'message', a.message, 'link_text', a.link_text, 'link_url', a.link_url, 'tone', a.tone)
        order by a.created_at desc) from public.site_announcements a
        where a.is_active and (a.starts_at is null or a.starts_at <= now()) and (a.ends_at is null or a.ends_at > now())), '[]'::jsonb)
  )
$$;
grant execute on function public.public_site_content() to anon, authenticated, service_role;

-- Starting content = what the website showed before, so nothing changes until the admin edits it.
insert into public.site_exams (name, audience, description, image_url, subjects, sort_order)
select * from (values
  ('WAEC', 'SS3 candidates', 'West African Senior School Certificate Examination — theory and objective practice in every core subject.', 'photos/lc-new-sss.webp', array['English Language','Mathematics','Physics','Chemistry','Biology','Further Mathematics','Agricultural Science','Economics','Government','Commerce','Financial Accounting','Geography','Literature in English','Civic Education','CRS','IRS']::text[], 0),
  ('NECO', 'SS3 candidates', 'Senior School Certificate Examination revision with past questions and timed papers.', 'photos/lc-new-neco.webp', array['English Language','Mathematics','Physics','Chemistry','Biology','Further Mathematics','Agricultural Science','Economics','Government','Commerce','Financial Accounting','Geography','Literature in English','Civic Education','CRS','IRS']::text[], 10),
  ('JAMB / UTME', 'University entry', 'Use of English plus three subjects in the exact CBT format, with full timed mocks.', 'photos/lc-new-jamb.webp', array['Use of English','Mathematics','Physics','Chemistry','Biology','Agricultural Science','Economics','Government','Commerce','Principles of Accounts','Geography','Literature in English','CRS','IRS']::text[], 20),
  ('BECE', 'JSS 3 candidates', 'Basic Education Certificate preparation across core junior secondary subjects.', 'photos/lc-new-bece.webp', array['English Studies','Mathematics','Basic Science','Basic Technology','Social Studies','Civic Education','Business Studies','Computer Studies','Agricultural Science','CRS','IRS']::text[], 30),
  ('Common Entrance', 'Primary 5–6', 'Mathematics, English, Verbal and Quantitative Reasoning for secondary school entry.', 'photos/lc-new-common-entrance.webp', array['Mathematics','English Language','Verbal Reasoning','Quantitative Reasoning','General Knowledge']::text[], 40),
  ('IJMB', 'Direct entry', 'Foundation-level coursework support for 200-level direct entry.', 'photos/lc-new-ijmb.webp', array['Biology','Chemistry','Physics','Mathematics','Economics','Government','Accounting','Literature in English']::text[], 50)
) v(name, audience, description, image_url, subjects, sort_order)
where not exists (select 1 from public.site_exams);

insert into public.site_exam_packages (exam_id, name, subjects, subjects_note, features, duration, sort_order, is_published)
select e.id, v.name, v.subjects, v.note, v.features, v.duration, v.sort_order, false
from (values
  ('JAMB / UTME', 'JAMB UTME Package', array['Use of English','Mathematics']::text[], 'Use of English + Mathematics + any 2 subjects for your course',
     array['Weekly classes','Full CBT mock exams in the real JAMB format','Past questions with explanations']::text[], '12 weeks', 0),
  ('WAEC', 'WAEC Full Package', array['English Language','Mathematics','Civic Education']::text[], 'English, Mathematics and Civic Education + 6 subjects of your choice (9 in total)',
     array['Theory and objective practice','Past questions with marking-scheme tips','Timed practice papers']::text[], '16 weeks', 0)
) v(exam, name, subjects, note, features, duration, sort_order)
join public.site_exams e on e.name = v.exam
where not exists (select 1 from public.site_exam_packages);

insert into public.site_faqs (question, answer, sort_order)
select * from (values
  ('What is the difference between online courses and private tutoring?', 'Online courses are recorded lessons, notes and quizzes you study at your own pace. Private tutoring is a live one-to-one lesson with a tutor, online or in person, booked and paid by the hour.', 0),
  ('How much does it cost?', 'Plans are ₦5,000 monthly, ₦10,000 per term (3 months) or ₦35,000 per year. Exam preparation packages and tutor hourly rates are priced separately.', 10),
  ('How do tutor payments work?', 'You pay LifeChanger Tutors through Paystack. The tutor is paid by the academy after the session is completed, which protects both families and tutors.', 20),
  ('Can a tutor come to my home?', 'Yes. In-person lessons are not limited to Jos: you can book a tutor anywhere in Nigeria or abroad, wherever a tutor near you offers physical lessons. Search by your city, choose "Physical" when booking and add the address or meeting point. Online lessons work from anywhere in the world.', 30),
  ('Can I register my child?', 'Yes. On the Register page choose “My child”, enter your details and your child’s, and pick a username for them. Each child gets their own student portal and their own payments, and you can register all your children with the same email. Your child logs in with the username on your phone, and you can log in the same way any time to see their lessons, CBT results and payments.', 40),
  ('Are your certificates official exam certificates?', 'No. Our certificates confirm course completion with LifeChanger Online Academy. Official results come only from WAEC, NECO, JAMB and other examination bodies.', 50)
) v(question, answer, sort_order)
where not exists (select 1 from public.site_faqs);

notify pgrst, 'reload schema';
