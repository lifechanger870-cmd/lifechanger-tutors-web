import { useEffect, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { CalendarClock, MapPin, Star, Video } from 'lucide-react'
import { toast } from 'sonner'
import { useBookings } from '@/hooks/queries'
import { runBookingDeadlines, useCheckout, useMyCredit } from '@/hooks/payments'
import { useQueryClient } from '@tanstack/react-query'
import { supabase } from '@/lib/supabase'
import { BOOKING_STATUS, bookingCode, useCancelMyBooking, useMyReviews, useReviewBooking } from '@/hooks/marketQueries'
import { Card } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Skeleton } from '@/components/ui/skeleton'
import { Button, buttonClass } from '@/components/ui/button'
import { Field } from '@/components/ui/input'
import { Dialog, Textarea } from '@/components/ui/dialog'
import { EmptyState, ErrorState, PageHeader } from '@/components/States'
import { cn, errorMessage, formatDateTime, formatTime, naira } from '@/lib/utils'
import type { Booking } from '@/lib/types'

const HELP = (code: string) => `mailto:admin@lifechangertutors.com?subject=${encodeURIComponent(`Help with booking ${code}`)}`

function ReviewForm({ b, onDone }: { b: Booking; onDone: () => void }) {
  const review = useReviewBooking()
  const [rating, setRating] = useState(5)
  const [comment, setComment] = useState('')
  return (
    <form onSubmit={(e: FormEvent) => { e.preventDefault(); review.mutate({ id: b.id, rating, comment }, { onSuccess: () => { toast.success('Thanks for your review'); onDone() }, onError: (err) => toast.error(errorMessage(err)) }) }} className="space-y-4">
      <fieldset>
        <legend className="mb-2 text-sm font-semibold">Your rating</legend>
        <div className="flex gap-1">{[1, 2, 3, 4, 5].map((n) => (
          <button key={n} type="button" aria-label={`${n} star${n > 1 ? 's' : ''}`} aria-pressed={rating === n} onClick={() => setRating(n)}>
            <Star className={cn('h-8 w-8', n <= rating ? 'fill-amber-400 text-amber-400' : 'text-line')} />
          </button>
        ))}</div>
      </fieldset>
      <Field label="Comment (optional)"><Textarea rows={3} value={comment} onChange={(e) => setComment(e.target.value)} placeholder="What went well?" /></Field>
      <div className="flex justify-end gap-3"><Button type="button" variant="outline" onClick={onDone}>Cancel</Button><Button type="submit" loading={review.isPending}>Submit review</Button></div>
    </form>
  )
}

