# LifeChanger Tutors

Quality Education Without Boundaries — LMS, CBT practice and tutor marketplace for
LifeChanger Online Academy, Jos (LifeChangerTutors.com).

Everything is **one Vercel project** with Root Directory `portal`, Framework *Vite*, and the env vars
`VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`.

| URL | What it is | Source |
|---|---|---|
| `/` | Public landing page (static HTML) | `portal/public/index.html`, `art.js`, `photos/` |
| `/login`, `/register`, `/student/*` | Student portal — React + TypeScript + Tailwind + Supabase | `portal/app.html`, `portal/src/` |

Database migrations and seed data live in `portal/supabase/`. Setup steps: `portal/README.md`.

## Build phases
1. Brand, public website — **done** (`website/`)
2. Student dashboard, LMS, CBT — **done** (`portal/`)
   + Admin dashboard: students, access, manual payments, courses, CBT, plans — **done** (`portal/`, `/admin`)
   + Instructor dashboard: assigned courses, lessons, materials, CBT, student progress — **done** (`/instructor`)
3. Tutor marketplace — **done** (apply, verify, availability, booking, sessions, reviews; payments recorded by admin until Phase 4)
4. Paystack payments, commissions, payouts
5. Assignments, certificates
6. Parent portal, notifications, integrations

Never commit `.env` files or the Supabase service-role key.
