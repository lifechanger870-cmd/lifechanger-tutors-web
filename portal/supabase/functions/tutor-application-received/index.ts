// LifeChanger Tutors — "we've received your application" email.
// Called by the public tutor application form right after it is submitted.
// Sends one email to the applicant and one to the academy, once per application.
//
// Secrets (Supabase → Edge Functions → Secrets): MAIL_FROM, SMTP_HOST, SMTP_PORT, SMTP_PASSWORD (or BREVO_API_KEY),
// SITE_URL, ACADEMY_EMAIL (optional). For Namecheap Private Email: SMTP_HOST=mail.privateemail.com, SMTP_PORT=465.
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided automatically.
// Deploy with "Verify JWT" turned OFF: anyone filling in the public form calls it.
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

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405)
  // read the body as text first so a bad request can be logged
  const raw = await req.text()
  let id: string | undefined
  try { id = JSON.parse(raw || '{}')?.application_id } catch { /* not JSON */ }
  id = id ?? new URL(req.url).searchParams.get('application_id') ?? undefined
  if (!id || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id.trim())) {
    console.error('tutor-application-received: no application_id', { contentType: req.headers.get('content-type'), body: raw.slice(0, 200) })
    return json({ error: 'application_id required' }, 400)
  }
  id = id.trim()
  console.log('tutor-application-received: sending for', id)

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
})
