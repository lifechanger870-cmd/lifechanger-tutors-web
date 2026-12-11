import { useEffect, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { CalendarClock, Search } from 'lucide-react'
import { toast } from 'sonner'
import { runBookingDeadlines } from '@/hooks/payments'
import { BOOKING_STATUS, useAdminBookings, useAdminUpdateBooking, useMarkBookingPaid, type AdminBookingRow } from '@/hooks/marketQueries'
import { Card } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Field, Input, Select } from '@/components/ui/input'
import { Dialog, Textarea } from '@/components/ui/dialog'
import { Skeleton } from '@/components/ui/skeleton'
import { EmptyState, ErrorState, PageHeader } from '@/components/States'
import { errorMessage, formatDateTime, formatTime, naira } from '@/lib/utils'
import type { BookingStatus } from '@/lib/types'

export default function TutorBookings() {
  const [status, setStatus] = useState<BookingStatus | ''>('')
  const [text, setText] = useState('')
  const [search, setSearch] = useState('')
  useEffect(() => { const t = setTimeout(() => setSearch(text.trim()), 300); return () => clearTimeout(t) }, [text])
  const q = useAdminBookings(status, search)
  useEffect(() => { runBookingDeadlines() }, [])
  const pay = useMarkBookingPaid()
  const upd = useAdminUpdateBooking()
  const [paying, setPaying] = useState<AdminBookingRow | null>(null)
  const [payForm, setPayForm] = useState({ reference: '', amount: '', channel: 'paystack_link' })
  const [acting, setActing] = useState<{ b: AdminBookingRow; action: 'cancel' | 'refunded' | 'complete' } | null>(null)
  const [note, setNote] = useState('')
  const rows = q.data ?? []
  const refundsDue = rows.filter((b) => b.refund_due && b.refund_choice === 'refund').length

  return (
    <div>
      <PageHeader title="Tutor Bookings" subtitle="Every lesson booked through the marketplace. Record payment here to send a booking to the tutor." />
      <Card className="mb-5 flex flex-wrap items-center gap-3 p-4">
        <label className="relative min-w-[240px] flex-1">
          <span className="sr-only">Search bookings</span>
          <Search className="pointer-events-none absolute left-3 top-3.5 h-4 w-4 text-ink-muted" aria-hidden />
          <Input className="pl-9" placeholder="Booking code, student or tutor" value={text} onChange={(e) => setText(e.target.value)} />
        </label>
        <Select aria-label="Status" className="w-52" value={status} onChange={(e) => setStatus(e.target.value as BookingStatus | '')}>
          <option value="">All bookings</option>{(Object.keys(BOOKING_STATUS) as BookingStatus[]).map((s) => <option key={s} value={s}>{BOOKING_STATUS[s].label}</option>)}
        </Select>
        {refundsDue > 0 && <Badge tone="red">{refundsDue} refund{refundsDue > 1 ? 's' : ''} requested</Badge>}
      </Card>
      {q.error ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : q.isLoading ? <Skeleton className="h-80" /> : rows.length === 0 ? (
        <EmptyState icon={CalendarClock} title="No bookings" body="Bookings appear here as soon as a student requests a lesson." />
      ) : (
        <Card className="overflow-x-auto">
          <table className="w-full min-w-[900px] text-left text-sm">
            <thead className="bg-surface text-xs uppercase tracking-wide text-ink-muted"><tr><th className="px-5 py-3">Code</th><th className="px-3">Lesson</th><th className="px-3">Student</th><th className="px-3">Tutor</th><th className="px-3 text-right">Amount</th><th className="px-3">Status</th><th className="px-5" /></tr></thead>
            <tbody className="divide-y divide-line">
              {rows.map((b) => {
                const s = BOOKING_STATUS[b.status]
                return (
                  <tr key={b.id} className="align-top">
                    <td className="px-5 py-3 font-mono text-xs">{b.code}</td>
                    <td className="px-3 py-3"><b>{b.subject}</b>{b.level ? ` · ${b.level}` : ''}<div className="text-xs text-ink-muted">{formatDateTime(b.starts_at)} – {formatTime(b.ends_at)} · {b.mode}</div></td>
                    <td className="px-3 py-3"><Link to={`/admin/students/${b.student_id}`} className="font-medium hover:text-brand">{b.student_name || b.student_email}</Link><div className="text-xs text-ink-muted">{b.student_email}</div></td>
                    <td className="px-3 py-3"><Link to={`/admin/tutors/${b.tutor_id}`} className="font-medium hover:text-brand">{b.tutor_name}</Link></td>
                    <td className="whitespace-nowrap px-3 py-3 text-right font-semibold tabular-nums">{naira(b.total_kobo)}</td>
                    <td className="px-3 py-3"><Badge tone={s.tone}>{s.label}</Badge>{b.refund_due && b.refund_choice === 'refund' && <Badge tone="red" className="ml-1">Refund requested</Badge>}{b.refund_due && !b.refund_choice && <Badge tone="amber" className="ml-1">Student choosing credit/refund</Badge>}{b.refund_choice === 'credit' && <Badge tone="green" className="ml-1">Took credit</Badge>}{b.status === 'pending_tutor_confirmation' && b.accept_by && <div className="mt-1 text-xs text-ink-muted">Tutor must accept by {formatDateTime(b.accept_by)}</div>}{b.cancel_reason && <div className="mt-1 max-w-[200px] text-xs text-ink-muted">{b.cancel_reason}</div>}</td>
                    <td className="px-5 py-3">
                      <div className="flex flex-wrap justify-end gap-1.5">
                        {b.status === 'pending_payment' && <Button size="sm" onClick={() => { setPaying(b); setPayForm({ reference: '', amount: String(b.total_kobo / 100), channel: 'paystack_link' }) }}>Record payment</Button>}
                        {['confirmed', 'in_progress'].includes(b.status) && new Date(b.starts_at) <= new Date() && <Button size="sm" variant="outline" onClick={() => { setActing({ b, action: 'complete' }); setNote('') }}>Complete</Button>}
                        {b.refund_due && b.refund_choice !== 'credit' && <Button size="sm" variant="outline" onClick={() => { setActing({ b, action: 'refunded' }); setNote('') }}>Refund sent</Button>}
                        {!['completed', 'cancelled', 'refunded'].includes(b.status) && <Button size="sm" variant="ghost" className="text-red-700" onClick={() => { setActing({ b, action: 'cancel' }); setNote('') }}>Cancel</Button>}
                      </div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </Card>
      )}

      <Dialog open={!!paying} onClose={() => setPaying(null)} title={`Record payment · ${paying?.code ?? ''}`}>
        <form onSubmit={(e: FormEvent) => { e.preventDefault(); if (paying) pay.mutate({ id: paying.id, reference: payForm.reference.trim(), amountKobo: Math.round(Number(payForm.amount) * 100), channel: payForm.channel }, { onSuccess: () => { toast.success('Payment recorded — sent to the tutor to confirm'); setPaying(null) }, onError: (err) => toast.error(errorMessage(err)) }) }} className="space-y-4">
          <p className="text-sm text-ink-muted">{paying?.subject} with {paying?.tutor_name} for {paying?.student_name}. Check the money arrived first.</p>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Amount paid (₦)"><Input type="number" min={0} step="0.01" required value={payForm.amount} onChange={(e) => setPayForm({ ...payForm, amount: e.target.value })} /></Field>
            <Field label="Paid by"><Select value={payForm.channel} onChange={(e) => setPayForm({ ...payForm, channel: e.target.value })}><option value="paystack_link">Paystack link</option><option value="bank_transfer">Bank transfer</option><option value="cash">Cash</option></Select></Field>
          </div>
          <Field label="Payment reference"><Input required value={payForm.reference} onChange={(e) => setPayForm({ ...payForm, reference: e.target.value })} /></Field>
          <div className="flex justify-end gap-3"><Button type="button" variant="outline" onClick={() => setPaying(null)}>Cancel</Button><Button type="submit" loading={pay.isPending}>Record payment</Button></div>
        </form>
      </Dialog>
      <Dialog open={!!acting} onClose={() => setActing(null)} title={acting?.action === 'cancel' ? 'Cancel this booking?' : acting?.action === 'refunded' ? 'Refund sent?' : 'Mark as completed?'}>
        <form onSubmit={(e: FormEvent) => { e.preventDefault(); if (acting) upd.mutate({ id: acting.b.id, action: acting.action, note }, { onSuccess: () => { toast.success('Booking updated'); setActing(null) }, onError: (err) => toast.error(errorMessage(err)) }) }} className="space-y-4">
          <p className="text-ink-muted">{acting?.action === 'cancel' ? (acting.b.paid_at ? 'The student has paid, so the booking will be marked “refund due”. Both sides are notified.' : 'The student hasn’t paid; the time is released.') : acting?.action === 'refunded' ? `Confirm you have sent ${naira(acting.b.total_kobo)} back to the student (Paystack dashboard → Transactions → Refund, or bank transfer). The student is notified.` : 'Use this if the tutor taught the lesson but didn’t mark it.'}</p>
          {acting?.action === 'cancel' && <Field label="Reason"><Textarea required rows={2} value={note} onChange={(e) => setNote(e.target.value)} /></Field>}
          <div className="flex justify-end gap-3"><Button type="button" variant="outline" onClick={() => setActing(null)}>Back</Button><Button type="submit" variant={acting?.action === 'cancel' ? 'danger' : 'primary'} loading={upd.isPending}>Confirm</Button></div>
        </form>
      </Dialog>
    </div>
  )
}