export default function Bookings() {
  const q = useBookings()
  const reviews = useMyReviews()
  const cancel = useCancelMyBooking()
  const checkout = useCheckout()
  const credit = useMyCredit()
  const qc = useQueryClient()
  const [choosing, setChoosing] = useState<string | null>(null)
  useEffect(() => { runBookingDeadlines() }, [])
  const choose = async (id: string, choice: 'credit' | 'refund') => {
    setChoosing(id)
    const { error } = await supabase.rpc('choose_refund_option', { _booking: id, _choice: choice })
    setChoosing(null)
    if (error) { toast.error(error.message); return }
    toast.success(choice === 'credit' ? 'Lesson credit added — it’s used automatically at your next checkout' : 'Refund requested — the academy will send your money back')
    qc.invalidateQueries({ queryKey: ['bookings'] }); qc.invalidateQueries({ queryKey: ['my-credit'] })
  }
  const [tab, setTab] = useState<'upcoming' | 'past'>('upcoming')
  const [cancelling, setCancelling] = useState<Booking | null>(null)
  const [reason, setReason] = useState('')
  const [reviewing, setReviewing] = useState<Booking | null>(null)
  if (q.error) return <ErrorState error={q.error} onRetry={() => q.refetch()} />
  const now = new Date()
  const all = q.data ?? []
  const upcoming = all.filter((b) => new Date(b.ends_at) > now && !['cancelled', 'refunded', 'completed'].includes(b.status))
  const past = all.filter((b) => !upcoming.includes(b)).reverse()
  const shown = tab === 'upcoming' ? upcoming : past
  const reviewed = new Map<string, number>((reviews.data ?? []).map((r) => [r.booking_id, r.rating] as [string, number]))

  return (
    <div>
      <PageHeader title="My Tutor Bookings" subtitle="Your private lessons, online and in person." action={<Link to="/student/find-tutor" className={buttonClass('primary')}>Book a tutor</Link>} />
      {(credit.data ?? 0) > 0 && (
        <p className="mb-5 rounded-2xl bg-leaf/10 px-4 py-3 text-sm text-navy">You have <b>{naira(credit.data!)}</b> lesson credit. It’s applied automatically when you pay for a lesson, course or plan.</p>
      )}
      <div className="mb-5 flex gap-2" role="tablist">
        {(['upcoming', 'past'] as const).map((t) => (
          <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)}
            className={cn('h-10 rounded-full border px-4 text-sm font-semibold capitalize', tab === t ? 'border-navy bg-navy text-white' : 'border-line bg-white')}>{t} ({t === 'upcoming' ? upcoming.length : past.length})</button>
        ))}
      </div>
      {q.isLoading ? <Skeleton className="h-40" /> : shown.length === 0 ? (
        <EmptyState icon={CalendarClock} title={tab === 'upcoming' ? 'No upcoming sessions' : 'No past sessions'} body="Find a verified tutor by subject, level and location, and book by the hour."
          action={<Link to="/student/find-tutor" className={buttonClass('primary')}>Find a tutor</Link>} />
      ) : (
        <div className="space-y-4">
          {shown.map((b) => {
            const s = BOOKING_STATUS[b.status]
            const hours = (new Date(b.ends_at).getTime() - new Date(b.starts_at).getTime()) / 3_600_000
            const local = Intl.DateTimeFormat().resolvedOptions().timeZone
            const code = bookingCode(b.id)
            const canCancel = b.status === 'pending_payment' || (['pending_tutor_confirmation', 'confirmed'].includes(b.status) && new Date(b.starts_at).getTime() - now.getTime() > 86_400_000)
            return (
              <Card key={b.id} className="flex flex-wrap gap-5 p-5">
                <div className="grid h-16 w-16 shrink-0 place-items-center rounded-2xl bg-brand-50 text-center text-brand">
                  <div><div className="text-xs font-bold uppercase">{new Intl.DateTimeFormat('en-NG', { month: 'short', timeZone: b.timezone }).format(new Date(b.starts_at))}</div>
                    <div className="font-display text-2xl font-extrabold leading-none">{new Intl.DateTimeFormat('en-NG', { day: 'numeric', timeZone: b.timezone }).format(new Date(b.starts_at))}</div></div>
                </div>
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2"><h2 className="font-display text-lg font-bold">{b.subject}{b.level ? ` · ${b.level}` : ''}</h2><Badge tone={s.tone}>{s.label}</Badge></div>
                  <p className="text-sm text-ink-muted">with <Link to={`/student/tutors/${b.tutor_id}`} className="font-semibold hover:text-brand">{b.tutor_name}</Link> · booking {code}</p>
                  <p className="text-sm">{formatDateTime(b.starts_at, b.timezone)} – {formatTime(b.ends_at, b.timezone)} <span className="text-ink-muted">({b.timezone}{local !== b.timezone ? `; your time ${formatTime(b.starts_at, local)}` : ''})</span></p>
                  <p className="flex items-center gap-2 text-sm text-ink-muted">
                    {b.mode === 'online' ? <><Video className="h-4 w-4" aria-hidden />Online lesson</> : <><MapPin className="h-4 w-4" aria-hidden />{b.location_text ?? 'Home lesson'}</>}
                  </p>
                  {b.status === 'pending_payment' && (
                    <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
                      Pay <b>{naira(b.total_kobo)}</b> within 24 hours of booking to keep this time. Your tutor is asked to confirm as soon as payment goes through.
                    </p>
                  )}
                  {b.tutor_note && <p className="rounded-xl bg-surface p-3 text-sm"><b>From your tutor:</b> {b.tutor_note}</p>}
                  {b.cancel_reason && b.status !== 'pending_payment' && <p className="text-sm text-red-700">{b.cancel_reason}</p>}
                  {b.status === 'cancelled' && b.paid_at && b.refund_due && !b.refund_choice && (
                    <div className="rounded-xl border border-line bg-surface p-3 text-sm">
                      <p className="mb-2">You paid <b>{naira(b.total_kobo)}</b>. What would you like?</p>
                      <div className="flex flex-wrap gap-2">
                        <Button size="sm" loading={choosing === b.id} onClick={() => choose(b.id, 'credit')}>Use as lesson credit (instant)</Button>
                        <Button size="sm" variant="outline" disabled={choosing === b.id} onClick={() => choose(b.id, 'refund')}>Request a refund</Button>
                      </div>
                    </div>
                  )}
                  {b.refund_choice === 'credit' && <p className="text-sm text-leaf-700">Added to your lesson credit.</p>}
                  {b.refund_choice === 'refund' && b.refund_due && <p className="text-sm text-amber-700">Refund requested — the academy will send your money back.</p>}
                  {b.status === 'refunded' && <p className="text-sm text-ink-muted">Refunded.</p>}
                  {b.status === 'pending_tutor_confirmation' && b.accept_by && <p className="text-sm text-ink-muted">Your tutor has until {formatDateTime(b.accept_by, b.timezone)} to confirm. If they don’t, you can take lesson credit or a refund.</p>}
                  {reviewed.has(b.id) && <p className="text-sm text-amber-500">{'★'.repeat(reviewed.get(b.id)!)} <span className="text-ink-muted">you reviewed this lesson</span></p>}
                </div>
                <div className="flex flex-col items-end justify-between gap-3">
                  <div className="text-right"><div className="font-display text-xl font-extrabold">{naira(b.total_kobo)}</div><div className="text-xs text-ink-muted">{hours} hr × {naira(b.hourly_rate_kobo)}</div></div>
                  {b.status === 'pending_payment' && <Button size="sm" loading={checkout.isPending && checkout.variables?.id === b.id} onClick={() => checkout.mutate({ kind: 'booking', id: b.id }, { onError: (e) => toast.error(errorMessage(e)) })}>Pay {naira(b.total_kobo)}</Button>}
                  {b.mode === 'online' && b.status === 'confirmed' && (b.meeting_link
                    ? <a href={b.meeting_link} target="_blank" rel="noopener noreferrer" className={buttonClass('primary', 'sm')}>Join lesson</a>
                    : <span className="text-xs text-ink-muted">Your tutor will add the meeting link</span>)}
                  {(b.status === 'completed' || (['confirmed', 'in_progress'].includes(b.status) && new Date(b.ends_at) <= now)) && !reviewed.has(b.id) && <Button size="sm" onClick={() => setReviewing(b)}>Rate this lesson</Button>}
                  {canCancel && <button type="button" onClick={() => setCancelling(b)} className="text-sm font-semibold text-red-700 hover:underline">Cancel</button>}
                  {tab === 'upcoming' && !canCancel && b.status !== 'pending_payment' && <a href={HELP(code)} className="text-sm font-semibold text-brand hover:underline">Need to change it?</a>}
                </div>
              </Card>
            )
          })}
        </div>
      )}
      <Dialog open={!!cancelling} onClose={() => setCancelling(null)} title="Cancel this lesson?">
        <form onSubmit={(e: FormEvent) => { e.preventDefault(); if (cancelling) cancel.mutate({ id: cancelling.id, reason }, { onSuccess: () => { toast.success('Lesson cancelled'); setCancelling(null); setReason('') }, onError: (err) => toast.error(errorMessage(err)) }) }} className="space-y-4">
          <p className="text-ink-muted">{cancelling?.status === 'pending_payment' ? 'You haven’t paid yet, so nothing is charged.' : 'You’ve paid for this lesson. The academy will refund you.'}</p>
          <Field label="Reason (optional)"><Textarea rows={2} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
          <div className="flex justify-end gap-3"><Button type="button" variant="outline" onClick={() => setCancelling(null)}>Keep it</Button><Button type="submit" variant="danger" loading={cancel.isPending}>Cancel lesson</Button></div>
        </form>
      </Dialog>
      <Dialog open={!!reviewing} onClose={() => setReviewing(null)} title={`Rate your lesson with ${reviewing?.tutor_name ?? ''}`}>
        {reviewing && <ReviewForm b={reviewing} onDone={() => setReviewing(null)} />}
      </Dialog>
    </div>
  )
}
