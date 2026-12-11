import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { CalendarClock, Inbox, MapPin, Phone, Video } from 'lucide-react'
import { toast } from 'sonner'
import { runBookingDeadlines } from '@/hooks/payments'
import { BOOKING_STATUS, useRespondBooking, useTutorBookings, useUpdateSession, type TutorBooking } from '@/hooks/marketQueries'
import { Card } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Field, Input } from '@/components/ui/input'
import { Dialog, Textarea } from '@/components/ui/dialog'
import { Skeleton } from '@/components/ui/skeleton'
import { EmptyState, ErrorState, PageHeader } from '@/components/States'
import { cn, errorMessage, formatDateTime, formatTime, naira } from '@/lib/utils'

function SessionCard({ b, children }: { b: TutorBooking; children?: ReactNode }) {
  const s = BOOKING_STATUS[b.status]
  const hours = (new Date(b.ends_at).getTime() - new Date(b.starts_at).getTime()) / 3_600_000
  return (
    <Card className="flex flex-wrap gap-4 p-5">
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex flex-wrap items-center gap-2"><h2 className="font-display text-lg font-bold">{b.subject}{b.level ? ` · ${b.level}` : ''}</h2><Badge tone={s.tone}>{s.label}</Badge></div>
        <p className="text-sm">{b.student_name}</p>
        <p className="text-sm text-ink-muted">{formatDateTime(b.starts_at)} – {formatTime(b.ends_at)} · {hours} hr · {naira(b.total_kobo)}</p>
        <p className="flex items-center gap-2 text-sm text-ink-muted">{b.mode === 'online' ? <><Video className="h-4 w-4" aria-hidden />Online{b.meeting_link ? <a href={b.meeting_link} target="_blank" rel="noopener noreferrer" className="font-semibold text-brand hover:underline">meeting link</a> : ''}</> : <><MapPin className="h-4 w-4" aria-hidden />{b.location_text ?? 'Address shared when you accept'}</>}</p>
        {b.student_phone && <p className="flex items-center gap-2 text-sm text-ink-muted"><Phone className="h-4 w-4" aria-hidden /><a href={`tel:${b.student_phone}`} className="hover:text-brand">{b.student_phone}</a></p>}
        {b.notes && <p className="rounded-xl bg-surface p-3 text-sm"><b>Student’s note:</b> {b.notes}</p>}
        {b.status === 'pending_tutor_confirmation' && b.accept_by && <p className="text-sm font-semibold text-amber-700">Accept by {formatDateTime(b.accept_by)} — after that it’s cancelled automatically.</p>}
        {b.cancel_reason && <p className="text-sm text-red-700">{b.cancel_reason}</p>}
        {b.rating && <p className="text-sm">{'★'.repeat(b.rating)}<span className="text-ink-muted">{'★'.repeat(5 - b.rating)}</span> {b.review}</p>}
      </div>
      {children && <div className="flex flex-col items-end gap-2">{children}</div>}
    </Card>
  )
}

