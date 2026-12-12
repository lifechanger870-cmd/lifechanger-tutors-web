import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase } from '@/lib/supabase'
import { nudgeEmails } from '@/lib/emails'

export type PayKind = 'plan' | 'course' | 'booking'

async function callPaystack<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke('paystack', { body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } })
  if (error) {
    let msg = error.message
    try { const ctx = (error as { context?: Response }).context; if (ctx) msg = (await ctx.json()).error ?? msg } catch { /* keep msg */ }
    if (/Failed to send a request|Failed to fetch/i.test(msg)) msg = 'Online payment isn’t available right now. Please try again shortly or contact the academy.'
    throw new Error(msg)
  }
  return data as T
}

/** Start a Paystack checkout and send the browser to it. */
export function useCheckout() {
  return useMutation({
    mutationFn: async (v: { kind: PayKind; id: string }) => {
      const r = await callPaystack<{ authorization_url?: string; paid_with_credit?: boolean; reference: string }>({ action: 'initialize', kind: v.kind, id: v.id })
      // fully covered by lesson credit: straight to the result page
      window.location.assign(r.paid_with_credit ? `/student/payment?reference=${encodeURIComponent(r.reference)}` : r.authorization_url!)
      // keep the button busy while the browser leaves the page
      await new Promise(() => undefined)
    },
  })
}

export interface VerifyResult { status: string; result: string; purpose: 'plan' | 'course' | 'tutoring'; description: string; amount_kobo: number; credit_kobo?: number }

/** Lesson credit the student can spend now (applied automatically at checkout). */
export const useMyCredit = (enabled = true) => useQuery({ queryKey: ['my-credit'], enabled, queryFn: async () => {
  const { data, error } = await supabase.rpc('my_credit')
  if (error) throw new Error(error.message)
  return Number(data ?? 0)
} })

/** Expire overdue lesson requests and send reminders (also runs on a schedule when available). Never throws. */
export function runBookingDeadlines() {
  supabase.rpc('run_booking_deadlines').then(() => undefined, () => undefined)
  supabase.rpc('run_lesson_reminders').then(() => undefined, () => undefined)
}
export function useVerifyPayment(reference: string | null) {
  const qc = useQueryClient()
  return useQuery({
    queryKey: ['verify-payment', reference], enabled: !!reference, retry: 1, staleTime: Infinity,
    queryFn: async () => {
      const r = await callPaystack<VerifyResult>({ action: 'verify', reference })
      if (r.status === 'success') { qc.invalidateQueries(); nudgeEmails() }
      return r
    },
  })
}
