import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@/hooks/useAuth'
import type { BookingStatus } from '@/lib/types'
import { nudgeEmails } from '@/lib/emails'

async function unwrap<T>(p: PromiseLike<{ data: unknown; error: { message: string } | null }>): Promise<T> {
  const { data, error } = await p
  if (error) throw new Error(error.message)
  return data as T
}

export const SUBJECTS = ['Mathematics', 'Further Mathematics', 'English Language', 'Physics', 'Chemistry', 'Biology', 'Agricultural Science',
  'Economics', 'Government', 'Literature in English', 'Geography', 'Commerce', 'Financial Accounting', 'Civic Education', 'Christian Religious Studies',
  'Islamic Religious Studies', 'Basic Science', 'Basic Technology', 'Computer Studies', 'French', 'Hausa', 'Yoruba', 'Igbo', 'Verbal Reasoning',
  'Quantitative Reasoning']
export const LEVELS = ['Nursery', 'Primary', 'JSS', 'SSS', 'University', 'JAMB / UTME', 'WAEC / NECO', 'Common Entrance', 'Adult learners']
export const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

export type TeachingMethod = 'online' | 'physical' | 'both'
export type TutorStatus = 'submitted' | 'under_review' | 'approved' | 'rejected' | 'suspended'

export interface TutorCard {
  user_id: string; full_name: string; photo_url: string | null; city: string; state: string; area: string | null; qualification: string
  institution: string; bio: string; subjects: string[]; levels: string[]; experience_years: number; teaching_method: TeachingMethod
  rate_online_kobo: number | null; rate_physical_kobo: number | null; rating_avg: number | null; rating_count: number; total_count?: number
}
export interface AvailabilityWindow { weekday: number; start_time: string; end_time: string; mode: TeachingMethod }
export interface TutorPublic { profile: TutorCard | null; availability: AvailabilityWindow[]; reviews: { rating: number; comment: string | null; created_at: string; student: string }[] }

export interface MyTutorProfile extends TutorCard {
  phone: string; status: TutorStatus; review_note: string | null; missed_requests?: number; working_days: string | null; working_hours: string | null; approved_at: string | null
  is_listed?: boolean; pending_changes?: { full_name?: string; photo_url?: string | null; bio?: string } | null; pending_since?: string | null; changes_note?: string | null
}

// ───────── public / student ─────────
export function useSearchTutors(f: { subject: string; level: string; mode: string; city: string; q: string }, page: number, pageSize = 12) {
  return useQuery({
    queryKey: ['tutors', f, page], placeholderData: (prev) => prev,
    queryFn: () => unwrap<TutorCard[]>(supabase.rpc('search_tutors', {
      _subject: f.subject || null, _level: f.level || null, _mode: f.mode || null, _city: f.city || null, _q: f.q || null, _limit: pageSize, _offset: page * pageSize,
    })),
  })
}
export const useTutorPublic = (id: string | undefined) => useQuery({
  queryKey: ['tutor', id], enabled: !!id,
  queryFn: () => unwrap<TutorPublic>(supabase.rpc('tutor_public_profile', { _tutor: id! })),
})
export const useFreeSlots = (tutor: string | undefined, date: string, mode: string) => useQuery({
  queryKey: ['tutor-slots', tutor, date, mode], enabled: !!tutor && !!date,
  queryFn: () => unwrap<{ starts_at: string; mode: string }[]>(supabase.rpc('tutor_free_slots', { _tutor: tutor!, _date: date, _mode: mode || null })),
})

function useInvalidate(...keys: string[][]) {
  const qc = useQueryClient()
  return () => Promise.all(keys.map((k) => qc.invalidateQueries({ queryKey: k })))
}

