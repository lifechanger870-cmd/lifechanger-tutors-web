-- LifeChanger Tutors — admin dashboard setup.
-- Paste this whole file into Supabase → SQL Editor → New query → Run. Safe to run more than once.
-- Needs setup_all.sql to have been run first.

-- LifeChanger Tutors — Admin dashboard: write access for administrators, audit log, admin functions.
-- Every admin function checks has_role('admin') itself and writes an audit_logs row.

-- ───────────────────────── Audit log ─────────────────────────
create table if not exists public.audit_logs (
  id bigint generated always as identity primary key,
  actor_id uuid references auth.users(id),
  action text not null,
  target_type text,
  target_id text,
  details jsonb not null default '{}',
  created_at timestamptz not null default now()
);
create index if not exists audit_logs_created_idx on public.audit_logs(created_at desc);
alter table public.audit_logs enable row level security;
drop policy if exists audit_admin_read on public.audit_logs;
create policy audit_admin_read on public.audit_logs for select to authenticated using (public.has_role('admin'));

create or replace function public._audit(_action text, _type text, _id text, _details jsonb default '{}')
returns void language sql security definer set search_path = public as $$
  insert into public.audit_logs (actor_id, action, target_type, target_id, details) values (auth.uid(), _action, _type, _id, _details)
$$;
revoke execute on function public._audit(text,text,text,jsonb) from public, anon, authenticated;

create or replace function public._require_admin() returns void language plpgsql stable security definer set search_path = public as $$
begin
  if not public.has_role('admin') then raise exception 'Administrators only'; end if;
end $$;
revoke execute on function public._require_admin() from public, anon;

-- ───────────────────────── Admins can manage content ─────────────────────────
do $$
declare t text;
begin
  foreach t in array array['programmes','classes','departments','subjects','courses','course_modules','lessons','lesson_media',
                           'learning_materials','subscription_plans','course_packages','course_package_items',
                           'examinations','questions','question_options'] loop
    execute format('drop policy if exists %I on public.%I', t || '_admin_write', t);
    execute format('create policy %I on public.%I for all to authenticated using (public.has_role(''admin'')) with check (public.has_role(''admin''))',
                   t || '_admin_write', t);
  end loop;
end $$;

-- Admins may send notifications to anyone.
drop policy if exists notifications_admin_insert on public.notifications;
create policy notifications_admin_insert on public.notifications for insert to authenticated with check (public.has_role('admin'));
drop policy if exists notifications_admin_read on public.notifications;
create policy notifications_admin_read on public.notifications for select to authenticated using (public.has_role('admin'));

-- Uploads: admins put lesson files in the private bucket, course images in a public one.
insert into storage.buckets (id, name, public) values ('course-media','course-media', true) on conflict (id) do nothing;
drop policy if exists materials_admin_write on storage.objects;
create policy materials_admin_write on storage.objects for insert to authenticated
  with check (bucket_id in ('learning-materials','course-media') and public.has_role('admin'));
drop policy if exists materials_admin_update on storage.objects;
create policy materials_admin_update on storage.objects for update to authenticated
  using (bucket_id in ('learning-materials','course-media') and public.has_role('admin'));
drop policy if exists materials_admin_delete on storage.objects;
create policy materials_admin_delete on storage.objects for delete to authenticated
  using (bucket_id in ('learning-materials','course-media') and public.has_role('admin'));
drop policy if exists materials_admin_read on storage.objects;
create policy materials_admin_read on storage.objects for select to authenticated
  using (bucket_id = 'learning-materials' and public.has_role('admin'));

