import { CreditCard } from 'lucide-react'
import { usePayments } from '@/hooks/queries'
import { Card } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Skeleton } from '@/components/ui/skeleton'
import { EmptyState, ErrorState, PageHeader } from '@/components/States'
import { formatDateTime, naira } from '@/lib/utils'

const PURPOSE: Record<string, string> = { course: 'Course', package: 'Package', plan: 'Subscription plan', exam_package: 'Exam package', tutoring: 'Tutoring session' }
const TONE = { success: 'green', failed: 'red', abandoned: 'grey', reversed: 'amber', pending: 'amber' } as const

export default function Payments() {
  const q = usePayments()
  if (q.error) return <ErrorState error={q.error} onRetry={() => q.refetch()} />
  const list = q.data ?? []
  const total = list.filter((p) => p.status === 'success').reduce((s, p) => s + p.amount_kobo, 0)
  return (
    <div>
      <PageHeader title="Payments" subtitle="Every payment recorded on your account." action={list.length ? <Card className="px-4 py-2 text-sm"><span className="text-ink-muted">Total paid </span><b className="font-display text-lg">{naira(total)}</b></Card> : undefined} />
      {q.isLoading ? <Skeleton className="h-48" /> : list.length === 0 ? (
        <EmptyState icon={CreditCard} title="No payments yet" body="Payments for courses, plans and tutor sessions will be listed here with their reference numbers." />
      ) : (
        <Card className="overflow-x-auto">
          <table className="w-full min-w-[620px] text-left text-sm">
            <thead className="bg-surface text-xs uppercase tracking-wide text-ink-muted">
              <tr><th className="px-5 py-3">Date</th><th className="px-3">For</th><th className="px-3">Reference</th><th className="px-3">Method</th><th className="px-3 text-right">Amount</th><th className="px-5 text-right">Status</th></tr>
            </thead>
            <tbody className="divide-y divide-line">
              {list.map((p) => (
                <tr key={p.id}>
                  <td className="whitespace-nowrap px-5 py-3">{formatDateTime(p.paid_at ?? p.created_at)}</td>
                  <td className="px-3">{PURPOSE[p.purpose] ?? p.purpose}</td>
                  <td className="px-3 font-mono text-xs">{p.reference}</td>
                  <td className="px-3 capitalize">{p.channel?.replace('_', ' ') ?? '—'}</td>
                  <td className="whitespace-nowrap px-3 text-right font-semibold">{naira(p.amount_kobo)}</td>
                  <td className="px-5 text-right"><Badge tone={TONE[p.status]}>{p.status === 'pending' ? 'not completed' : p.status}</Badge></td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
    </div>
  )
}