export function useRequestBooking() {
  const done = useInvalidate(['bookings'], ['tutor-slots'], ['admin'])
  return useMutation({
    mutationFn: (v: { tutor: string; subject: string; level: string; mode: 'online' | 'physical'; startsAt: string; hours: number; notes: string; location: string }) =>
      unwrap<string>(supabase.rpc('request_booking', { _tutor: v.tutor, _subject: v.subject, _level: v.level, _mode: v.mode, _starts_at: v.startsAt, _hours: v.hours, _notes: v.notes, _location: v.location })),
    onSuccess: () => { nudgeEmails(); return done() },
  })
}
export function useCancelMyBooking() {
  const done = useInvalidate(['bookings'], ['tutor-slots'])
  return useMutation({ mutationFn: (v: { id: string; reason: string }) => unwrap(supabase.rpc('cancel_my_booking', { _booking: v.id, _reason: v.reason })), onSuccess: done })
}
export function useReviewBooking() {
  const done = useInvalidate(['bookings'], ['my-reviews'], ['tutor'])
  return useMutation({ mutationFn: (v: { id: string; rating: number; comment: string }) => unwrap(supabase.rpc('review_booking', { _booking: v.id, _rating: v.rating, _comment: v.comment })), onSuccess: done })
}
export const useMyReviews = () => {
  const { user } = useAuth()
  return useQuery({
    queryKey: ['my-reviews', user?.id], enabled: !!user,
    queryFn: () => unwrap<{ booking_id: string; rating: number; comment: string | null }[]>(supabase.from('tutor_reviews').select('booking_id, rating, comment').eq('student_id', user!.id)),
  })
}

// ───────── tutor (own) ─────────
export const useMyTutorProfile = () => {
  const { user } = useAuth()
  return useQuery({
    queryKey: ['tutor-me', user?.id], enabled: !!user,
    queryFn: async () => {
      const [profile, bank, docs, availability] = await Promise.all([
        unwrap<MyTutorProfile | null>(supabase.from('tutor_profiles').select('*').eq('user_id', user!.id).maybeSingle()),
        unwrap<{ bank_name: string; account_number: string; account_name: string; verified: boolean } | null>(supabase.from('tutor_bank_accounts').select('bank_name, account_number, account_name, verified').eq('user_id', user!.id).maybeSingle()),
        unwrap<TutorDoc[]>(supabase.from('tutor_documents').select('id, title, storage_path, kind, created_at').eq('user_id', user!.id).order('created_at')),
        unwrap<(AvailabilityWindow & { id: string })[]>(supabase.from('tutor_availability').select('id, weekday, start_time, end_time, mode').eq('tutor_id', user!.id).order('weekday').order('start_time')),
      ])
      return { profile, bank, docs, availability }
    },
  })
}
export function useSaveApplication() {
  const done = useInvalidate(['tutor-me'], ['tutors'])
  return useMutation({ mutationFn: (v: { profile: Record<string, unknown>; bank: Record<string, unknown> | null }) => unwrap(supabase.rpc('save_tutor_application', { _p: v.profile, _bank: v.bank })), onSuccess: done })
}
export type DocKind = 'cv' | 'certificate' | 'id' | 'other'
export const DOC_KINDS: Record<DocKind, string> = { cv: 'CV', certificate: 'Certificate', id: 'ID', other: 'Other' }
export interface TutorDoc { id: string; title: string; storage_path: string; kind: DocKind; created_at: string }
export async function uploadTutorDocument(userId: string, file: File, title: string, kind: DocKind = 'other') {
  const path = `${userId}/${Date.now()}-${file.name.replace(/[^\w.-]+/g, '_').slice(-80)}`
  const up = await supabase.storage.from('tutor-documents').upload(path, file, { contentType: file.type || undefined })
  if (up.error) throw new Error(up.error.message)
  await unwrap(supabase.rpc('add_tutor_document', { _title: title, _path: path, _kind: kind }))
}
export async function uploadTutorPhoto(userId: string, file: File) {
  const path = `${userId}/tutor-${Date.now()}.${(file.name.split('.').pop() || 'jpg').toLowerCase()}`
  const up = await supabase.storage.from('avatars').upload(path, file, { upsert: false, contentType: file.type || undefined })
  if (up.error) throw new Error(up.error.message)
  return supabase.storage.from('avatars').getPublicUrl(path).data.publicUrl
}
export async function documentUrl(path: string) {
  const { data, error } = await supabase.storage.from('tutor-documents').createSignedUrl(path, 300)
  if (error) throw new Error(error.message)
  return data.signedUrl
}
export function useDeleteDocument() {
  const done = useInvalidate(['tutor-me'])
  return useMutation({
    mutationFn: async (d: { id: string; storage_path: string }) => {
      await unwrap(supabase.from('tutor_documents').delete().eq('id', d.id))
      await supabase.storage.from('tutor-documents').remove([d.storage_path])
    },
    onSuccess: done,
  })
}
export function useSaveAvailability() {
  const done = useInvalidate(['tutor-me'], ['tutor-slots'])
  return useMutation({ mutationFn: (w: AvailabilityWindow[]) => unwrap(supabase.rpc('save_tutor_availability', { _windows: w })), onSuccess: done })
}