-- ───────────────────────── Overview ─────────────────────────
create or replace function public.admin_overview() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform public._require_admin();
  return jsonb_build_object(
    'students', (select count(*) from public.user_roles where role = 'student'),
    'parents', (select count(*) from public.user_roles where role = 'parent'),
    'tutors', (select count(*) from public.user_roles where role = 'tutor'),
    'new_students_30d', (select count(*) from public.profiles p join public.user_roles r on r.user_id = p.id and r.role = 'student' where p.created_at > now() - interval '30 days'),
    'courses_published', (select count(*) from public.courses where is_published),
    'courses_draft', (select count(*) from public.courses where not is_published),
    'lessons', (select count(*) from public.lessons),
    'active_entitlements', (select count(*) from public.access_entitlements where status = 'active' and starts_at <= now() and (expires_at is null or expires_at > now())),
    'students_with_access', (select count(distinct user_id) from public.access_entitlements where status = 'active' and starts_at <= now() and (expires_at is null or expires_at > now())),
    'expiring_7d', (select count(*) from public.access_entitlements where status = 'active' and expires_at between now() and now() + interval '7 days'),
    'revenue_total_kobo', coalesce((select sum(amount_kobo) from public.payment_transactions where status = 'success'), 0),
    'revenue_30d_kobo', coalesce((select sum(amount_kobo) from public.payment_transactions where status = 'success' and coalesce(paid_at, created_at) > now() - interval '30 days'), 0),
    'tutoring_revenue_kobo', coalesce((select sum(amount_kobo) from public.payment_transactions where status = 'success' and purpose = 'tutoring'), 0),
    'cbt_attempts', (select count(*) from public.examination_attempts where status = 'submitted'),
    'cbt_avg_score', (select round(avg(score_percent)) from public.examination_attempts where status = 'submitted'),
    'exams_published', (select count(*) from public.examinations where is_published),
    'bookings_upcoming', (select count(*) from public.tutor_bookings where starts_at > now() and status in ('confirmed','pending_tutor_confirmation')),
    'bookings_completed', (select count(*) from public.tutor_bookings where status = 'completed'),
    'certificates', (select count(*) from public.certificates)
  );
end $$;

create or replace function public.admin_monthly(_months int default 6)
returns table (month date, registrations int, revenue_kobo bigint, enrolments int)
language plpgsql stable security definer set search_path = public as $$
begin
  perform public._require_admin();
  return query
  with m as (select generate_series(date_trunc('month', now()) - make_interval(months => greatest(_months,1) - 1), date_trunc('month', now()), interval '1 month')::date as month)
  select m.month,
    (select count(*)::int from public.profiles p where date_trunc('month', p.created_at)::date = m.month),
    (select coalesce(sum(t.amount_kobo),0)::bigint from public.payment_transactions t where t.status = 'success' and date_trunc('month', coalesce(t.paid_at, t.created_at))::date = m.month),
    (select count(*)::int from public.access_entitlements e where date_trunc('month', e.created_at)::date = m.month)
  from m order by m.month;
end $$;

create or replace function public.admin_popular_courses(_limit int default 6)
returns table (course_id uuid, title text, students int, lessons_completed int)
language plpgsql stable security definer set search_path = public as $$
begin
  perform public._require_admin();
  return query
  select c.id, c.title,
    (select count(distinct p.user_id)::int from public.lesson_progress p where p.course_id = c.id),
    (select count(*)::int from public.lesson_progress p where p.course_id = c.id and p.completed_at is not null)
  from public.courses c
  order by 3 desc, c.title limit _limit;
end $$;

-- ───────────────────────── Students ─────────────────────────
create or replace function public.admin_list_users(_search text default '', _role public.app_role default null, _limit int default 50, _offset int default 0)
returns table (id uuid, full_name text, email text, phone text, education_level text, class_name text, roles public.app_role[],
               created_at timestamptz, active_access int, last_active timestamptz, total_count bigint)
language plpgsql stable security definer set search_path = public as $$
begin
  perform public._require_admin();
  return query
  with base as (
    select p.*, array(select r.role from public.user_roles r where r.user_id = p.id order by r.role) as rs
    from public.profiles p
    where (_search = '' or p.full_name ilike '%' || _search || '%' or p.email ilike '%' || _search || '%' or coalesce(p.phone,'') ilike '%' || _search || '%')
  )
  select b.id, b.full_name, b.email, b.phone, b.education_level, b.class_name, b.rs, b.created_at,
    (select count(*)::int from public.access_entitlements e where e.user_id = b.id and e.status = 'active' and e.starts_at <= now() and (e.expires_at is null or e.expires_at > now())),
    (select max(lp.updated_at) from public.lesson_progress lp where lp.user_id = b.id),
    count(*) over ()
  from base b
  where _role is null or _role = any(b.rs)
  order by b.created_at desc
  limit least(_limit, 200) offset _offset;
end $$;

