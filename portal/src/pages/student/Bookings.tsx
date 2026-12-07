import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { CalendarClock, MapPin, Star, Video } from 'lucide-react'
import { toast } from 'sonner'
import { useBookings } from '@/hooks/queries'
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

const WA = (t: string) => `https://wa.me/2348061285313?text=${encodeURIComponent(t)}`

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
                      Pay <b>{naira(b.total_kobo)}</b> within 24 hours to keep this time. Online card payment is coming soon — for now, message the academy with your booking code <b>{code}</b> for payment details.
                    </p>
                  )}
                  {b.tutor_note && <p className="rounded-xl bg-surface p-3 text-sm"><b>From your tutor:</b> {b.tutor_note}</p>}
                  {b.cancel_reason && b.status !== 'pending_payment' && <p className="text-sm text-red-700">{b.cancel_reason}{b.refund_due ? ' · refund due — the academy will contact you' : ''}</p>}
                  {reviewed.has(b.id) && <p className="text-sm text-amber-500">{'★'.repeat(reviewed.get(b.id)!)} <span className="text-ink-muted">you reviewed this lesson</span></p>}
                </div>
                <div className="flex flex-col items-end justify-between gap-3">
                  <div className="text-right"><div className="font-display text-xl font-extrabold">{naira(b.total_kobo)}</div><div className="text-xs text-ink-muted">{hours} hr × {naira(b.hourly_rate_kobo)}</div></div>
                  {b.status === 'pending_payment' && <a href={WA(`Hello LifeChanger Tutors, I want to pay for tutor booking ${code}: ${b.subject} with ${b.tutor_name}, ${formatDateTime(b.starts_at, b.timezone)} (${naira(b.total_kobo)}).`)} target="_blank" rel="noopener noreferrer" className={buttonClass('primary', 'sm')}>Pay for this lesson</a>}
                  {b.mode === 'online' && b.status === 'confirmed' && (b.meeting_link
                    ? <a href={b.meeting_link} target="_blank" rel="noopener noreferrer" className={buttonClass('primary', 'sm')}>Join lesson</a>
                    : <span className="text-xs text-ink-muted">Your tutor will add the meeting link</span>)}
                  {b.status === 'completed' && !reviewed.has(b.id) && <Button size="sm" onClick={() => setReviewing(b)}>Rate this lesson</Button>}
                  {canCancel && <button type="button" onClick={() => setCancelling(b)} className="text-sm font-semibold text-red-700 hover:underline">Cancel</button>}
                  {tab === 'upcoming' && !canCancel && b.status !== 'pending_payment' && <a href={WA(`Hello LifeChanger Tutors, about booking ${code} (${b.subject} on ${formatDateTime(b.starts_at, b.timezone)}): I need help.`)} target="_blank" rel="noopener noreferrer" className="text-sm font-semibold text-brand hover:underline">Need to change it?</a>}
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