export interface TutorBooking {
  id: string; student_name: string; student_phone: string | null; subject: string; level: string | null; mode: 'online' | 'physical'
  starts_at: string; ends_at: string; total_kobo: number; status: BookingStatus; meeting_link: string | null; location_text: string | null
  notes: string | null; tutor_note: string | null; cancel_reason: string | null; rating: number | null; review: string | null; accept_by: string | null
}
export const useTutorBookings = () => useQuery({ queryKey: ['tutor-bookings'], queryFn: () => unwrap<TutorBooking[]>(supabase.rpc('tutor_bookings_detail')) })
export const useTutorOverview = () => useQuery({
  queryKey: ['tutor-bookings', 'overview'],
  queryFn: () => unwrap<{ total_bookings: number; requests: number; upcoming: number; completed: number; students: number; hours_taught: number; booked_value_kobo: number; rating_avg: number | null; rating_count: number }>(supabase.rpc('tutor_overview')),
})
export function useRespondBooking() {
  const done = useInvalidate(['tutor-bookings'])
  return useMutation({ mutationFn: (v: { id: string; accept: boolean; note: string; link: string }) => unwrap(supabase.rpc('tutor_respond_booking', { _booking: v.id, _accept: v.accept, _note: v.note, _meeting_link: v.link })), onSuccess: done })
}
export function useUpdateSession() {
  const done = useInvalidate(['tutor-bookings'])
  return useMutation({ mutationFn: (v: { id: string; link?: string; complete?: boolean }) => unwrap(supabase.rpc('tutor_update_session', { _booking: v.id, _meeting_link: v.link ?? null, _complete: !!v.complete })), onSuccess: done })
}

