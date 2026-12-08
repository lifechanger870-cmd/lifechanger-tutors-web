// LifeChanger Tutors — approve or reject a tutor application (admins only).
// Approve: creates the tutor's login (or uses their existing account), turns the application into a tutor
// profile, and emails "Congratulations" with the login details. The temporary password must be changed at
// first login. Reject: records the reason and emails the applicant.
//
// Secrets (Supabase → Edge Functions → Secrets): MAIL_FROM, SMTP_HOST, SMTP_PORT, SMTP_PASSWORD (or BREVO_API_KEY),
// SITE_URL, ACADEMY_EMAIL (optional). For Namecheap Private Email: SMTP_HOST=mail.privateemail.com, SMTP_PORT=465.
// SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY are provided automatically.
// Deploy with "Verify JWT" turned OFF; the function checks the caller is an admin itself.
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
async function sendEmail(to: { email: string; name?: string }, subject: string, html: string) {
  const from = Deno.env.get('MAIL_FROM')
  if (!from) throw new Error('Email is not set up: add the MAIL_FROM secret')
  const replyTo = Deno.env.get('ACADEMY_EMAIL') ?? from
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

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405)
  const url = Deno.env.get('SUPABASE_URL')!
  const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })

  // who is calling?
  const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '')
  const { data: who } = await admin.auth.getUser(token)
  if (!who?.user) return json({ error: 'Please sign in again' }, 401)
  const { data: isAdmin } = await admin.from('user_roles').select('role').eq('user_id', who.user.id).eq('role', 'admin').maybeSingle()
  if (!isAdmin) return json({ error: 'Administrators only' }, 403)

  let body: { application_id?: string; decision?: string; note?: string }
  try { body = await req.json() } catch { return json({ error: 'Invalid request' }, 400) }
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
      <p style="line-height:1.6"><b>Next steps:</b> log in, set the days and times you’re available, and check your profile. Students can then find and book you.</p>
      ${site ? `<p><a href="${login}" style="display:inline-block;background:#60C000;color:#fff;padding:12px 22px;border-radius:10px;text-decoration:none;font-weight:bold">Log in to your tutor dashboard</a></p>` : ''}`))
    await admin.from('tutor_applications').update({ decision_email_at: new Date().toISOString() }).eq('id', id)
  } catch (e) { emailed = false; emailError = (e as Error).message; console.error('tutor-application-decision: email failed', emailError) }

  // if the email couldn't be sent, the admin is shown the details to pass on by phone or WhatsApp
  return json({ ok: true, emailed, emailError, login_email: a.email, temporary_password: emailed ? undefined : password })
})
