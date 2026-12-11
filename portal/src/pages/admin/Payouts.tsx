import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { Wallet } from 'lucide-react'
import { toast } from 'sonner'
import { PAYOUT_STATUS, useAdminPayouts, useUpdatePayout, type AdminPayout, type Payout } from '@/hooks/marketQueries'
import { Card } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Field, Input, Select } from '@/components/ui/input'
import { Dialog, Textarea } from '@/components/ui/dialog'
import { Skeleton } from '@/components/ui/skeleton'
import { EmptyState, ErrorState, PageHeader } from '@/components/States'
import { errorMessage, formatDateTime, naira } from '@/lib/utils'

export default function Payouts() {
  const [status, setStatus] = useState<Payout['status'] | ''>('')
  const q = useAdminPayouts(status)
  const upd = useUpdatePayout()
  const [act, setAct] = useState<{ p: AdminPayout; action: 'approve' | 'paid' | 'reject' } | null>(null)
  const [reference, setReference] = useState('')
  const [note, setNote] = useState('')
  const rows = q.data ?? []
  const waiting = rows.filter((p) => p.status === 'requested' || p.status === 'approved').reduce((s, p) => s + p.amount_kobo, 0)

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!act) return
    upd.mutate({ id: act.p.id, action: act.action, reference, note }, {
      onSuccess: () => { toast.success(act.action === 'paid' ? 'Marked as paid — the tutor has been notified' : act.action === 'approve' ? 'Approved' : 'Declined — the tutor has been notified'); setAct(null) },
      onError: (err) => toast.error(errorMessage(err)),
    })
  }

  return (
    <div>
      <PageHeader title="Tutor Payouts" subtitle="Tutors request their available earnings. Send the bank transfer, then mark it paid with the transfer reference." />
      <Card className="mb-5 flex flex-wrap items-center gap-3 p-4">
        <Select aria-label="Status" className="w-48" value={status} onChange={(e) => setStatus(e.target.value as Payout['status'] | '')}>
          <option value="">All payouts</option>{(Object.keys(PAYOUT_STATUS) as Payout['status'][]).map((s) => <option key={s} value={s}>{PAYOUT_STATUS[s].label}</option>)}
        </Select>
        {waiting > 0 && <span className="text-sm">To pay: <b className="text-navy">{naira(waiting)}</b></span>}
        <Link to="/admin/settings" className="ml-auto text-sm font-semibold text-brand hover:underline">Commission settings</Link>
      </Card>
      {q.error ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : q.isLoading ? <Skeleton className="h-64" /> : rows.length === 0 ? (
        <EmptyState icon={Wallet} title="No payout requests" body="Tutors request payouts from their Earnings page once they have completed lessons." />
      ) : (
        <Card className="overflow-x-auto">
          <table className="w-full min-w-[860px] text-left text-sm">
            <thead className="bg-surface text-xs uppercase tracking-wide text-ink-muted"><tr><th className="px-5 py-3">Tutor</th><th className="px-3 text-right">Amount</th><th className="px-3">Pay to</th><th className="px-3">Requested</th><th className="px-3">Status</th><th className="px-5" /></tr></thead>
            <tbody className="divide-y divide-line">
              {rows.map((p) => (
                <tr key={p.id} className="align-top">
                  <td className="px-5 py-3"><Link to={`/admin/tutors/${p.tutor_id}`} className="font-semibold hover:text-brand">{p.tutor_name || p.tutor_email}</Link><div className="text-xs text-ink-muted">{p.tutor_email}</div></td>
                  <td className="whitespace-nowrap px-3 py-3 text-right font-semibold tabular-nums">{naira(p.amount_kobo)}</td>
                  <td className="px-3 py-3"><b>{p.account_name}</b><div className="text-xs text-ink-muted">{p.bank_name} · <span className="font-mono">{p.account_number}</span></div>
                    {!p.bank_verified && <Badge tone="amber" className="mt-1">Bank not verified</Badge>}</td>
                  <td className="whitespace-nowrap px-3 py-3 text-ink-muted">{formatDateTime(p.requested_at)}</td>
                  <td className="px-3 py-3"><Badge tone={PAYOUT_STATUS[p.status].tone}>{PAYOUT_STATUS[p.status].label}</Badge>
                    {p.transfer_reference && <div className="mt-1 font-mono text-xs">{p.transfer_reference}</div>}
                    {p.admin_note && <div className="mt-1 max-w-[200px] text-xs text-ink-muted">{p.admin_note}</div>}</td>
                  <td className="px-5 py-3">
                    <div className="flex flex-wrap justify-end gap-1.5">
                      {p.status === 'requested' && <Button size="sm" variant="outline" onClick={() => { setAct({ p, action: 'approve' }); setNote('') }}>Approve</Button>}
                      {(p.status === 'requested' || p.status === 'approved') && <Button size="sm" onClick={() => { setAct({ p, action: 'paid' }); setReference(''); setNote('') }}>Mark paid</Button>}
                      {(p.status === 'requested' || p.status === 'approved') && <Button size="sm" variant="ghost" className="text-red-700" onClick={() => { setAct({ p, action: 'reject' }); setNote('') }}>Decline</Button>}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
      <Dialog open={!!act} onClose={() => setAct(null)} title={act?.action === 'paid' ? 'Mark payout as paid' : act?.action === 'approve' ? 'Approve payout' : 'Decline payout'}>
        <form onSubmit={submit} className="space-y-4">
          {act && <p className="text-ink-muted">{naira(act.p.amount_kobo)} to <b className="text-navy">{act.p.account_name}</b>, {act.p.bank_name} {act.p.account_number}.{act.action === 'paid' ? ' Send the transfer from the academy’s bank first, then enter its reference.' : ''}</p>}
          {act?.action === 'paid' && <Field label="Bank transfer reference"><Input required value={reference} onChange={(e) => setReference(e.target.value)} /></Field>}
          <Field label={act?.action === 'reject' ? 'Reason (sent to the tutor)' : 'Note (optional)'}><Textarea required={act?.action === 'reject'} rows={2} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
          <div className="flex justify-end gap-3"><Button type="button" variant="outline" onClick={() => setAct(null)}>Cancel</Button>
            <Button type="submit" variant={act?.action === 'reject' ? 'danger' : 'primary'} loading={upd.isPending}>{act?.action === 'paid' ? 'Mark paid' : act?.action === 'approve' ? 'Approve' : 'Decline'}</Button></div>
        </form>
      </Dialog>
    </div>
  )
}