// ───────── admin ─────────
export interface AdminTutorRow {
  user_id: string; full_name: string; email: string; phone: string; city: string; subjects: string[]; levels: string[]; teaching_method: TeachingMethod
  status: TutorStatus; documents: number; has_cv: boolean; bank_verified: boolean; rating_avg: number | null; rating_count: number; created_at: string
  is_listed?: boolean; has_pending_changes?: boolean
}
export const useAdminTutors = (status: TutorStatus | '', search: string) => useQuery({
  queryKey: ['admin', 'tutors', status, search], placeholderData: (prev) => prev,
  queryFn: () => unwrap<AdminTutorRow[]>(supabase.rpc('admin_list_tutors', { _status: status || null, _search: search || null })),
})
export const useAdminTutor = (id: string | undefined) => useQuery({
  queryKey: ['admin', 'tutor', id], enabled: !!id,
  queryFn: async () => {
    const [profile, bank, docs, availability, reviews] = await Promise.all([
      unwrap<MyTutorProfile>(supabase.from('tutor_profiles').select('*').eq('user_id', id!).single()),
      unwrap<{ bank_name: string; account_number: string; account_name: string; verified: boolean } | null>(supabase.from('tutor_bank_accounts').select('bank_name, account_number, account_name, verified').eq('user_id', id!).maybeSingle()),
      unwrap<TutorDoc[]>(supabase.from('tutor_documents').select('id, title, storage_path, kind, created_at').eq('user_id', id!).order('created_at')),
      unwrap<AvailabilityWindow[]>(supabase.from('tutor_availability').select('weekday, start_time, end_time, mode').eq('tutor_id', id!).order('weekday').order('start_time')),
      unwrap<{ id: string; rating: number; comment: string | null; is_hidden: boolean; created_at: string }[]>(supabase.from('tutor_reviews').select('id, rating, comment, is_hidden, created_at').eq('tutor_id', id!).order('created_at', { ascending: false })),
    ])
    return { profile, bank, docs, availability, reviews }
  },
})
function useAdminDone() { const qc = useQueryClient(); return () => qc.invalidateQueries({ queryKey: ['admin'] }) }
export function useSetTutorStatus() {
  const done = useAdminDone()
  return useMutation({ mutationFn: (v: { id: string; status: TutorStatus; note: string }) => unwrap(supabase.rpc('admin_set_tutor_status', { _tutor: v.id, _status: v.status, _note: v.note })), onSuccess: done })
}
export function useSetTutorListed() {
  const done = useAdminDone()
  return useMutation({ mutationFn: (v: { id: string; listed: boolean }) => unwrap(supabase.rpc('admin_set_tutor_listed', { _tutor: v.id, _listed: v.listed })), onSuccess: done })
}
export function useReviewTutorChanges() {
  const done = useAdminDone()
  return useMutation({ mutationFn: (v: { id: string; approve: boolean; note?: string }) => unwrap(supabase.rpc('admin_review_tutor_changes', { _tutor: v.id, _approve: v.approve, _note: v.note ?? null })), onSuccess: done })
}
export function useVerifyBank() {
  const done = useAdminDone()
  return useMutation({ mutationFn: (v: { id: string; verified: boolean }) => unwrap(supabase.rpc('admin_verify_bank', { _tutor: v.id, _verified: v.verified })), onSuccess: done })
}
export function useHideReview() {
  const done = useAdminDone()
  return useMutation({ mutationFn: (v: { id: string; hidden: boolean }) => unwrap(supabase.rpc('admin_hide_review', { _review: v.id, _hidden: v.hidden })), onSuccess: done })
}
export interface AdminBookingRow {
  id: string; code: string; student_id: string; student_name: string; student_email: string; tutor_id: string; tutor_name: string; subject: string; level: string | null
  mode: 'online' | 'physical'; starts_at: string; ends_at: string; total_kobo: number; status: BookingStatus; refund_due: boolean; cancel_reason: string | null
  refund_choice: 'credit' | 'refund' | null; accept_by: string | null; paid_at: string | null; created_at: string
}
export const useAdminBookings = (status: BookingStatus | '', search: string) => useQuery({
  queryKey: ['admin', 'bookings', status, search], placeholderData: (prev) => prev,
  queryFn: () => unwrap<AdminBookingRow[]>(supabase.rpc('admin_list_bookings', { _status: status || null, _search: search || null })),
})
export function useMarkBookingPaid() {
  const done = useAdminDone()
  return useMutation({ mutationFn: (v: { id: string; reference: string; amountKobo: number; channel: string }) => unwrap(supabase.rpc('admin_mark_booking_paid', { _booking: v.id, _reference: v.reference, _amount_kobo: v.amountKobo, _channel: v.channel })), onSuccess: () => { nudgeEmails(); return done() } })
}
export function useAdminUpdateBooking() {
  const done = useAdminDone()
  return useMutation({ mutationFn: (v: { id: string; action: 'cancel' | 'refunded' | 'complete'; note?: string }) => unwrap(supabase.rpc('admin_update_booking', { _booking: v.id, _action: v.action, _note: v.note ?? null })), onSuccess: done })
}

