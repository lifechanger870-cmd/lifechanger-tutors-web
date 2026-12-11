import { supabase } from '@/lib/supabase'

/** Ask the email function to send anything the database has queued (booking and payment emails).
 *  The database also wakes it by itself; this is a backup. Never throws. */
export function nudgeEmails() {
  setTimeout(() => {
    supabase.functions.invoke('tutor-application-received', { body: JSON.stringify({ action: 'outbox' }), headers: { 'Content-Type': 'application/json' } })
      .catch(() => undefined)
  }, 1500)
}