export function Requests() {
  const q = useTutorBookings()
  useEffect(() => { runBookingDeadlines() }, [])
  const respond = useRespondBooking()
  const [accepting, setAccepting] = useState<TutorBooking | null>(null)
  const [declining, setDeclining] = useState<TutorBooking | null>(null)
  const [note, setNote] = useState('')
  const [link, setLink] = useState('')
  const rows = (q.data ?? []).filter((b) => b.status === 'pending_tutor_confirmation').sort((a, z) => a.starts_at.localeCompare(z.starts_at))
  const done = (msg: string) => () => { toast.success(msg); setAccepting(null); setDeclining(null); setNote(''); setLink('') }

  return (
    <div>
      <PageHeader title="Booking Requests" subtitle="Paid lessons waiting for you to accept — you have up to 12 hours. Unanswered requests are cancelled automatically and count as missed." />
      {q.error ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : q.isLoading ? <Skeleton className="h-40" /> : rows.length === 0 ? (
        <EmptyState icon={Inbox} title="No new requests" body="When a student books and pays for a lesson with you, it appears here." />
      ) : (
        <div className="space-y-4">{rows.map((b) => (
          <SessionCard key={b.id} b={b}>
            <Button onClick={() => setAccepting(b)}>Accept</Button>
            <Button variant="ghost" className="text-red-700" onClick={() => setDeclining(b)}>Decline</Button>
          </SessionCard>
        ))}</div>
      )}
      <Dialog open={!!accepting} onClose={() => setAccepting(null)} title="Accept this lesson">
        <form onSubmit={(e: FormEvent) => { e.preventDefault(); if (accepting) respond.mutate({ id: accepting.id, accept: true, note, link }, { onSuccess: done('Lesson confirmed'), onError: (err) => toast.error(errorMessage(err)) }) }} className="space-y-4">
          {accepting?.mode === 'online' && <Field label="Meeting link (optional now)" hint="Google Meet or Zoom link starting with https://. You can add it later."><Input type="url" value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://meet.google.com/…" /></Field>}
          <Field label="Message to the student (optional)"><Textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
          <div className="flex justify-end gap-3"><Button type="button" variant="outline" onClick={() => setAccepting(null)}>Cancel</Button><Button type="submit" loading={respond.isPending}>Confirm lesson</Button></div>
        </form>
      </Dialog>
      <Dialog open={!!declining} onClose={() => setDeclining(null)} title="Decline this lesson?">
        <form onSubmit={(e: FormEvent) => { e.preventDefault(); if (declining) respond.mutate({ id: declining.id, accept: false, note, link: '' }, { onSuccess: done('Lesson declined'), onError: (err) => toast.error(errorMessage(err)) }) }} className="space-y-4">
          <p className="text-ink-muted">The student has paid. The academy will refund them or help them book someone else.</p>
          <Field label="Reason"><Textarea required rows={3} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
          <div className="flex justify-end gap-3"><Button type="button" variant="outline" onClick={() => setDeclining(null)}>Keep it</Button><Button type="submit" variant="danger" loading={respond.isPending}>Decline</Button></div>
        </form>
      </Dialog>
    </div>
  )
}

export function Sessions() {
  const q = useTutorBookings()
  const update = useUpdateSession()
  const [tab, setTab] = useState<'upcoming' | 'completed' | 'cancelled'>('upcoming')
  const [linkFor, setLinkFor] = useState<TutorBooking | null>(null)
  const [link, setLink] = useState('')
  const all = q.data ?? []
  const lists = {
    upcoming: all.filter((b) => ['confirmed', 'in_progress'].includes(b.status)).sort((a, z) => a.starts_at.localeCompare(z.starts_at)),
    completed: all.filter((b) => b.status === 'completed'),
    cancelled: all.filter((b) => ['cancelled', 'refunded', 'disputed'].includes(b.status)),
  }
  const now = Date.now()
  return (
    <div>
      <PageHeader title="My Sessions" subtitle="Confirmed lessons, and your history." />
      <div className="mb-5 flex flex-wrap gap-2" role="tablist">
        {(['upcoming', 'completed', 'cancelled'] as const).map((t) => (
          <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)}
            className={cn('h-10 rounded-full border px-4 text-sm font-semibold capitalize', tab === t ? 'border-navy bg-navy text-white' : 'border-line bg-white')}>{t} ({lists[t].length})</button>
        ))}
      </div>
      {q.error ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : q.isLoading ? <Skeleton className="h-40" /> : lists[tab].length === 0 ? (
        <EmptyState icon={CalendarClock} title={`No ${tab} sessions`} body={tab === 'upcoming' ? 'Lessons you accept appear here.' : 'Nothing here yet.'} />
      ) : (
        <div className="space-y-4">{lists[tab].map((b) => (
          <SessionCard key={b.id} b={b}>
            {tab === 'upcoming' && b.mode === 'online' && <Button size="sm" variant="outline" onClick={() => { setLinkFor(b); setLink(b.meeting_link ?? '') }}>{b.meeting_link ? 'Change link' : 'Add meeting link'}</Button>}
            {tab === 'upcoming' && new Date(b.starts_at).getTime() <= now && (
              <Button size="sm" loading={update.isPending} onClick={() => update.mutate({ id: b.id, complete: true }, { onSuccess: () => toast.success('Marked as completed'), onError: (e) => toast.error(errorMessage(e)) })}>Mark completed</Button>
            )}
          </SessionCard>
        ))}</div>
      )}
      <Dialog open={!!linkFor} onClose={() => setLinkFor(null)} title="Meeting link">
        <form onSubmit={(e: FormEvent) => { e.preventDefault(); if (linkFor) update.mutate({ id: linkFor.id, link }, { onSuccess: () => { toast.success('Link saved — the student has been notified'); setLinkFor(null) }, onError: (err) => toast.error(errorMessage(err)) }) }} className="space-y-4">
          <Field label="Google Meet or Zoom link"><Input type="url" required value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://…" /></Field>
          <div className="flex justify-end gap-3"><Button type="button" variant="outline" onClick={() => setLinkFor(null)}>Cancel</Button><Button type="submit" loading={update.isPending}>Save</Button></div>
        </form>
      </Dialog>
    </div>
  )
}

export function Reviews() {
  const q = useTutorBookings()
  const rows = (q.data ?? []).filter((b) => b.rating)
  const avg = rows.length ? rows.reduce((s, b) => s + (b.rating ?? 0), 0) / rows.length : 0
  return (
    <div>
      <PageHeader title="Student Reviews" subtitle={rows.length ? `${avg.toFixed(1)} ★ average from ${rows.length} review${rows.length === 1 ? '' : 's'}` : 'Students can review a lesson after you mark it completed.'} />
      {q.error ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : q.isLoading ? <Skeleton className="h-40" /> : rows.length === 0 ? (
        <EmptyState icon={CalendarClock} title="No reviews yet" body="Mark lessons as completed so students can rate them." />
      ) : <div className="space-y-4">{rows.map((b) => <SessionCard key={b.id} b={b} />)}</div>}
    </div>
  )
}
