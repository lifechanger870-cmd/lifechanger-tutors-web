// LifeChanger Tutors — tutor application emails and decisions (one function).
//
// 1. {"application_id"}                                   → "we've received your application" email to the
//    applicant (+ a copy to the academy). Called by the public form; sent once per application.
// 2. {"application_id", "decision": "approve"|"reject", "note"} → admins only. Approve creates the tutor's login
//    (or reuses an existing account), builds the tutor profile and emails the login details (temporary password,
//    changed at first login). Reject emails the reason.
//
// 4. {"action":"public_tutors"} → approved tutors for the public website (public fields only).
// 7. {"action":"site_content"} → the admin-edited website content (public, read-only).
// 6. {"action":"register_child", ...} → a parent registers a child: creates the child's own student login (username),
//    emails the parent. {"action":"username_available", username} and {"action":"child_reset", username} (reset link to the parent).
// 5. {"action":"contact", name, email, phone, topic, message} → website contact form: saved, academy emailed,
//    visitor gets an acknowledgement.
// 3. {"action":"outbox"}  → sends queued booking/payment emails (email_outbox). Called by the database (pg_net)
//    and nudged by the portal; it only ever sends emails the database has queued.
//
// Deploy as "tutor-application-received" with Verify JWT OFF (admin calls are checked inside).
// Secrets: MAIL_FROM, SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASSWORD (or BREVO_API_KEY), SITE_URL, ACADEMY_EMAIL.
// Namecheap Private Email: SMTP_HOST=mail.privateemail.com, SMTP_PORT=465.
import { createClient } from 'npm:@supabase/supabase-js@2'
import nodemailer from 'npm:nodemailer@6.9.16'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!))

function layout(title: string, body: string) {
  return `<!doctype html><html><body style="margin:0;background:#F3F7FA;font-family:Arial,Helvetica,sans-serif;color:#001D57">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px 12px">
  <table role="presentation" width="100%" style="max-width:560px;background:#fff;border-radius:16px;overflow:hidden">
    <tr><td style="background:#001D57;padding:20px 28px;color:#fff;font-size:18px;font-weight:bold">LifeChanger Tutors<div style="font-size:12px;font-weight:normal;color:#9BE04A">Quality Education Without Boundaries</div></td></tr>
    <tr><td style="padding:28px"><h1 style="margin:0 0 16px;font-size:22px">${title}</h1>${body}</td></tr>
    <tr><td style="padding:16px 28px;background:#F3F7FA;font-size:12px;color:#4A5B7A">LifeChanger Online Academy · 32 Rwangpam Street, Jos · 08061285313, 08080652279 · admin@lifechangertutors.com</td></tr>
  </table></td></tr></table></body></html>`
}

// Sends through the academy's own mailbox (SMTP, port 465) when SMTP_HOST is set, otherwise through Brevo.
async function sendEmail(to: { email: string; name?: string }, subject: string, html: string, replyToOverride?: string) {
  const from = Deno.env.get('MAIL_FROM')
  if (!from) throw new Error('Email is not set up: add the MAIL_FROM secret')
  const replyTo = replyToOverride ?? Deno.env.get('ACADEMY_EMAIL') ?? from
  const host = Deno.env.get('SMTP_HOST')
  if (host) {
    const pass = Deno.env.get('SMTP_PASSWORD')
    if (!pass) throw new Error('Email is not set up: add the SMTP_PASSWORD secret')
    const port = Number(Deno.env.get('SMTP_PORT') ?? 465)
    const transport = nodemailer.createTransport({
      host, port, secure: port === 465,
      auth: { user: Deno.env.get('SMTP_USER') ?? from, pass },
      connectionTimeout: 15_000, greetingTimeout: 15_000, socketTimeout: 20_000,
    })
    await transport.sendMail({
      from: { name: 'LifeChanger Tutors', address: from }, to: to.name ? { name: to.name, address: to.email } : to.email,
      replyTo, subject, html,
    })
    return
  }
  const key = Deno.env.get('BREVO_API_KEY')
  if (!key) throw new Error('Email is not set up: add SMTP_HOST and SMTP_PASSWORD (or BREVO_API_KEY)')
  const res = await fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: { 'api-key': key, 'Content-Type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({ sender: { email: from, name: 'LifeChanger Tutors' }, to: [to], subject, htmlContent: html, replyTo: { email: replyTo, name: 'LifeChanger Tutors' } }),
  })
  if (!res.ok) throw new Error(`Email failed (${res.status}): ${await res.text()}`)
}