create or replace function public.admin_user_detail(_user uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform public._require_admin();
  return jsonb_build_object(
    'profile', (select to_jsonb(p) from public.profiles p where p.id = _user),
    'roles', (select coalesce(jsonb_agg(role), '[]') from public.user_roles where user_id = _user),
    'entitlements', (select coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'label', e.label, 'scope', e.scope, 'course_id', e.course_id,
        'course_title', c.title, 'starts_at', e.starts_at, 'expires_at', e.expires_at, 'status', e.status, 'created_at', e.created_at,
        'granted_by_admin', e.granted_by is not null) order by e.created_at desc), '[]')
      from public.access_entitlements e left join public.courses c on c.id = e.course_id where e.user_id = _user),
    'payments', (select coalesce(jsonb_agg(to_jsonb(t) order by t.created_at desc), '[]') from public.payment_transactions t where t.user_id = _user),
    'progress', (select coalesce(jsonb_agg(jsonb_build_object('course_title', c.title,
        'completed', (select count(*) from public.lesson_progress p where p.user_id = _user and p.course_id = c.id and p.completed_at is not null),
        'total', (select count(*) from public.lessons l where l.course_id = c.id),
        'last', (select max(p.updated_at) from public.lesson_progress p where p.user_id = _user and p.course_id = c.id))), '[]')
      from public.courses c where exists (select 1 from public.lesson_progress p where p.user_id = _user and p.course_id = c.id)),
    'attempts', (select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'title', x.title, 'score_percent', a.score_percent,
        'submitted_at', a.submitted_at, 'status', a.status) order by a.started_at desc), '[]')
      from public.examination_attempts a join public.examinations x on x.id = a.examination_id where a.user_id = _user)
  );
end $$;

