// LifeChanger Tutors — Paystack checkout.
//
//   {"action":"initialize","kind":"plan"|"course"|"booking","id":"<uuid>"}  signed-in student → Paystack checkout URL
//   {"action":"verify","reference":"LCT-…"}                                   signed-in student back from checkout
// Lesson credit is applied automatically; if it covers everything, the item is unlocked without Paystack.
//   Paystack webhook (header x-paystack-signature)                            charge.success → unlock access
//
// Prices always come from the database. Access is granted only after Paystack confirms the payment,
// and each payment is fulfilled once (by whichever of webhook/verify arrives first).
//
// Deploy with the name "paystack" (URL …/functions/v1/paystack) and Verify JWT OFF — Paystack's webhook carries
// no Supabase login; student requests are checked inside.
// Secrets: PAYSTACK_SECRET_KEY (sk_test_… while testing, sk_live_… for real money), SITE_URL.
// Paystack dashboard → Settings → API Keys & Webhooks → Webhook URL: https://<project>.supabase.co/functions/v1/paystack
import { createClient } from 'npm:@supabase/supabase-js@2'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

const secret = () => {
  const s = Deno.env.get('PAYSTACK_SECRET_KEY')
  if (!s) throw new Error('Payments are not set up yet: add the PAYSTACK_SECRET_KEY secret')
  return s
}
const db = () => createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })

async function paystack(path: string, init: RequestInit = {}) {
  const res = await fetch(`https://api.paystack.co${path}`, {
    ...init, headers: { Authorization: `Bearer ${secret()}`, 'Content-Type': 'application/json', ...(init.headers ?? {}) },
  })
  const body = await res.json().catch(() => ({}))
  if (!res.ok || body.status === false) throw new Error(body.message || `Paystack error ${res.status}`)
  return body.data
}

async function hmacSha512Hex(key: string, message: string) {
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(key), { name: 'HMAC', hash: 'SHA-512' }, false, ['sign'])
  const sig = await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(message))
  return Array.from(new Uint8Array(sig), (b) => b.toString(16).padStart(2, '0')).join('')
}
function sameText(a: string, b: string) {
  if (a.length !== b.length) return false
  let d = 0
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return d === 0
}

/** Ask Paystack about a reference and unlock access if it was paid. */
async function settle(reference: string) {
  const data = await paystack(`/transaction/verify/${encodeURIComponent(reference)}`)
  const client = db()
  const gateway = { status: data.status, gateway_response: data.gateway_response, channel: data.channel, paid_at: data.paid_at, id: data.id }
  if (data.status === 'success') {
    if (data.currency && data.currency !== 'NGN') throw new Error('Unexpected currency')
    const { data: result, error } = await client.rpc('_paystack_fulfil', {
      _reference: reference, _amount_kobo: data.amount, _channel: data.channel ?? 'paystack', _paid_at: data.paid_at ?? new Date().toISOString(), _gateway: gateway,
    })
    if (error) throw new Error(error.message)
    console.log('paystack: settled', reference, result)
    return { status: 'success', result: result as string }
  }
  if (data.status === 'failed' || data.status === 'abandoned') {
    await client.rpc('_paystack_mark', { _reference: reference, _status: data.status, _gateway: gateway })
  }
  return { status: data.status as string, result: data.gateway_response as string }
}