/** 12 characters, no look-alikes (0/O, 1/l/I), at least one digit. */
function tempPassword() {
  const chars = 'ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789'
  for (;;) {
    const bytes = crypto.getRandomValues(new Uint8Array(12))
    const p = Array.from(bytes, (b) => chars[b % chars.length]).join('')
    if (/\d/.test(p) && /[A-Z]/.test(p) && /[a-z]/.test(p)) return p
  }
}


async function handleDecision(req: Request, input: { application_id?: string; decision?: string; note?: string }) {
  const url = Deno.env.get('SUPABASE_URL')!
  const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })

  // who is calling?
  const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '')
  const { data: who } = await admin.auth.getUser(token)
  if (!who?.user) return json({ error: 'Please sign in again' }, 401)
  const { data: isAdmin } = await admin.from('user_roles').select('role').eq('user_id', who.user.id).eq('role', 'admin').maybeSingle()
  if (!isAdmin) return json({ error: 'Administrators only' }, 403)

  const body = input

  const { application_id: id, decision, note = '' } = body
  if (!id || !['approve', 'reject'].includes(decision ?? '')) return json({ error: 'application_id and decision required' }, 400)

  const { data: a, error: aErr } = await admin.from('tutor_applications').select('*').eq('id', id).maybeSingle()
  if (aErr) return json({ error: aErr.message }, 500)
  if (!a) return json({ error: 'Application not found' }, 404)
  if (!['pending', 'under_review'].includes(a.status)) return json({ error: 'This application has already been decided' }, 409)
  const site = (Deno.env.get('SITE_URL') ?? '').replace(/\/$/, '')
  const first = esc(a.full_name.split(' ')[0] || a.full_name)

  if (decision === 'reject') {
    const { error } = await admin.rpc('_reject_tutor_application', { _id: id, _admin: who.user.id, _note: note })
    if (error) return json({ error: error.message }, 400)
    let emailed = true, emailError: string | undefined
    try {
      await sendEmail({ email: a.email, name: a.full_name }, 'Your LifeChanger Tutors application', layout(`Hello ${first},`, `
        <p style="line-height:1.6">Thank you for applying to teach with LifeChanger Tutors. After reviewing your application, we’re unable to accept it at this time.</p>
        ${note.trim() ? `<p style="line-height:1.6;background:#F3F7FA;padding:12px;border-radius:10px"><b>Note from the academy:</b> ${esc(note.trim())}</p>` : ''}
        <p style="line-height:1.6">You’re welcome to apply again${site ? ` at <a href="${site}/apply-tutor">${site}/apply-tutor</a>` : ''} once you’ve addressed the points above.</p>`))
      await admin.from('tutor_applications').update({ decision_email_at: new Date().toISOString() }).eq('id', id)
    } catch (e) { emailed = false; emailError = (e as Error).message }
    return json({ ok: true, emailed, emailError })
  }

  // ── approve ──
  let userId: string | null = null
  let password: string | null = null
  const { data: existing } = await admin.rpc('_user_id_by_email', { _email: a.email })
  if (existing) {
    userId = existing as string          // already has an account (e.g. a student): keep their password
  } else {
    password = tempPassword()
    const { data: created, error } = await admin.auth.admin.createUser({
      email: a.email, password, email_confirm: true,
      user_metadata: { full_name: a.full_name, phone: a.phone, role: 'tutor', must_change_password: true },
    })
    if (error || !created.user) return json({ error: `Couldn’t create the tutor’s account: ${error?.message}` }, 500)
    userId = created.user.id
  }

  // public profile photo: copy it from the private application files into the public avatars bucket
  let photoUrl: string | null = null
  if (a.photo_path) {
    const { data: file } = await admin.storage.from('tutor-documents').download(a.photo_path)
    if (file) {
      const ext = (a.photo_path.split('.').pop() || 'jpg').toLowerCase()
      const dest = `${userId}/tutor-${Date.now()}.${ext}`
      const up = await admin.storage.from('avatars').upload(dest, file, { contentType: file.type || 'image/jpeg', upsert: true })
      if (!up.error) photoUrl = admin.storage.from('avatars').getPublicUrl(dest).data.publicUrl
    }
  }

  const { error: apErr } = await admin.rpc('_approve_tutor_application', { _id: id, _user: userId, _admin: who.user.id, _photo_url: photoUrl })
  if (apErr) {
    if (password) await admin.auth.admin.deleteUser(userId!)   // don't leave a half-made account behind
    return json({ error: apErr.message }, 400)
  }

  const login = site ? `${site}/login` : 'the LifeChanger Tutors website'
  let emailed = true, emailError: string | undefined
  try {
    await sendEmail({ email: a.email, name: a.full_name }, 'Congratulations — you’re now a LifeChanger tutor!', layout(`Congratulations, ${first}! 🎉`, `
      <p style="line-height:1.6">You’ve been accepted as a tutor with <b>LifeChanger Tutors</b>. Welcome to the team!</p>
      <table role="presentation" style="width:100%;background:#F3F7FA;border-radius:12px;margin:16px 0" cellpadding="0" cellspacing="0"><tr><td style="padding:16px 18px;line-height:1.8">
        <b>Your login details</b><br>
        Website: ${site ? `<a href="${login}">${login}</a>` : login}<br>
        Email: <b>${esc(a.email)}</b><br>
        ${password ? `Temporary password: <b style="font-family:Consolas,monospace;font-size:16px;letter-spacing:1px">${password}</b>` : 'Password: use the password you already have for this account'}
      </td></tr></table>
      ${password ? '<p style="line-height:1.6">For your security you’ll be asked to choose your own password the first time you log in. Don’t share this email with anyone.</p>' : ''}
      <p style="line-height:1.6"><b>Next steps:</b> log in, check your photo and bio, and set the days and times you’re available. The academy will then publish your profile on the website so students can find and book you.</p>
      ${site ? `<p><a href="${login}" style="display:inline-block;background:#60C000;color:#fff;padding:12px 22px;border-radius:10px;text-decoration:none;font-weight:bold">Log in to your tutor dashboard</a></p>` : ''}`))
    await admin.from('tutor_applications').update({ decision_email_at: new Date().toISOString() }).eq('id', id)
  } catch (e) { emailed = false; emailError = (e as Error).message; console.error('tutor-application-decision: email failed', emailError) }

  // if the email couldn't be sent, the admin is shown the details to pass on by phone or WhatsApp
  return json({ ok: true, emailed, emailError, login_email: a.email, temporary_password: emailed ? undefined : password })
}

