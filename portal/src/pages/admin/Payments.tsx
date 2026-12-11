import { useEffect, useState, type FormEvent } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { CreditCard, Plus, Search } from 'lucide-react'
import { toast } from 'sonner'
import { useAdminCourses, useAdminPayments, useLookups, useRecordPayment } from '@/hooks/adminQueries'
import { Card } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Field, Input, Select } from '@/components/ui/input'
import { Dialog } from '@/components/ui/dialog'
import { Skeleton } from '@/components/ui/skeleton'
import { EmptyState, ErrorState, PageHeader } from '@/components/States'
import { errorMessage, formatDateTime, naira } from '@/lib/utils'

/** Today's date in Lagos as YYYY-MM-DD, for the date input. */
const lagosToday = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Lagos' })

function RecordPaymentDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const lookups = useLookups()
  const courses = useAdminCourses()
  const record = useRecordPayment()
  const [email, setEmail] = useState('')
  const [kind, setKind] = useState<'plan' | 'course'>('plan')
  const [plan, setPlan] = useState('')
  const [course, setCourse] = useState('')
  const [amount, setAmount] = useState('')
  const [reference, setReference] = useState('')
  const [channel, setChannel] = useState('paystack_link')
  const [paidOn, setPaidOn] = useState(lagosToday())
  const [days, setDays] = useState('')

  const plans = (lookups.data?.plans ?? []).filter((p) => p.is_active)
  const chosenPlan = plans.find((p) => p.id === plan)
  const chosenCourse = (courses.data ?? []).find((c) => c.id === course)
  const listPrice = kind === 'plan' ? chosenPlan?.price_kobo : chosenCourse?.price_kobo
  const defaultDays = kind === 'plan' ? chosenPlan?.duration_days : chosenCourse?.access_days

  useEffect(() => { if (listPrice !== undefined) setAmount(String(listPrice / 100)) }, [listPrice])
  useEffect(() => {
    if (!open) { setEmail(''); setPlan(''); setCourse(''); setAmount(''); setReference(''); setDays(''); setPaidOn(lagosToday()); setChannel('paystack_link') }
  }, [open])

  const submit = (e: FormEvent) => {
    e.preventDefault()
    const value = Number(amount)
    if (!(value >= 0)) { toast.error('Enter the amount paid in naira.'); return }
    record.mutate({
      email: email.trim().toLowerCase(), plan: kind === 'plan' ? plan : null, course: kind === 'course' ? course : null,
      amountKobo: Math.round(value * 100), reference: reference.trim(), channel,
      // noon Lagos time on the chosen day, so the date never slips across midnight
      paidAt: `${paidOn}T12:00:00+01:00`, days: days ? Number(days) : null,
    }, {
      onSuccess: () => { toast.success('Payment recorded and access unlocked'); onClose() },
      onError: (err) => toast.error(errorMessage(err)),
    })
  }

  return (
    <Dialog open={open} onClose={onClose} title="Record a payment">
      <form onSubmit={submit} className="space-y-4">
        <p className="rounded-xl bg-brand-50 p-3 text-sm text-navy">Use this when a student pays through a Paystack link, bank transfer or cash. Check the payment in your Paystack dashboard first — this unlocks their access straight away.</p>
        <Field label="Student’s email" hint="The email they registered with on the portal"><Input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="off" /></Field>
        <div className="grid grid-cols-2 gap-2">
          {(['plan', 'course'] as const).map((k) => (
            <button key={k} type="button" aria-pressed={kind === k} onClick={() => setKind(k)}
              className={`rounded-xl border-2 px-3 py-2.5 text-left text-sm font-semibold ${kind === k ? 'border-brand bg-brand-50' : 'border-line'}`}>{k === 'plan' ? 'Subscription plan' : 'One course'}</button>
          ))}
        </div>
        {kind === 'plan' ? (
          <Field label="Plan paid for"><Select required value={plan} onChange={(e) => setPlan(e.target.value)}><option value="">Choose…</option>{plans.map((p) => <option key={p.id} value={p.id}>{p.name} · {naira(p.price_kobo)}</option>)}</Select></Field>
        ) : (
          <Field label="Course paid for"><Select required value={course} onChange={(e) => setCourse(e.target.value)}><option value="">Choose…</option>{(courses.data ?? []).map((c) => <option key={c.id} value={c.id}>{c.title} · {naira(c.price_kobo)}</option>)}</Select></Field>
        )}
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Amount paid (₦)"><Input type="number" min={0} step="0.01" required value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>
          <Field label="Date paid"><Input type="date" required value={paidOn} max={lagosToday()} onChange={(e) => setPaidOn(e.target.value)} /></Field>
          <Field label="Payment reference" hint="Paystack reference or bank transfer ID"><Input required value={reference} onChange={(e) => setReference(e.target.value)} placeholder="e.g. T123456789" /></Field>
          <Field label="Paid by"><Select value={channel} onChange={(e) => setChannel(e.target.value)}><option value="paystack_link">Paystack link</option><option value="bank_transfer">Bank transfer</option><option value="cash">Cash</option><option value="other">Other</option></Select></Field>
        </div>
        <Field label="Days of access" hint={defaultDays ? `Leave empty for the usual ${defaultDays} days` : 'Leave empty for the usual length'}><Input type="number" min={1} value={days} onChange={(e) => setDays(e.target.value)} /></Field>
        <div className="flex justify-end gap-3"><Button type="button" variant="outline" onClick={onClose}>Cancel</Button><Button type="submit" loading={record.isPending}>Record and unlock</Button></div>
      </form>
    </Dialog>
  )
}