-- ───────────────────────── Access ─────────────────────────
-- Grant access by hand. _days null = lifetime. Scope 'all_courses' for a plan, 'course' for one course.
create or replace function public.admin_grant_access(_user uuid, _scope public.entitlement_scope, _course uuid, _plan uuid,
                                                     _days int, _label text, _note text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare _id uuid; _lbl text;
begin
  perform public._require_admin();
  if not exists (select 1 from auth.users where id = _user) then raise exception 'User not found'; end if;
  if _scope = 'course' and _course is null then raise exception 'Choose a course'; end if;
  if _days is not null and _days <= 0 then raise exception 'Days must be more than 0'; end if;
  _lbl := coalesce(nullif(trim(_label), ''),
    case when _scope = 'course' then (select title from public.courses where id = _course) else coalesce((select name from public.subscription_plans where id = _plan), 'All courses') end);
  insert into public.access_entitlements (user_id, scope, course_id, plan_id, label, expires_at, granted_by)
  values (_user, _scope, case when _scope = 'course' then _course end, _plan, _lbl,
          case when _days is null then null else now() + make_interval(days => _days) end, auth.uid())
  returning id into _id;
  insert into public.notifications (user_id, kind, title, body, link)
  values (_user, 'payment', 'Access granted: ' || _lbl,
          case when _days is null then 'You now have lifetime access.' else 'Your access runs for ' || _days || ' days.' end, '/student/subscriptions');
  perform public._audit('grant_access', 'entitlement', _id::text, jsonb_build_object('user', _user, 'label', _lbl, 'days', _days, 'note', _note));
  return _id;
end $$;

create or replace function public.admin_update_access(_entitlement uuid, _action text, _days int default null)
returns void language plpgsql security definer set search_path = public as $$
declare e public.access_entitlements;
begin
  perform public._require_admin();
  select * into e from public.access_entitlements where id = _entitlement for update;
  if e.id is null then raise exception 'Access record not found'; end if;
  if _action = 'extend' then
    if _days is null or _days <= 0 then raise exception 'Enter how many days to add'; end if;
    update public.access_entitlements
      set expires_at = case when expires_at is null then null else greatest(expires_at, now()) + make_interval(days => _days) end, status = 'active'
      where id = _entitlement;
  elsif _action = 'suspend' then update public.access_entitlements set status = 'suspended' where id = _entitlement;
  elsif _action = 'reactivate' then update public.access_entitlements set status = 'active' where id = _entitlement;
  elsif _action = 'revoke' then update public.access_entitlements set status = 'revoked' where id = _entitlement;
  else raise exception 'Unknown action %', _action;
  end if;
  perform public._audit(_action || '_access', 'entitlement', _entitlement::text, jsonb_build_object('user', e.user_id, 'label', e.label, 'days', _days));
end $$;

-- Record a payment made outside the portal (a Paystack payment link, a bank transfer) and unlock access in one step.
-- Safe to run twice with the same reference: the second call is refused.
create or replace function public.admin_record_payment(_email text, _plan uuid, _course uuid, _amount_kobo int, _reference text,
                                                       _channel text default 'paystack_link', _paid_at timestamptz default now(),
                                                       _days int default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare _user uuid; _purchase uuid; _plan_row public.subscription_plans; _course_row public.courses; _d int; _lbl text; _ent uuid;
begin
  perform public._require_admin();
  select id into _user from auth.users where lower(email) = lower(trim(_email));
  if _user is null then raise exception 'No account uses %. Ask the student to register with the email they paid with.', _email; end if;
  if coalesce(trim(_reference), '') = '' then raise exception 'Enter the payment reference from Paystack'; end if;
  if exists (select 1 from public.payment_transactions where reference = trim(_reference)) then
    raise exception 'Reference % has already been recorded', trim(_reference);
  end if;
  if _amount_kobo is null or _amount_kobo <= 0 then raise exception 'Enter the amount paid'; end if;
  if (_plan is null) = (_course is null) then raise exception 'Choose either a plan or a course'; end if;

  if _plan is not null then
    select * into _plan_row from public.subscription_plans where id = _plan;
    _d := coalesce(_days, _plan_row.duration_days); _lbl := _plan_row.name || ' plan';
  else
    select * into _course_row from public.courses where id = _course;
    _d := coalesce(_days, _course_row.access_days); _lbl := _course_row.title;
  end if;

  insert into public.purchases (user_id, kind, course_id, plan_id, amount_kobo, status, paystack_reference, paid_at)
  values (_user, case when _plan is not null then 'plan' else 'course' end::public.purchase_kind, _course, _plan, _amount_kobo, 'paid', trim(_reference), _paid_at)
  returning id into _purchase;
  insert into public.payment_transactions (user_id, purchase_id, reference, amount_kobo, status, channel, purpose, paid_at)
  values (_user, _purchase, trim(_reference), _amount_kobo, 'success', _channel, case when _plan is not null then 'plan' else 'course' end, _paid_at);
  insert into public.access_entitlements (user_id, scope, course_id, plan_id, label, starts_at, expires_at, source_purchase_id, granted_by)
  values (_user, case when _plan is not null then 'all_courses' else 'course' end::public.entitlement_scope, _course, _plan,
          _lbl || case when _d is null then ' — lifetime' else ' — ' || _d || ' days' end, now(),
          case when _d is null then null else now() + make_interval(days => _d) end, _purchase, auth.uid())
  returning id into _ent;
  insert into public.notifications (user_id, kind, title, body, link)
  values (_user, 'payment', 'Payment received',
          '₦' || to_char(_amount_kobo / 100, 'FM999,999,999') || ' for ' || _lbl || '. ' ||
          case when _d is null then 'Lifetime access.' else 'Access runs for ' || _d || ' days.' end, '/student/subscriptions');
  perform public._audit('record_payment', 'purchase', _purchase::text,
    jsonb_build_object('email', _email, 'reference', trim(_reference), 'amount_kobo', _amount_kobo, 'label', _lbl, 'days', _d));
  return _ent;
end $$;

create or replace function public.admin_list_payments(_search text default '', _limit int default 100)
returns table (id uuid, reference text, amount_kobo int, status text, channel text, purpose text, paid_at timestamptz,
               created_at timestamptz, user_id uuid, full_name text, email text)
language plpgsql stable security definer set search_path = public as $$
begin
  perform public._require_admin();
  return query
  select t.id, t.reference, t.amount_kobo, t.status, t.channel, t.purpose, t.paid_at, t.created_at, t.user_id, p.full_name, p.email
  from public.payment_transactions t left join public.profiles p on p.id = t.user_id
  where _search = '' or t.reference ilike '%' || _search || '%' or p.email ilike '%' || _search || '%' or p.full_name ilike '%' || _search || '%'
  order by coalesce(t.paid_at, t.created_at) desc limit least(_limit, 500);
end $$;

-- ───────────────────────── Roles ─────────────────────────
create or replace function public.admin_set_role(_user uuid, _role public.app_role, _on boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public._require_admin();
  if not _on and _user = auth.uid() and _role = 'admin' then raise exception 'You cannot remove your own admin role'; end if;
  if _on then insert into public.user_roles (user_id, role) values (_user, _role) on conflict do nothing;
  else delete from public.user_roles where user_id = _user and role = _role; end if;
  perform public._audit(case when _on then 'add_role' else 'remove_role' end, 'user', _user::text, jsonb_build_object('role', _role));
end $$;

create or replace function public.admin_audit_log(_limit int default 100)
returns table (id bigint, created_at timestamptz, actor text, action text, target_type text, target_id text, details jsonb)
language plpgsql stable security definer set search_path = public as $$
begin
  perform public._require_admin();
  return query select a.id, a.created_at, coalesce(p.full_name, p.email, 'system'), a.action, a.target_type, a.target_id, a.details
  from public.audit_logs a left join public.profiles p on p.id = a.actor_id order by a.created_at desc limit least(_limit, 500);
end $$;

-- Exams: admins read the full question bank (answers included) for editing.
create or replace function public.admin_exam_questions(_exam uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform public._require_admin();
  return coalesce((select jsonb_agg(jsonb_build_object('id', q.id, 'body', q.body, 'explanation', q.explanation, 'position', q.position,
      'options', (select jsonb_agg(jsonb_build_object('id', o.id, 'label', o.label, 'body', o.body, 'is_correct', o.is_correct) order by o.label)
                  from public.question_options o where o.question_id = q.id)) order by q.position)
    from public.questions q where q.examination_id = _exam), '[]');
end $$;

-- Save one question with its options in one call (insert when _question is null).
create or replace function public.admin_save_question(_exam uuid, _question uuid, _body text, _explanation text, _options jsonb, _correct text)
returns uuid language plpgsql security definer set search_path = public as $$
declare _id uuid; o jsonb;
begin
  perform public._require_admin();
  if coalesce(trim(_body), '') = '' then raise exception 'Write the question'; end if;
  if jsonb_array_length(_options) < 2 then raise exception 'Give at least two options'; end if;
  if not exists (select 1 from jsonb_array_elements(_options) x where x->>'label' = _correct and coalesce(trim(x->>'body'), '') <> '') then
    raise exception 'Choose which option is correct';
  end if;
  if _question is null then
    insert into public.questions (examination_id, body, explanation, position)
    values (_exam, trim(_body), nullif(trim(_explanation), ''), coalesce((select max(position) + 1 from public.questions where examination_id = _exam), 1))
    returning id into _id;
  else
    update public.questions set body = trim(_body), explanation = nullif(trim(_explanation), '') where id = _question and examination_id = _exam returning id into _id;
    if _id is null then raise exception 'Question not found'; end if;
    delete from public.question_options where question_id = _id;
  end if;
  for o in select * from jsonb_array_elements(_options) loop
    if coalesce(trim(o->>'body'), '') <> '' then
      insert into public.question_options (question_id, label, body, is_correct) values (_id, o->>'label', trim(o->>'body'), o->>'label' = _correct);
    end if;
  end loop;
  return _id;
end $$;

grant execute on function public.admin_overview(), public.admin_monthly(int), public.admin_popular_courses(int),
  public.admin_list_users(text, public.app_role, int, int), public.admin_user_detail(uuid),
  public.admin_grant_access(uuid, public.entitlement_scope, uuid, uuid, int, text, text), public.admin_update_access(uuid, text, int),
  public.admin_record_payment(text, uuid, uuid, int, text, text, timestamptz, int), public.admin_list_payments(text, int),
  public.admin_set_role(uuid, public.app_role, boolean), public.admin_audit_log(int),
  public.admin_exam_questions(uuid), public.admin_save_question(uuid, uuid, text, text, jsonb, text) to authenticated;

-- ───────────────────────── Making the first administrator ─────────────────────────
-- Run once in the SQL editor after the person has signed up (change the email):
--   insert into public.user_roles (user_id, role)
--   select id, 'admin' from auth.users where email = 'admin@example.com' on conflict do nothing;

-- ───────────────────────── Make yourself an administrator ─────────────────────────
-- Change the email below to the email you signed up with on the portal, then run.
insert into public.user_roles (user_id, role)
select id, 'admin' from auth.users where lower(email) = lower('CHANGE-ME@example.com')
on conflict do nothing;

notify pgrst, 'reload schema';
