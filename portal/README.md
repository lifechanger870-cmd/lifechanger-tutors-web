# LifeChanger Tutors — Student Portal & Admin Dashboard

React + TypeScript + Tailwind + Supabase. This package contains the **student dashboard** and the
database it needs: accounts and roles, the academic catalogue, per-purchase access entitlements,
lesson progress, CBT exams with server-side marking, tutor bookings (read side), payments (read side),
notifications and certificates — all protected by Row Level Security.

## 0. How the site is laid out

- `public/index.html` is the public landing page, served at `/`. It is plain HTML: edit it directly.
- `app.html` + `src/` is the React portal, served at `/login`, `/register`, `/student/*`, `/admin/*`, `/instructor/*` and `/tutor/*`
  (`vercel.json` rewrites those paths to `app.html`; `vite.config.ts` does the same in `npm run dev`).
- The landing page's Log in / Register buttons go to `/login` and `/register`.

## 1. Set up Supabase

1. Create a project at supabase.com (choose a region close to Nigeria, e.g. `eu-west`).
2. **Authentication → URL configuration:** set *Site URL* to where the portal runs
   (`http://localhost:5173` while developing, later `https://app.lifechangertutors.com`).
3. Run the database files **in this order** (SQL editor, or `supabase db push` with the CLI):
   - `supabase/migrations/20261204000001_core.sql`
   - `supabase/migrations/20261204000002_cbt.sql`
   - `supabase/migrations/20261207000003_admin.sql`
   - `supabase/migrations/20261207000004_super_admin.sql`
   - `supabase/migrations/20261208000005_instructors.sql`
   - `supabase/migrations/20261208000006_marketplace.sql`
   - `supabase/migrations/20261208000007_tutor_cv.sql`
   - `supabase/migrations/20261208000008_tutor_applications.sql`
   - `supabase/migrations/20261211000009_paystack.sql`
   - `supabase/migrations/20261211000010_tutor_payouts.sql`
   - `supabase/migrations/20261211000011_email_outbox.sql`
   - `supabase/migrations/20261211000012_remove_tutor.sql`
   - `supabase/migrations/20261211000013_contact_messages.sql`
   - `supabase/migrations/20261211000014_storage_upload_fix.sql`
   - `supabase/migrations/20261211000015_reviews_after_lessons.sql`
   - `supabase/migrations/20261211000016_booking_safeguards.sql`
   - `supabase/migrations/20261212000017_family_accounts.sql` — parents register children; each child logs in with a username
   - `supabase/migrations/20261212000018_lesson_reminders.sql` — reminders 24 hours and 1 hour before each lesson
   - `supabase/migrations/20261212000019_certificates.sql` — certificates issued on completion, PDF download, public check at /verify
   - `supabase/migrations/20261213000020_golive_hardening.sql` — only signed-in users can nudge scheduled jobs
   - `supabase/migrations/20261213000021_website_content.sql` — Admin → Website Content: exams, packages, testimonials, announcements, FAQ (tables `site_*`, editable in Supabase too)
   - `supabase/migrations/20261213000022_tutor_listing.sql` — admin “Show on website” switch; tutors’ name/photo/bio changes wait for approval
   - `supabase/seed.sql` — programmes, classes, subjects, the three plans, plus **demo** courses,
     lessons and a 10-question JAMB Maths practice test so you can try everything.
4. Optional, development only: sign up a test student in the app, put its email into
   `supabase/dev/demo_student_data.sql` and run it. It adds two independent entitlements
   (Physics ending in 5 days, English for 120 days), some progress, a booking, payments and notifications.

   The quick way: paste `supabase/setup_all.sql` (everything above in one file) into the SQL editor and Run.
   A database set up before the admin dashboard existed only needs `supabase/admin_setup.sql`
   (safe to run more than once).
5. **Make the first administrator:** sign up on the portal, then in the SQL editor run
   (with your email):
   ```sql
   insert into public.user_roles (user_id, role)
   select id, 'admin' from auth.users where lower(email) = lower('you@example.com')
   on conflict do nothing;
   ```
   Sign out and back in; you land on `/admin`. Further admins can be made from *Students → Make admin*.

## Admin dashboard (`/admin`)

- **Overview** — students, active access, revenue, expiring access, CBT activity, monthly charts.
- **Students & Parents** — search everyone; open a person to grant a plan or a course, extend,
  suspend, restore or revoke access, see progress, CBT results and payments, or make them an admin.
- **Payments → Record a payment** — for Paystack-link, transfer or cash payments: enter the student's
  email, what they paid for, amount and reference. It logs the payment and unlocks access immediately
  (duplicate references are refused). Replaced by automatic confirmation once the Paystack webhook is on.
- **Courses & Lessons** — create courses, modules and lessons (YouTube / MP4 / Bunny / Mux video),
  reorder, upload notes and past questions (private bucket), cover images, publish or unpublish.
