import { supabase } from './supabase'

/** Children registered by a parent log in with a username. Their login address is not a real mailbox. */
export const LEARNER_DOMAIN = 'learners.lifechangertutors.com'
export const USERNAME_RE = /^[a-z][a-z0-9._-]{2,29}$/
export const isLearnerEmail = (email?: string | null) => !!email && email.toLowerCase().endsWith('@' + LEARNER_DOMAIN)
/** "ada.okafor" → "ada.okafor@learners…"; a real email is left as it is. */
export const loginEmail = (v: string) => (v.includes('@') ? v.trim() : `${v.trim().toLowerCase()}@${LEARNER_DOMAIN}`)
export const usernameOf = (email?: string | null) => (isLearnerEmail(email) ? email!.split('@')[0]! : null)
/** Suggests a username from a child's name: "Ada Chioma Okafor" → "ada.okafor". */
export const suggestUsername = (name: string) => {
  const parts = name.toLowerCase().normalize('NFKD').replace(/[^a-z\s-]/g, '').split(/\s+/).filter(Boolean)
  if (!parts.length) return ''
  const u = parts.length > 1 ? `${parts[0]}.${parts[parts.length - 1]}` : parts[0]!
  return u.slice(0, 30)
}

export async function familyCall<T = Record<string, unknown>>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke('tutor-application-received', { body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } })
  if (error) {
    let msg = error.message
    try { const ctx = (error as { context?: Response }).context; if (ctx) msg = (await ctx.json()).error ?? msg } catch { /* keep msg */ }
    if (/failed to send a request|failed to fetch/i.test(msg)) msg = 'Couldn’t reach the server. Check your internet connection and try again.'
    throw new Error(msg)
  }
  return data as T
}
