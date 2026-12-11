import { Link, useSearchParams } from 'react-router-dom'
import { CheckCircle2, Clock, XCircle } from 'lucide-react'
import { useVerifyPayment } from '@/hooks/payments'
import { Card } from '@/components/ui/card'
import { buttonClass } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { naira } from '@/lib/utils'

export default function PaymentResult() {
  const [params] = useSearchParams()
  const reference = params.get('reference') ?? params.get('trxref')
  const q = useVerifyPayment(reference)
  const r = q.data

  if (!reference) return <Card className="mx-auto max-w-lg p-8 text-center"><p>No payment to check.</p><Link to="/student/payments" className={buttonClass('primary', 'md', 'mt-4')}>My payments</Link></Card>
  if (q.isLoading) return <Card className="mx-auto max-w-lg space-y-4 p-8 text-center"><p className="font-semibold">Confirming your payment with Paystack…</p><Skeleton className="h-24" /></Card>

  const next = r?.purpose === 'tutoring' ? { to: '/student/bookings', label: 'Go to my bookings' }
    : r?.purpose === 'course' ? { to: '/student/courses', label: 'Start learning' } : { to: '/student/browse', label: 'Browse all courses' }

  if (r?.status === 'success') {
    const refund = r.result === 'fulfilled_refund_due'
    return (
      <Card className="mx-auto max-w-lg p-8 text-center">
        <span className="mx-auto grid h-16 w-16 place-items-center rounded-full bg-leaf/15 text-leaf-700"><CheckCircle2 className="h-9 w-9" aria-hidden /></span>
        <h1 className="mt-4 font-display text-2xl font-extrabold">Payment successful</h1>
        <p className="mt-2 text-ink-muted">{naira(r.amount_kobo)} for <b className="text-navy">{r.description}</b>{r.credit_kobo ? <> ({naira(r.credit_kobo)} paid with lesson credit)</> : null}.</p>
        <p className="mt-2 text-sm text-ink-muted">{refund ? 'That lesson time was taken just before your payment completed. The academy will refund you or help you rebook.'
          : r.purpose === 'tutoring' ? 'Your tutor has been asked to confirm the lesson. We’ll notify you.' : 'Your access is active now.'}</p>
        <div className="mt-6 flex flex-wrap justify-center gap-3"><Link to={next.to} className={buttonClass('primary')}>{next.label}</Link><Link to="/student/payments" className={buttonClass('outline')}>Receipts</Link></div>
        <p className="mt-4 text-xs text-ink-muted">Reference {reference}</p>
      </Card>
    )
  }
  const pending = !q.error && (r?.status === 'ongoing' || r?.status === 'pending' || r?.status === 'processing' || r?.status === 'queued')
  return (
    <Card className="mx-auto max-w-lg p-8 text-center">
      <span className={`mx-auto grid h-16 w-16 place-items-center rounded-full ${pending ? 'bg-amber-100 text-amber-700' : 'bg-red-50 text-red-700'}`}>{pending ? <Clock className="h-9 w-9" aria-hidden /> : <XCircle className="h-9 w-9" aria-hidden />}</span>
      <h1 className="mt-4 font-display text-2xl font-extrabold">{pending ? 'Payment still processing' : 'Payment not completed'}</h1>
      <p className="mt-2 text-ink-muted">{q.error ? (q.error as Error).message : pending ? 'Bank transfers can take a few minutes. We’ll unlock your access automatically once Paystack confirms it.' : `Paystack says: ${r?.result || r?.status}. You have not been charged for this attempt.`}</p>
      <div className="mt-6 flex flex-wrap justify-center gap-3">
        {pending && <button type="button" onClick={() => q.refetch()} className={buttonClass('primary')}>Check again</button>}
        <Link to={next.to === '/student/bookings' ? '/student/bookings' : '/student/subscriptions'} className={buttonClass(pending ? 'outline' : 'primary')}>Try again</Link>
      </div>
      <p className="mt-4 text-xs text-ink-muted">Reference {reference} · Need help? admin@lifechangertutors.com · 08061285313</p>
    </Card>
  )
}