- **CBT Exams** — create timed tests, add questions with the correct answer and explanation, publish.
- **Admins** — the super admin (lifechangertutorial@gmail.com, set in `20261207000004_super_admin.sql`) adds admins
  by email and removes them at any time. Ordinary admins can do everything else but can't change who is an admin,
  and nobody can remove the super admin from the dashboard.
- **Plans & Pricing**, **Activity Log** (every admin action on access and payments).
- Every admin action is checked in the database (`has_role('admin')` / RLS), not just hidden in the UI.

## Instructor dashboard (`/instructor`)

An admin opens a course (*Courses & Lessons → course → Instructors*) and adds the instructor by the email
they registered with. The instructor then sees that course at `/instructor` and can:

- add, edit, reorder and delete modules and lessons, with YouTube / MP4 / Bunny / Mux videos;
- upload notes, past questions and study guides (private bucket, `<course_id>/<file>`);
- create, edit and publish CBT tests for their courses;
- follow each student's lesson progress, last activity and CBT scores.

They cannot change prices, publish or delete courses, see payments or other courses — enforced by
RLS and the `is_course_instructor()` check in the database, not just the UI.

## Tutor marketplace (Phase 3)

1. **Apply (no account):** the website's "Apply to teach" opens `/apply-tutor`, a public form: details,
   photo, qualification, CV (required), certificates/ID, subjects, levels, rates, hours and optional bank
   account. Files go to `tutor-documents/applications/<id>/…` (write-only for the public, and only until the
   application is submitted). The `tutor-application-received` Edge Function emails the applicant
   "we've received your application" and tells the academy.
2. **Decide:** *Admin → Tutors → Applications*. Open one to read the CV and documents, then **Approve** or
   **Decline**. The same Edge Function (admin requests only) creates the tutor's login with
   a temporary password (or reuses an existing account with that email), turns the application into an
   approved tutor profile, and emails "Congratulations" with the login details. On first login the tutor
   must choose their own password. Declining emails the reason. If email isn't working, the admin is shown
   the login details to pass on.
3. **Availability:** the tutor sets weekly hours (Nigeria time) per day, online/physical or both.
4. **Book:** students use *Find a Tutor* (subject, level, online/physical, city, search), open a profile,
   pick a day and free start time (whole hours, ≥3 h ahead, 1–4 h) and request. The server checks the slot
   under a per-tutor lock, so two students can't take the same hour. Status: *Awaiting payment*; the slot
   is held 24 h.
5. **Pay (until Paystack, Phase 4):** the student messages the academy with the booking code;
   *Admin → Tutor Bookings → Record payment* logs it and sends the request to the tutor.
6. **Tutor:** accepts (optionally with a meeting link) or declines (refund due), adds/changes the link,
   marks the lesson completed after it starts. The student's phone and the lesson address are only shown
   to the tutor after payment/confirmation.
7. **Review:** the student rates completed lessons 1–5 with a comment; ratings update the tutor's average.
   Admins can hide a review.
8. **Cancellations:** free before payment; after payment, students can cancel more than 24 h ahead (refund
   due). Admins can cancel anything and mark refunds as sent.

**Safeguards:** a paid request must be accepted within 12 hours (or 2 hours before the lesson, if sooner);
the tutor is reminded halfway, and unanswered requests are cancelled and counted as missed (pg_cron every 10
minutes, plus whenever booking pages open). When a paid lesson is cancelled, the student chooses lesson credit
(instant; applied automatically at the next checkout, covering all or part of the price) or a refund (the
academy is emailed, sends it, and marks *Refund sent*).

## Paystack (Phase 4)

Edge Function `supabase/functions/paystack` (URL must end in `/functions/v1/paystack`, Verify JWT off):
- **Pay buttons**: plans (Subscriptions), single courses (Browse, course page) and tutor lessons (Bookings) call
  `initialize`; the function prices the item from the database, records a pending payment and returns
  Paystack's checkout page. Paystack returns the student to `/student/payment`, which calls `verify`.
- **Webhook**: set Paystack → Settings → API Keys & Webhooks → Webhook URL to the function URL. Signatures
  (HMAC-SHA512 with the secret key) are checked, and every payment is re-verified with Paystack's API before
  `_paystack_fulfil` unlocks access — once, whichever arrives first.
- Renewing early stacks the new period after the current one. A lesson paid after its time was taken is
  marked "refund due".
- Secrets: `PAYSTACK_SECRET_KEY` (test key first, live key when ready) and `SITE_URL`.
- Admin "Record a payment" still works for bank transfers and cash.

**Tutor earnings and payouts:** the academy keeps 35% of each lesson (Admin → Settings). The rate is fixed on
each lesson when it's completed. Tutors see fees, commission, earnings and available balance on *Earnings &
Payouts* and request a payout (minimum ₦1,000, one open request at a time) to their bank account. Admins
approve, send the transfer, and *Mark paid* with the reference (Admin → Tutor Payouts); the tutor is notified.

## Booking and payment emails