async function handleReceived(id: string) {
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })
  // claim the email so it can only ever be sent once, and only for a fresh application
  const { data: a, error } = await db.from('tutor_applications')
    .update({ received_email_at: new Date().toISOString() })
    .eq('id', id).is('received_email_at', null).gte('created_at', new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString())
    .select('id, email, full_name, subjects, phone, city').maybeSingle()
  if (error) return json({ error: error.message }, 500)
  if (!a) { console.log('tutor-application-received: already sent or not found', id); return json({ ok: true, skipped: true }) }

  const first = esc(a.full_name.split(' ')[0] || a.full_name)
  const site = (Deno.env.get('SITE_URL') ?? '').replace(/\/$/, '')
  try {
    await sendEmail({ email: a.email, name: a.full_name }, 'We’ve received your tutor application',
      layout(`Thank you, ${first}!`, `
        <p style="line-height:1.6">Your application to teach with <b>LifeChanger Tutors</b> has been received.</p>
        <p style="line-height:1.6">Our team will review your details, CV and documents. This usually takes a few working days.
        We’ll email you at <b>${esc(a.email)}</b> as soon as there is a decision — so please keep checking your email (and your spam folder).</p>
        <p style="line-height:1.6">If you’re accepted, the email will contain your login details for the tutor dashboard.</p>
        <p style="line-height:1.6;color:#4A5B7A">Questions? Reply to this email or call 08061285313.</p>`))
    const academy = Deno.env.get('ACADEMY_EMAIL')
    if (academy) {
      await sendEmail({ email: academy }, `New tutor application: ${a.full_name}`,
        layout('New tutor application', `
          <p style="line-height:1.6"><b>${esc(a.full_name)}</b> (${esc(a.email)}, ${esc(a.phone)}, ${esc(a.city)}) applied to teach
          ${esc((a.subjects as string[]).join(', '))}.</p>
          ${site ? `<p><a href="${site}/admin/tutors/applications/${a.id}" style="display:inline-block;background:#60C000;color:#fff;padding:12px 20px;border-radius:10px;text-decoration:none;font-weight:bold">Review the application</a></p>` : ''}`))
    }
    console.log('tutor-application-received: emails sent to', a.email)
    return json({ ok: true })
  } catch (e) {
    console.error('tutor-application-received: email failed', (e as Error).message)
    // release the claim so it can be retried
    await db.from('tutor_applications').update({ received_email_at: null }).eq('id', id)
    return json({ error: (e as Error).message }, 502)
  }
}

// ───────────── children registered by a parent ─────────────
const LEARNER_DOMAIN = 'learners.lifechangertutors.com'
const USERNAME_RE = /^[a-z][a-z0-9._-]{2,29}$/
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/
const svc = () => createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })
const clean = (v: unknown, max = 120) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max)

