import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { toast } from 'sonner'
import { ApplicationForm } from './ApplicationForm'
import { PAYOUT_STATUS, useEarnings, useRequestPayout } from '@/hooks/marketQueries'
import { Card, CardBody, CardHeader } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Field, Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { ErrorState, PageHeader } from '@/components/States'
import { errorMessage, formatDate, naira } from '@/lib/utils'

export function TutorProfile() {
  return (
    <div>
      <PageHeader title="My Profile & Subjects" subtitle="What students see when they find you. Changes show straight away." />
      <ApplicationForm submitLabel="Save profile" />
    </div>
  )
}

export function Earnings() {
  const q = useEarnings()
  const request = useRequestPayout()
  const [amount, setAmount] = useState('')
  if (q.error) return <ErrorState error={q.error} onRetry={() => q.refetch()} />
  if (q.isLoading || !q.data) return <Skeleton className="h-96" />
  const { balance: b, bank, lessons, payouts, commission_percent, min_payout_kobo } = q.data
  const open = payouts.some((p) => p.status === 'requested' || p.status === 'approved')
  const canRequest = !!bank && !open && b.available_kobo >= min_payout_kobo

  const submit = (e: FormEvent) => {
    e.preventDefault()
    const kobo = Math.round(Number(amount || b.available_kobo / 100) * 100)
    request.mutate(kobo, { onSuccess: () => { toast.success('Payout requested — the academy will process it soon'); setAmount('') }, onError: (err) => toast.error(errorMessage(err)) })
  }
  const tile = (label: string, value: number, note?: string, strong?: boolean) => (
    <Card className={`p-4 ${strong ? 'ring-2 ring-leaf' : ''}`}>
      <div className="text-sm text-ink-muted">{label}</div>
      <div className="mt-1 font-display text-2xl font-extrabold text-navy">{naira(value)}</div>
      {note && <div className="text-xs text-ink-muted">{note}</div>}
    </Card>
  )

  return (
    <div className="space-y-6">
      <PageHeader title="Earnings & Payouts" subtitle={`You keep ${100 - Number(commission_percent)}% of every completed lesson; LifeChanger Tutors keeps ${Number(commission_percent)}%.`} />
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
        {tile('Lesson fees', b.gross_kobo, 'completed lessons')}
        {tile('Academy commission', b.commission_kobo)}
        {tile('Your earnings', b.earned_kobo)}
        {tile('Paid out', b.paid_kobo, b.pending_kobo ? `${naira(b.pending_kobo)} being processed` : undefined)}
        {tile('Available', b.available_kobo, 'ready to withdraw', true)}
      </div>

      <Card>
        <CardHeader title="Request a payout" />
        <CardBody>
          {!bank ? (
            <p className="text-sm text-ink-muted">Add your bank account in <Link to="/tutor/profile" className="font-semibold text-brand">Profile & Subjects</Link> to receive payouts.</p>
          ) : (
            <form onSubmit={submit} className="flex flex-wrap items-end gap-3">
              <div className="w-56"><Field label="Amount (₦)" hint={`Minimum ${naira(min_payout_kobo)}`}><Input type="number" min={min_payout_kobo / 100} max={b.available_kobo / 100} step="0.01" value={amount} placeholder={String(b.available_kobo / 100)} onChange={(e) => setAmount(e.target.value)} disabled={!canRequest} /></Field></div>
              <Button type="submit" loading={request.isPending} disabled={!canRequest}>Request payout</Button>
              <p className="w-full text-sm text-ink-muted">Paid to <b className="text-navy">{bank.account_name}</b> · {bank.bank_name} · {bank.account_number}{bank.verified ? '' : ' (the academy checks new bank details before paying)'}
                {open ? ' · You have a payout being processed.' : b.available_kobo < min_payout_kobo ? ` · You need at least ${naira(min_payout_kobo)} available.` : ''}</p>
            </form>
          )}
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Payout history" />
        <CardBody>
          {payouts.length === 0 ? <p className="text-sm text-ink-muted">No payouts yet.</p> : (
            <ul className="divide-y divide-line text-sm">{payouts.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center gap-3 py-3">
                <span className="flex-1"><b>{naira(p.amount_kobo)}</b> <span className="text-ink-muted">· requested {formatDate(p.requested_at)}{p.paid_at ? ` · paid ${formatDate(p.paid_at)}` : ''}{p.transfer_reference ? ` · ref ${p.transfer_reference}` : ''}</span>
                  {p.admin_note && <span className="block text-xs text-ink-muted">{p.admin_note}</span>}</span>
                <Badge tone={PAYOUT_STATUS[p.status].tone}>{PAYOUT_STATUS[p.status].label}</Badge>
              </li>))}</ul>
          )}
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Completed lessons" />
        {lessons.length === 0 ? <CardBody><p className="text-sm text-ink-muted">Earnings appear here when you mark lessons as completed.</p></CardBody> : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[560px] text-left text-sm">
              <thead className="bg-surface text-xs uppercase tracking-wide text-ink-muted"><tr><th className="px-5 py-3">Lesson</th><th className="px-3">Date</th><th className="px-3 text-right">Fee</th><th className="px-3 text-right">Commission</th><th className="px-5 text-right">You earn</th></tr></thead>
              <tbody className="divide-y divide-line">{lessons.map((l) => (
                <tr key={l.id}><td className="px-5 py-3"><b>{l.subject}</b><span className="block text-xs text-ink-muted">{l.student}</span></td>
                  <td className="whitespace-nowrap px-3 text-ink-muted">{formatDate(l.starts_at)}</td>
                  <td className="px-3 text-right tabular-nums">{naira(l.total_kobo)}</td>
                  <td className="px-3 text-right tabular-nums text-ink-muted">{Number(l.commission_percent)}%</td>
                  <td className="px-5 text-right font-semibold tabular-nums">{naira(l.earning_kobo)}</td></tr>))}</tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  )
}