Triggers queue emails in `email_outbox`; the `tutor-application-received` function (`{"action":"outbox"}`)
sends them, woken by pg_net right after they're queued (the portal also nudges it):
- tutor: "You've been booked" (new booking, awaiting payment) and "Your student has paid" (accept now);
- academy (`ACADEMY_EMAIL`): "Payment received" for every successful payment;
- student: a payment receipt.
Each event emails once (`dedupe_key`); failures retry up to 5 times.

## Edge Functions and email

One function, `supabase/functions/tutor-application-received`, sends the "application received" email and
(for admins) approves or declines applications. Deploy it so its URL ends in `/functions/v1/tutor-application-received`
(`supabase functions deploy tutor-application-received --no-verify-jwt`, or paste `index.ts` in the dashboard),
with **Verify JWT off** (admin requests are checked inside).

Secrets (Edge Functions → Secrets). Emails go out through the academy's own mailbox (Namecheap Private Email):
- `MAIL_FROM` — admin@lifechangertutors.com
- `SMTP_HOST` — mail.privateemail.com
- `SMTP_PORT` — 465 (SSL; Supabase blocks 25 and 587)
- `SMTP_PASSWORD` — the mailbox password (never in code or chat)
- `SMTP_USER` — optional, defaults to MAIL_FROM
- Alternatively `BREVO_API_KEY` instead of the SMTP secrets, to send through Brevo
- `SITE_URL` — the live site, e.g. https://your-project.vercel.app (used for links in emails)
- `ACADEMY_EMAIL` — optional; gets a copy of every new application

## 2. Run the app

```bash
cp .env.example .env      # add your project URL and anon key (Settings → API)
npm install
npm run dev               # http://localhost:5173 (landing) and /login, /student (portal)
```

`npm run build` produces `dist/` for Netlify, Vercel or Cloudflare Pages (set the same two env vars there;
`vercel.json` already holds the rewrites).

## 3. What works now

| Area | Status |
|---|---|
| Register (student or parent) and log in, password reset | Working — Supabase Auth; profile and role created by a database trigger |
| Overview | Working — stats, Continue Learning, upcoming sessions, tests to practise, recent results, notifications |
| My Courses / Browse Courses | Working — progress per course, filters, expiry warnings, free preview lessons |
| Course player | Working — modules and lessons, resume where you stopped, playback speed, watch-time tracking, mark complete, notes |
| My Subscriptions | Working — each entitlement shown with its own start, end and status |
| CBT practice | Working — timer from the server deadline, navigator, change answers, auto-submit at zero, server marking, full review with explanations |
| My Results | Working — history table and score trend chart |
| Bookings, Payments, Notifications, Certificates, Profile, Settings | Working — read from the database; profile photo upload |
| Buying (Enrol, plans, renew) | Sends a WhatsApp request for now. **Paystack checkout is Phase 4.** |
| Assignments, Find a Tutor inside the portal | Clearly marked placeholders — Phases 5 and 3 |

## 4. How access works (important)

There is no global "subscribed" flag. Every purchase or admin grant creates one row in
`access_entitlements` with its own `starts_at`, `expires_at` (null = lifetime) and `status`.
`has_course_access(course_id)` checks them, and every protected table uses it:

- `lesson_media` (the video reference) is readable only with access, or for preview lessons.
- `learning_materials` and files in the private `learning-materials` storage bucket likewise
  (store files as `<course_id>/<file>` and add a `learning_materials` row for each).
- Questions' correct answers are never readable by students: the app only uses `get_exam_paper()`
  (no answers) and `get_attempt_review()` (after submission).

Until the Phase 4 Paystack Edge Function creates entitlements automatically, an admin can grant one in SQL:

```sql
insert into access_entitlements (user_id, scope, course_id, label, expires_at, granted_by)
select u.id, 'course', c.id, c.title || ' — Termly', now() + interval '91 days', null
from auth.users u, courses c where u.email = 'student@email.com' and c.slug = 'ss2-physics';
-- whole-catalogue plan: scope 'all_courses', course_id null
```

## 5. Video

`lesson_media.provider`:
- `url` — an MP4 or HLS URL played in the built-in player (resume, speed and watch time tracked).
  The seed uses a public sample clip for demo lessons only.
- `bunny`, `mux`, `youtube` — the provider's embed. Recommended for production: **Bunny Stream**
  (good price and delivery in Africa) with token-authenticated URLs issued by an Edge Function,
  so links can't be shared. Never store video files in Postgres.

## 6. Security notes

- Only the anon key goes in the frontend. The service-role key belongs in Edge Functions only.
- Students can update only their own profile fields and the `read_at` of their notifications
  (column-level grants); payments, entitlements and bookings are written by server code.
- Parents see a child's records only after the child approves the link (`parent_student_links.approved`).

## 7. Next phases

- **3 — Tutor marketplace:** tutor applications and verification, availability, booking flow.
- **4 — Payments:** Paystack initialise + verify + webhook (signature check, amount/currency check,
  idempotent), entitlement creation, commissions, tutor payouts.
- **5 — Assessment:** assignments, certificate PDFs and the public verification page (`verify_certificate()` is already in the database).
- **Admin dashboard:** content upload, manual grants, reports.