async function usernameTaken(username: string) {
  const { data, error } = await svc().from('profiles').select('id').ilike('username', username).limit(1)
  if (error) throw new Error(error.message)
  return (data ?? []).length > 0
}

async function registerChild(i: Record<string, unknown>) {
  const parent_name = clean(i.parent_name), parent_email = clean(i.parent_email, 200).toLowerCase(), parent_phone = clean(i.parent_phone, 30)
  const relationship = clean(i.relationship, 30), child = clean(i.child_name), level = clean(i.level, 40), class_name = clean(i.class_name, 40)
  const username = clean(i.username, 30).toLowerCase(), password = String(i.password ?? '')
  if (!parent_name || !child) return json({ error: 'Enter your name and your child’s name.' }, 400)
  if (!EMAIL_RE.test(parent_email) || parent_email.endsWith('@' + LEARNER_DOMAIN)) return json({ error: 'Enter a valid email address for the parent.' }, 400)
  if (!/^[+0-9 ()-]{7,20}$/.test(parent_phone)) return json({ error: 'Enter a valid phone number for the parent.' }, 400)
  if (!USERNAME_RE.test(username)) return json({ error: 'The username must start with a letter and use 3–30 letters, numbers, dots, dashes or underscores.' }, 400)
  if (password.length < 8) return json({ error: 'Use at least 8 characters for the password.' }, 400)
  const db = svc()
  const { count } = await db.from('profiles').select('id', { count: 'exact', head: true }).ilike('parent_email', parent_email)
  if ((count ?? 0) >= 10) return json({ error: 'This email already has 10 children registered. Please contact the academy to add more.' }, 400)
  if (await usernameTaken(username)) return json({ error: 'That username is taken. Try another one.', field: 'username' }, 409)
  const { data: created, error } = await db.auth.admin.createUser({
    email: `${username}@${LEARNER_DOMAIN}`, password, email_confirm: true,
    user_metadata: { role: 'student', full_name: child, education_level: level || null, class_name: class_name || null,
      username, parent_name, parent_email, parent_phone, parent_relationship: relationship || null },
  })
  if (error) {
    if (/already|registered|exists/i.test(error.message)) return json({ error: 'That username is taken. Try another one.', field: 'username' }, 409)
    console.error('register_child: createUser failed', error.message)
    return json({ error: 'We couldn’t create the account just now. Please try again.' }, 500)
  }
  await db.from('email_outbox').insert({ to_email: parent_email, to_name: parent_name, template: 'child_account_ready',
    data: { parent: parent_name, child, class_name, username }, dedupe_key: `child_ready:${created.user!.id}` })
  try { await processOutbox() } catch (e) { console.error('register_child: email later', (e as Error).message) }
  return json({ ok: true, login_email: `${username}@${LEARNER_DOMAIN}`, username })
}

async function childReset(i: Record<string, unknown>) {
  const username = clean(i.username, 30).toLowerCase()
  if (!USERNAME_RE.test(username)) return json({ ok: true })
  const db = svc()
  const { data: p } = await db.from('profiles').select('full_name,parent_name,parent_email').ilike('username', username).maybeSingle()
  if (!p?.parent_email) return json({ ok: true })   // same answer either way: never reveal which usernames exist
  const site = (Deno.env.get('SITE_URL') ?? '').replace(/\/$/, '')
  const { data, error } = await db.auth.admin.generateLink({ type: 'recovery', email: `${username}@${LEARNER_DOMAIN}`, options: { redirectTo: `${site}/student/settings` } })
  if (error || !data?.properties?.action_link) { console.error('child_reset: link failed', error?.message); return json({ ok: true }) }
  const child = esc(String(p.full_name || username))
  await sendEmail({ email: p.parent_email, name: p.parent_name ?? undefined }, `Reset ${p.full_name || username}’s password — LifeChanger Tutors`,
    layout(`Reset ${child}’s password`, `
      <p style="line-height:1.6">Someone asked to reset the password for <b>${child}</b> (username <b>${esc(username)}</b>). If that was you, tap the button and choose a new password. The link works once and expires in an hour.</p>
      <p><a href="${data.properties.action_link}" style="display:inline-block;background:#60C000;color:#fff;padding:12px 22px;border-radius:10px;text-decoration:none;font-weight:bold">Choose a new password</a></p>
      <p style="line-height:1.6;color:#4A5B7A">If you didn’t ask for this, you can ignore this email; the password stays the same.</p>`))
  return json({ ok: true })
}

const naira = (kobo: number) => '₦' + (Number(kobo) / 100).toLocaleString('en-NG', { maximumFractionDigits: 2 })
type Outbox = { id: string; to_email: string; to_name: string | null; template: string; data: Record<string, any> }