/** "09:00:00" → "9:00 AM" */
export const clock = (t: string) => {
  const [h, m] = t.split(':').map(Number)
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`
}
export const TUTOR_STATUS: Record<TutorStatus, { label: string; tone: 'green' | 'blue' | 'amber' | 'red' | 'grey' }> = {
  submitted: { label: 'Submitted', tone: 'blue' }, under_review: { label: 'Under review', tone: 'amber' }, approved: { label: 'Approved', tone: 'green' },
  rejected: { label: 'Needs changes', tone: 'red' }, suspended: { label: 'Suspended', tone: 'red' },
}
export const BOOKING_STATUS: Record<BookingStatus, { label: string; tone: 'green' | 'blue' | 'amber' | 'red' | 'grey' }> = {
  pending_payment: { label: 'Awaiting payment', tone: 'amber' },
  pending_tutor_confirmation: { label: 'Awaiting tutor', tone: 'amber' },
  confirmed: { label: 'Confirmed', tone: 'green' },
  reschedule_requested: { label: 'Reschedule requested', tone: 'blue' },
  in_progress: { label: 'In progress', tone: 'blue' },
  completed: { label: 'Completed', tone: 'grey' },
  cancelled: { label: 'Cancelled', tone: 'red' },
  disputed: { label: 'Disputed', tone: 'red' },
  refunded: { label: 'Refunded', tone: 'grey' },
}
export const bookingCode = (id: string) => id.slice(0, 8).toUpperCase()

// ───────── public tutor applications (no account) ─────────
export interface TutorApplication {
  id: string; email: string; full_name: string; phone: string; photo_path: string | null; city: string; state: string; area: string | null
  qualification: string; institution: string; bio: string; subjects: string[]; levels: string[]; experience_years: number; teaching_method: TeachingMethod
  rate_online_kobo: number | null; rate_physical_kobo: number | null; working_days: string | null; working_hours: string | null
  bank_name: string | null; account_number: string | null; account_name: string | null; cv_path: string
  documents: { title: string; kind: DocKind; path: string }[]
  status: 'pending' | 'under_review' | 'approved' | 'rejected'; admin_note: string | null; reviewed_at: string | null; user_id: string | null
  received_email_at: string | null; decision_email_at: string | null; created_at: string
}
export const APPLICATION_STATUS: Record<TutorApplication['status'], { label: string; tone: 'green' | 'blue' | 'amber' | 'red' | 'grey' }> = {
  pending: { label: 'New', tone: 'blue' }, under_review: { label: 'Under review', tone: 'amber' }, approved: { label: 'Approved', tone: 'green' }, rejected: { label: 'Not accepted', tone: 'red' },
}

/** Upload one file for an application that hasn't been submitted yet. */
export async function uploadApplicationFile(appId: string, file: File, label: string) {
  const path = `applications/${appId}/${label}-${Date.now()}-${file.name.replace(/[^\w.-]+/g, '_').slice(-60)}`
  const { error } = await supabase.storage.from('tutor-documents').upload(path, file, { contentType: file.type || undefined, upsert: false })
  if (error) throw new Error(/mime|type/i.test(error.message) ? `${file.name}: use a PDF, Word document or photo` : /size|large/i.test(error.message) ? `${file.name} is too large (10 MB max)` : error.message)
  return path
}
export async function submitApplication(id: string, data: Record<string, unknown>) {
  await unwrap(supabase.rpc('submit_tutor_application', { _id: id, _a: data }))
  // the confirmation email is best-effort: the application is saved either way
  await sendApplicationReceived(id).catch(() => undefined)
}
export async function sendApplicationReceived(id: string) {
  const { data, error } = await supabase.functions.invoke('tutor-application-received', {
    body: JSON.stringify({ application_id: id }), headers: { 'Content-Type': 'application/json' },
  })
  if (error) {
    let msg = error.message
    try { const ctx = (error as { context?: Response }).context; if (ctx) msg = (await ctx.json()).error ?? msg } catch { /* keep msg */ }
    throw new Error(msg)
  }
  return data as { ok: boolean; skipped?: boolean }
}

export const useApplications = (status: TutorApplication['status'] | '') => useQuery({
  queryKey: ['admin', 'applications', status],
  queryFn: () => {
    let q = supabase.from('tutor_applications').select('*').order('created_at', { ascending: false }).limit(300)
    if (status) q = q.eq('status', status)
    return unwrap<TutorApplication[]>(q)
  },
})
export const useApplication = (id: string | undefined) => useQuery({
  queryKey: ['admin', 'application', id], enabled: !!id,
  queryFn: () => unwrap<TutorApplication>(supabase.from('tutor_applications').select('*').eq('id', id!).single()),
})
export function useApplicationStatus() {
  const done = useAdminDone()
  return useMutation({ mutationFn: (v: { id: string; status: 'pending' | 'under_review'; note?: string }) => unwrap(supabase.rpc('admin_set_application_status', { _id: v.id, _status: v.status, _note: v.note ?? null })), onSuccess: done })
}
export interface DecisionResult { ok: boolean; emailed: boolean; emailError?: string; login_email?: string; temporary_password?: string }
export function useDecideApplication() {
  const done = useAdminDone()
  return useMutation({
    mutationFn: async (v: { id: string; decision: 'approve' | 'reject'; note: string }): Promise<DecisionResult> => {
      const { data, error } = await supabase.functions.invoke('tutor-application-received', { body: JSON.stringify({ application_id: v.id, decision: v.decision, note: v.note }), headers: { 'Content-Type': 'application/json' } })
      if (error) {
        // the function's own message is in the response body
        let msg = error.message
        try { const ctx = (error as { context?: Response }).context; if (ctx) msg = (await ctx.json()).error ?? msg } catch { /* keep msg */ }
        if (/Failed to send a request|Failed to fetch/i.test(msg)) msg = `Couldn’t reach the “tutor-application-received” function in Supabase — check its URL ends in /tutor-application-received and look at its Logs for a startup error. (${msg})`
        throw new Error(msg)
      }
      return data as DecisionResult
    },
    onSuccess: done,
  })
}

// ───────── earnings and payouts ─────────
export interface Payout {
  id: string; amount_kobo: number; status: 'requested' | 'approved' | 'paid' | 'rejected'; bank_name: string; account_number: string; account_name: string
  transfer_reference: string | null; admin_note: string | null; requested_at: string; decided_at: string | null; paid_at: string | null
}
export interface Earnings {
  commission_percent: number; min_payout_kobo: number
  balance: { gross_kobo: number; commission_kobo: number; earned_kobo: number; paid_kobo: number; pending_kobo: number; available_kobo: number }
  bank: { bank_name: string; account_number: string; account_name: string; verified: boolean } | null
  lessons: { id: string; subject: string; student: string; starts_at: string; total_kobo: number; commission_percent: number; earning_kobo: number; completed_at: string | null }[]
  payouts: Payout[]
}
export const PAYOUT_STATUS: Record<Payout['status'], { label: string; tone: 'green' | 'blue' | 'amber' | 'red' | 'grey' }> = {
  requested: { label: 'Requested', tone: 'amber' }, approved: { label: 'Approved', tone: 'blue' }, paid: { label: 'Paid', tone: 'green' }, rejected: { label: 'Declined', tone: 'red' },
}
export const useEarnings = () => useQuery({ queryKey: ['tutor-earnings'], queryFn: () => unwrap<Earnings>(supabase.rpc('tutor_earnings')) })
export function useRequestPayout() {
  const done = useInvalidate(['tutor-earnings'])
  return useMutation({ mutationFn: (amountKobo: number) => unwrap<string>(supabase.rpc('request_payout', { _amount_kobo: amountKobo })), onSuccess: done })
}
export interface AdminPayout extends Payout { tutor_id: string; tutor_name: string; tutor_email: string; bank_verified: boolean; available_kobo: number }
export const useAdminPayouts = (status: Payout['status'] | '') => useQuery({
  queryKey: ['admin', 'payouts', status],
  queryFn: () => unwrap<AdminPayout[]>(supabase.rpc('admin_list_payouts', { _status: status || null })),
})
export function useUpdatePayout() {
  const done = useAdminDone()
  return useMutation({ mutationFn: (v: { id: string; action: 'approve' | 'paid' | 'reject'; reference?: string; note?: string }) => unwrap(supabase.rpc('admin_update_payout', { _id: v.id, _action: v.action, _reference: v.reference ?? null, _note: v.note ?? null })), onSuccess: done })
}
export const useCommission = () => useQuery({
  queryKey: ['admin', 'commission'],
  queryFn: async () => Number((await unwrap<{ value: unknown } | null>(supabase.from('app_settings').select('value').eq('key', 'tutor_commission_percent').maybeSingle()))?.value ?? 35),
})
export function useSetCommission() {
  const done = useAdminDone()
  return useMutation({ mutationFn: (percent: number) => unwrap(supabase.rpc('admin_set_commission', { _percent: percent })), onSuccess: done })
}

// ───────── removing a tutor ─────────
export interface RemovalCheck { name: string | null; upcoming_lessons: number; unpaid_requests: number; open_payouts: number; available_kobo: number; completed_lessons: number }
export const useRemovalCheck = (id: string | undefined, enabled: boolean) => useQuery({
  queryKey: ['admin', 'removal-check', id], enabled: !!id && enabled, staleTime: 0,
  queryFn: () => unwrap<RemovalCheck>(supabase.rpc('admin_tutor_removal_check', { _tutor: id! })),
})
export function useRemoveTutor() {
  const done = useAdminDone()
  return useMutation({
    mutationFn: async (v: { id: string; reason: string; settled: boolean }) => {
      const paths = await unwrap<string[]>(supabase.rpc('admin_remove_tutor', { _tutor: v.id, _reason: v.reason, _earnings_settled: v.settled }))
      if (paths?.length) await supabase.storage.from('tutor-documents').remove(paths)   // best effort: the records are already gone
    },
    onSuccess: done,
  })
}