async function signedInUser(req: Request) {
  const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '')
  const { data } = await db().auth.getUser(token)
  return data?.user ?? null
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405)
  const raw = await req.text()

  // ── Paystack webhook ──
  const signature = req.headers.get('x-paystack-signature')
  if (signature) {
    try {
      const expected = await hmacSha512Hex(secret(), raw)
      if (!sameText(expected, signature)) { console.error('paystack: bad webhook signature'); return new Response('invalid signature', { status: 401 }) }
      const event = JSON.parse(raw)
      if (event.event === 'charge.success' && event.data?.reference) await settle(String(event.data.reference))
      return new Response('ok', { status: 200 })
    } catch (e) {
      console.error('paystack: webhook error', (e as Error).message)
      return new Response('error', { status: 500 })   // Paystack retries
    }
  }

  // ── requests from the portal ──
  let input: { action?: string; kind?: string; id?: string; reference?: string } = {}
  try { input = JSON.parse(raw || '{}') ?? {} } catch { return json({ error: 'Invalid request' }, 400) }
  try {
    const user = await signedInUser(req)
    if (!user) return json({ error: 'Please sign in again' }, 401)

    if (input.action === 'initialize') {
      if (!['plan', 'course', 'booking'].includes(input.kind ?? '') || !/^[0-9a-f-]{36}$/i.test(input.id ?? '')) return json({ error: 'Invalid payment request' }, 400)
      const { data: rows, error } = await db().rpc('_paystack_start', { _user: user.id, _kind: input.kind, _id: input.id })
      if (error) return json({ error: error.message }, 400)
      const t = (rows as { reference: string; amount_kobo: number; email: string; description: string; credit_kobo: number }[])[0]
      if (t.amount_kobo === 0) {
        // lesson credit covers it all: no Paystack checkout needed
        const { data: result, error: fErr } = await db().rpc('_paystack_fulfil', { _reference: t.reference, _amount_kobo: 0, _channel: 'credit', _paid_at: new Date().toISOString(), _gateway: { paid_with: 'credit' } })
        if (fErr) return json({ error: fErr.message }, 400)
        console.log('paystack: paid with credit', t.reference, result)
        return json({ paid_with_credit: true, reference: t.reference, credit_kobo: t.credit_kobo, description: t.description })
      }
      const site = (Deno.env.get('SITE_URL') ?? new URL(req.headers.get('origin') ?? 'https://lifechangertutors.com').origin).replace(/\/$/, '')
      // a child's login address is not a real mailbox: Paystack's receipt goes to the parent's email instead
      let payEmail = t.email
      if (/@learners\.lifechangertutors\.com$/i.test(payEmail)) {
        const { data: real } = await db().rpc('_contact_email', { _email: payEmail })
        if (typeof real === 'string' && real) payEmail = real
      }
      const data = await paystack('/transaction/initialize', {
        method: 'POST',
        body: JSON.stringify({
          email: payEmail, amount: t.amount_kobo, currency: 'NGN', reference: t.reference,
          callback_url: `${site}/student/payment`,
          metadata: { kind: input.kind, item_id: input.id, user_id: user.id, description: t.description, student_login: t.email,
            credit_kobo: t.credit_kobo,
            custom_fields: [{ display_name: 'Payment for', variable_name: 'payment_for', value: t.description }] },
        }),
      })
      return json({ authorization_url: data.authorization_url, reference: t.reference, amount_kobo: t.amount_kobo, credit_kobo: t.credit_kobo, description: t.description })
    }

    if (input.action === 'verify') {
      const reference = (input.reference ?? '').trim()
      if (!/^LCT-[A-Z0-9-]+$/.test(reference)) return json({ error: 'Unknown payment reference' }, 400)
      const { data: own } = await db().from('payment_transactions').select('id, user_id, status, purpose, description, amount_kobo, credit_used_kobo').eq('reference', reference).maybeSingle()
      if (!own || own.user_id !== user.id) return json({ error: 'Payment not found' }, 404)
      const r = own.status === 'success' ? { status: 'success', result: 'already_fulfilled' } : await settle(reference)
      return json({ ...r, purpose: own.purpose, description: own.description, amount_kobo: own.amount_kobo + (own.credit_used_kobo ?? 0), credit_kobo: own.credit_used_kobo ?? 0 })
    }

    return json({ error: 'Unknown action' }, 400)
  } catch (e) {
    console.error('paystack: error', (e as Error).message)
    return json({ error: (e as Error).message }, 500)
  }
})