export default function AdminPayments() {
  const [params, setParams] = useSearchParams()
  const [text, setText] = useState('')
  const [search, setSearch] = useState('')
  useEffect(() => { const t = setTimeout(() => setSearch(text.trim()), 300); return () => clearTimeout(t) }, [text])
  const q = useAdminPayments(search)
  const open = params.get('record') === '1'
  const setOpen = (v: boolean) => setParams(v ? { record: '1' } : {}, { replace: true })
  const rows = q.data ?? []
  const total = rows.filter((p) => p.status === 'success' || p.status === 'paid').reduce((s, p) => s + Number(p.amount_kobo), 0)

  return (
    <div>
      <PageHeader title="Payments" subtitle="Every payment, newest first. Online Paystack payments appear here automatically. Use Record a payment for bank transfers or cash."
        action={<Button onClick={() => setOpen(true)}><Plus className="h-4 w-4" />Record a payment</Button>} />
      <Card className="mb-5 flex flex-wrap items-center gap-3 p-4">
        <label className="relative min-w-[240px] flex-1">
          <span className="sr-only">Search payments</span>
          <Search className="pointer-events-none absolute left-3 top-3.5 h-4 w-4 text-ink-muted" aria-hidden />
          <Input className="pl-9" placeholder="Search by reference, name or email" value={text} onChange={(e) => setText(e.target.value)} />
        </label>
        {rows.length > 0 && <span className="text-sm text-ink-muted">{rows.length} shown · <b className="text-navy">{naira(total)}</b> paid</span>}
      </Card>
      {q.error ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : q.isLoading ? <Skeleton className="h-96" /> : rows.length === 0 ? (
        <EmptyState icon={CreditCard} title={search ? 'No payments match' : 'No payments yet'} body="When a student pays through a Paystack link, record it here to unlock their access." action={<Button onClick={() => setOpen(true)}>Record a payment</Button>} />
      ) : (
        <Card className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-left text-sm">
            <thead className="bg-surface text-xs uppercase tracking-wide text-ink-muted">
              <tr><th className="px-5 py-3">Date</th><th className="px-3">Student</th><th className="px-3">For</th><th className="px-3 text-right">Amount</th><th className="px-3">Channel</th><th className="px-3">Reference</th><th className="px-5">Status</th></tr>
            </thead>
            <tbody className="divide-y divide-line">
              {rows.map((p) => (
                <tr key={p.id}>
                  <td className="whitespace-nowrap px-5 py-3 text-ink-muted">{formatDateTime(p.paid_at ?? p.created_at)}</td>
                  <td className="px-3"><Link to={`/admin/students/${p.user_id}`} className="font-semibold hover:text-brand">{p.full_name || p.email}</Link><div className="text-xs text-ink-muted">{p.email}</div></td>
                  <td className="px-3">{p.purpose}</td>
                  <td className="whitespace-nowrap px-3 text-right font-semibold tabular-nums">{naira(p.amount_kobo)}</td>
                  <td className="px-3 capitalize">{(p.channel ?? '—').replace(/_/g, ' ')}</td>
                  <td className="px-3 font-mono text-xs">{p.reference}</td>
                  <td className="px-5"><Badge tone={p.status === 'success' || p.status === 'paid' ? 'green' : p.status === 'pending' ? 'grey' : 'red'}>{p.status === 'pending' ? 'not completed' : p.status}</Badge></td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
      <RecordPaymentDialog open={open} onClose={() => setOpen(false)} />
    </div>
  )
}