function renderEmail(m: Outbox, site: string): { subject: string; html: string } {
  const d = m.data
  const btn = (href: string, label: string) => site ? `<p><a href="${site}${href}" style="display:inline-block;background:#60C000;color:#fff;padding:12px 22px;border-radius:10px;text-decoration:none;font-weight:bold">${label}</a></p>` : ''
  const row = (k: string, v: unknown) => v === null || v === undefined || v === '' ? '' : `<tr><td style="padding:6px 0;color:#4A5B7A;width:130px">${k}</td><td style="padding:6px 0"><b>${esc(String(v))}</b></td></tr>`
  const table = (rows: string) => `<table role="presentation" style="width:100%;background:#F3F7FA;border-radius:12px;margin:16px 0" cellpadding="0" cellspacing="0"><tr><td style="padding:12px 18px"><table role="presentation" style="width:100%">${rows}</table></td></tr></table>`
  const first = (n: string) => esc((n || '').split(' ')[0] || n || 'there')
  switch (m.template) {
    case 'tutor_booked': return {
      subject: `New booking: ${d.subject} on ${d.when}`,
      html: layout(`You’ve been booked, ${first(d.tutor)}!`, `
        <p style="line-height:1.6"><b>${esc(d.student)}</b> has booked a lesson with you.</p>
        ${table(row('Subject', d.subject + (d.level ? ' · ' + d.level : '')) + row('When', d.when) + row('Length', `${d.hours} hour${Number(d.hours) === 1 ? '' : 's'}`) + row('Lesson type', d.mode === 'online' ? 'Online' : 'Physical (in person)') + row('Lesson fee', naira(d.amount_kobo)) + row('Booking code', d.code) + row('Student’s note', d.notes))}
        <p style="line-height:1.6">The student has <b>24 hours to pay</b>. We’ll email you again as soon as payment is made — then you can accept the lesson. The time is held for you in the meantime.</p>
        ${btn('/tutor', 'Open my tutor dashboard')}`),
    }
    case 'tutor_paid': return {
      subject: `Paid: ${d.student} has paid for ${d.subject} on ${d.when}`,
      html: layout(`Your student has paid 🎉`, `
        <p style="line-height:1.6"><b>${esc(d.student)}</b> has paid <b>${naira(d.amount_kobo)}</b> for their lesson with you. Please <b>accept the lesson</b> in your dashboard${d.mode === 'online' ? ' and add the meeting link' : ''}.</p>
        ${table(row('Subject', d.subject + (d.level ? ' · ' + d.level : '')) + row('When', d.when) + row('Length', `${d.hours} hour${Number(d.hours) === 1 ? '' : 's'}`) + row('Lesson type', d.mode === 'online' ? 'Online' : 'Physical (in person)') + row('Booking code', d.code))}
        ${btn('/tutor/requests', 'Accept the lesson')}`),
    }
    case 'academy_payment': return {
      subject: `Payment received: ${naira(d.amount_kobo)} — ${d.what}`,
      html: layout('Payment received', `
        <p style="line-height:1.6">A payment has been made on LifeChanger Tutors.</p>
        ${table(row('Amount', naira(d.amount_kobo)) + (Number(d.credit_kobo) > 0 ? row('Paid with lesson credit', naira(d.credit_kobo)) : '') + row('For', d.what) + row('Student', d.student) + row('Email', d.student_email) + row('Paid by', String(d.channel ?? '').replace(/_/g, ' ')) + row('Reference', d.reference) + row('Date', d.when))}
        ${btn('/admin/payments', 'View payments')}`),
    }
    case 'student_receipt': return {
      subject: `Payment receipt — ${d.what}`,
      html: layout(`Thank you, ${first(d.student)}!`, `
        <p style="line-height:1.6">We’ve received your payment. Keep this email as your receipt.</p>
        ${table(row('Amount', naira(d.amount_kobo)) + (Number(d.credit_kobo) > 0 ? row('Of which lesson credit', naira(d.credit_kobo)) : '') + row('For', d.what) + row('Reference', d.reference) + row('Date', d.when))}
        <p style="line-height:1.6">${d.purpose === 'tutoring' ? 'Your tutor has been asked to confirm the lesson. We’ll let you know as soon as they do.' : 'Your access is active now.'}</p>
        ${btn(d.purpose === 'tutoring' ? '/student/bookings' : '/student/courses', d.purpose === 'tutoring' ? 'View my bookings' : 'Start learning')}`),
    }
    case 'student_review_request': return {
      subject: `How was your ${d.subject} lesson with ${d.tutor}?`,
      html: layout(`How was your lesson, ${first(d.student)}?`, `
        <p style="line-height:1.6">Your <b>${esc(String(d.subject))}</b> lesson with <b>${esc(String(d.tutor))}</b> (${esc(String(d.when))}) is complete.</p>
        <p style="line-height:1.6">Please take a few seconds to rate it. Your review helps other students choose the right tutor, and helps ${esc(String(d.tutor))} grow.</p>
        ${btn('/student/bookings', '★ Rate this lesson')}`),
    }
    case 'tutor_accept_reminder': return {
      subject: `Reminder: accept your ${d.subject} lesson by ${d.deadline}`,
      html: layout(`Please respond to your lesson request, ${first(d.tutor)}`, `
        <p style="line-height:1.6">A student has <b>paid</b> for a lesson with you and is waiting for you to accept it.</p>
        ${table(row('Subject', d.subject) + row('When', d.when) + row('Lesson fee', naira(d.amount_kobo)) + row('Booking code', d.code) + row('Accept by', d.deadline))}
        <p style="line-height:1.6">If it isn’t accepted by then, it’s cancelled automatically and counts as a missed request on your profile.</p>
        ${btn('/tutor/requests', 'Accept or decline now')}`),
    }
    case 'tutor_request_expired': return {
      subject: `Lesson request cancelled: ${d.subject} on ${d.when}`,
      html: layout('A lesson request expired', `
        <p style="line-height:1.6">Your <b>${esc(String(d.subject))}</b> lesson request for ${esc(String(d.when))} was cancelled because it wasn’t accepted in time, and the student has been offered credit or a refund.</p>
        <p style="line-height:1.6">To avoid missed requests, keep <b>My Availability</b> up to date and accept requests promptly.</p>
        ${btn('/tutor/availability', 'Update my availability')}`),
    }
    case 'student_lesson_cancelled': return {
      subject: `Your ${d.subject} lesson was cancelled — choose credit or a refund`,
      html: layout(`Sorry, ${first(d.student)} — your lesson was cancelled`, `
        <p style="line-height:1.6">Your <b>${esc(String(d.subject))}</b> lesson with <b>${esc(String(d.tutor))}</b> (${esc(String(d.when))}) has been cancelled${d.reason ? `: ${esc(String(d.reason))}` : ''}.</p>
        <p style="line-height:1.6">You paid <b>${naira(d.amount_kobo)}</b>. Choose what you’d like:</p>
        <ul style="line-height:1.8"><li><b>Lesson credit</b> — added instantly and used automatically when you book another tutor, a course or a plan.</li>
        <li><b>Refund</b> — the academy sends your money back.</li></ul>
        ${btn('/student/bookings', 'Choose credit or refund')}`),
    }
    case 'academy_refund_request': return {
      subject: `Refund requested: ${naira(d.amount_kobo)} — booking ${d.code}`,
      html: layout('A student asked for a refund', `
        ${table(row('Student', d.student) + row('Email', d.student_email) + row('Lesson', `${d.subject} with ${d.tutor}`) + row('Amount', naira(d.amount_kobo)) + row('Booking code', d.code) + row('Cancelled because', d.reason))}
        <p style="line-height:1.6">Send the refund (Paystack dashboard → Transactions → Refund, or bank transfer), then mark it <b>Refund sent</b> in Tutor Bookings.</p>
        ${btn('/admin/bookings', 'Open Tutor Bookings')}`),
    }
    case 'contact_academy': return {
      subject: `Website message from ${d.name}${d.topic ? ' — ' + d.topic : ''}`,
      html: layout('New message from the website', `
        ${table(row('Name', d.name) + row('Email', d.email) + row('Phone', d.phone) + row('About', d.topic) + row('Sent', d.when))}
        <p style="line-height:1.6;white-space:pre-line;background:#F3F7FA;padding:14px;border-radius:12px">${esc(String(d.message))}</p>
        <p style="line-height:1.6;color:#4A5B7A">Reply to this email to answer ${esc(d.name)} directly.</p>`),
    }
    case 'contact_reply': return {
      subject: 'We’ve received your message — LifeChanger Tutors',
      html: layout(`Thank you, ${first(d.name)}!`, `
        <p style="line-height:1.6">We’ve received your message${d.topic ? ` about <b>${esc(String(d.topic).toLowerCase())}</b>` : ''} and will get back to you very soon, usually within one working day.</p>
        <p style="line-height:1.6;white-space:pre-line;background:#F3F7FA;padding:14px;border-radius:12px;color:#4A5B7A">${esc(String(d.message))}</p>
        ${btn('/tutors', 'Browse our tutors')}`),
    }
    case 'lesson_reminder': {
      const soon = d.window === '1h'
      const forTutor = d.to === 'tutor'
      const other = forTutor ? String(d.student) : String(d.tutor)
      const online = d.mode === 'online'
      const where = online
        ? (d.meeting_link
            ? `<p><a href="${esc(String(d.meeting_link))}" style="display:inline-block;background:#0875D1;color:#fff;padding:12px 22px;border-radius:10px;text-decoration:none;font-weight:bold">Join the online lesson</a></p><p style="line-height:1.6;color:#4A5B7A;font-size:13px">Meeting link: ${esc(String(d.meeting_link))}</p>`
            : forTutor
              ? `<p style="line-height:1.6;background:#FFF4E5;padding:12px 14px;border-radius:12px"><b>Please add the meeting link now</b> in your dashboard so your student can join.</p>`
              : `<p style="line-height:1.6">Your tutor will add the meeting link before the lesson. You’ll find it in <b>My Bookings</b>.</p>`)
        : `<p style="line-height:1.6">This is an <b>in-person</b> lesson${d.location ? ` at <b>${esc(String(d.location))}</b>` : ''}. Please arrive a few minutes early.</p>`
      return {
        subject: soon ? `Starting in 1 hour: ${d.subject} with ${other}` : `Reminder: ${d.subject} with ${other} — ${d.when}`,
        html: layout(soon ? `Your lesson starts in 1 hour` : `Your lesson is tomorrow, ${first(forTutor ? d.tutor : d.student)}`, `
          <p style="line-height:1.6">${soon ? 'Get ready:' : 'A quick reminder:'} your <b>${esc(String(d.subject))}</b> lesson with <b>${esc(other)}</b> is ${soon ? 'about to start' : 'coming up'}.</p>
          ${table(row('Subject', d.subject + (d.level ? ' · ' + d.level : '')) + row('When', d.when) + row('Length', `${d.hours} hour${Number(d.hours) === 1 ? '' : 's'}`) + row('Lesson type', online ? 'Online' : 'In person') + row(forTutor ? 'Student' : 'Tutor', other) + row('Booking code', d.code))}
          ${where}
          ${forTutor ? btn('/tutor/sessions', 'Open my sessions') : btn('/student/bookings', 'Open my bookings')}`),
      }
    }
    case 'tutor_changes_to_review': return {
      subject: `Tutor profile changes to review: ${d.tutor}`,
      html: layout('A tutor changed their profile', `
        <p style="line-height:1.6"><b>${esc(String(d.tutor))}</b> updated their <b>${esc(String(d.fields))}</b>. The website keeps showing the previous version until you approve the changes.</p>
        <p style="line-height:1.6">Check the new photo and bio for anything unsuitable, such as phone numbers or social media handles.</p>
        ${btn('/admin/tutors/' + encodeURIComponent(String(d.tutor_id)), 'Review the changes')}`),
    }
    case 'certificate_issued': return {
      subject: `🎓 Certificate earned: ${d.course}`,
      html: layout(`Congratulations, ${first(d.student)}!`, `
        <p style="line-height:1.6"><b>${esc(String(d.student))}</b> has completed <b>${esc(String(d.course))}</b> on LifeChanger Tutors and earned a certificate of completion.</p>
        ${table(row('Course', d.course) + row('Awarded to', d.student) + row('Certificate ID', d.code) + row('Issued', d.when))}
        <p style="line-height:1.6">Open the certificate to download it as a PDF or print it. Anyone, such as a school or a parent, can check it is genuine with the certificate ID at ${site ? `<a href="${site}/verify">${esc(site.replace(/^https?:\/\//, ''))}/verify</a>` : 'our website'}.</p>
        ${btn('/certificate/' + encodeURIComponent(String(d.code)), 'View & download certificate')}`),
    }
    case 'child_account_ready': return {
      subject: `${d.child}’s LifeChanger Tutors account is ready`,
      html: layout(`${first(d.child)}’s account is ready!`, `
        <p style="line-height:1.6">Hello ${first(d.parent)}, thank you for registering <b>${esc(String(d.child))}</b> on LifeChanger Tutors. ${first(d.child)} has their own student portal for lessons, CBT practice, tutors and payments.</p>
        ${table(row('Student', d.child) + row('Class', d.class_name) + row('Username', d.username) + row('Password', 'The one you chose when registering'))}
        <p style="line-height:1.6">To learn, open the login page on your phone, type the <b>username</b> (no email needed) and the password, then hand the phone to ${first(d.child)}. You can log in the same way at any time to see their lessons, results and payments.</p>
        <p style="line-height:1.6">All emails about ${first(d.child)}’s account — receipts, lessons and password resets — come to this email address.</p>
        ${btn('/login', 'Log in as ' + String(d.username))}`),
    }
    default: throw new Error(`Unknown email template ${m.template}`)
  }
}

async function processOutbox() {
  const client = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })
  const site = (Deno.env.get('SITE_URL') ?? '').replace(/\/$/, '')
  const { data, error } = await client.rpc('_claim_emails', { _limit: 20 })
  if (error) throw new Error(error.message)
  let sent = 0, failed = 0
  for (const m of (data ?? []) as Outbox[]) {
    try {
      const to = m.to_email === '@academy' ? (Deno.env.get('ACADEMY_EMAIL') ?? Deno.env.get('MAIL_FROM')) : m.to_email
      if (!to) throw new Error('No ACADEMY_EMAIL set')
      const { subject, html } = renderEmail(m, site)
      await sendEmail({ email: to, name: m.to_name ?? undefined }, subject, html, m.template === 'contact_academy' ? m.data.email : undefined)
      await client.rpc('_email_result', { _id: m.id, _ok: true })
      sent++
    } catch (e) {
      failed++
      console.error('outbox: failed', m.id, m.template, (e as Error).message)
      await client.rpc('_email_result', { _id: m.id, _ok: false, _error: (e as Error).message })
    }
  }
  if (sent || failed) console.log('outbox:', { sent, failed })
  return { sent, failed }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405)
  const raw = await req.text()
  let input: { application_id?: string; decision?: string; note?: string } = {}
  try { input = JSON.parse(raw || '{}') ?? {} } catch { /* not JSON */ }
  const action = (input as { action?: string }).action
  if (action === 'public_tutors') {
    try {
      const f = input as { subject?: string; level?: string; mode?: string; q?: string }
      const client = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })
      const { data, error } = await client.rpc('search_tutors', { _subject: f.subject || null, _level: f.level || null, _mode: f.mode || null, _q: f.q || null, _limit: 60, _offset: 0 })
      if (error) throw new Error(error.message)
      return new Response(JSON.stringify({ tutors: data ?? [] }), { headers: { ...cors, 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=60' } })
    } catch (e) { return json({ error: (e as Error).message }, 500) }
  }
  if (action === 'contact') {
    const c = input as { name?: string; email?: string; phone?: string; topic?: string; message?: string; website?: string }
    if (c.website) return json({ ok: true })   // hidden field: filled in by bots only
    const client = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })
    const { error } = await client.rpc('_submit_contact', { _name: c.name ?? '', _email: c.email ?? '', _phone: c.phone ?? '', _topic: c.topic ?? '', _message: c.message ?? '' })
    if (error) return json({ error: error.message }, 400)
    try { await processOutbox() } catch (e) { console.error('contact: send later', (e as Error).message) }
    return json({ ok: true })
  }
  if (action === 'site_content') {
    // everything the public website shows that the admin can edit (exams, packages, testimonials, FAQ, announcements)
    const { data, error } = await svc().rpc('public_site_content')
    if (error) return json({ error: error.message }, 500)
    return json(data ?? {})
  }
  if (action === 'register_child') {
    if ((input as { website?: string }).website) return json({ ok: true })   // hidden field: filled in by bots only
    try { return await registerChild(input as Record<string, unknown>) } catch (e) { console.error('register_child error', (e as Error).message); return json({ error: 'We couldn’t create the account just now. Please try again.' }, 500) }
  }
  if (action === 'username_available') {
    const u = clean((input as { username?: string }).username, 30).toLowerCase()
    if (!USERNAME_RE.test(u)) return json({ available: false, reason: 'format' })
    try { return json({ available: !(await usernameTaken(u)) }) } catch (e) { return json({ error: (e as Error).message }, 500) }
  }
  if (action === 'child_reset') {
    try { return await childReset(input as Record<string, unknown>) } catch (e) { console.error('child_reset error', (e as Error).message); return json({ ok: true }) }
  }
  if (action === 'outbox') {
    try { return json({ ok: true, ...(await processOutbox()) }) } catch (e) { console.error('outbox error', (e as Error).message); return json({ error: (e as Error).message }, 500) }
  }
  const id = (input.application_id ?? new URL(req.url).searchParams.get('application_id') ?? '').trim()
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
    console.error('no application_id', { contentType: req.headers.get('content-type'), body: raw.slice(0, 200) })
    return json({ error: 'application_id required' }, 400)
  }
  try {
    if (input.decision) return await handleDecision(req, { ...input, application_id: id })
    console.log('confirmation email for', id)
    return await handleReceived(id)
  } catch (e) {
    console.error('unexpected error', (e as Error).message)
    return json({ error: (e as Error).message }, 500)
  }
})
