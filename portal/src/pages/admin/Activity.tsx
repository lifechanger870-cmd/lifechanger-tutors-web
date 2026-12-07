import { History } from 'lucide-react'
import { useAuditLog } from '@/hooks/adminQueries'
import { Card } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { EmptyState, ErrorState, PageHeader } from '@/components/States'
import { formatDateTime } from '@/lib/utils'

const LABELS: Record<string, string> = {
  record_payment: 'Recorded a payment', grant_access: 'Granted access', extend_access: 'Extended access', suspend_access: 'Suspended access',
  reactivate_access: 'Restored access', revoke_access: 'Revoked access', add_role: 'Gave a role', remove_role: 'Removed a role',
}
const describe = (d: Record<string, unknown>) => Object.entries(d ?? {}).filter(([, v]) => v !== null && v !== '').map(([k, v]) => `${k.replace(/_/g, ' ')}: ${typeof v === 'object' ? JSON.stringify(v) : String(v)}`).join(' · ')

export default function Activity() {
  const q = useAuditLog()
  return (
    <div>
      <PageHeader title="Activity Log" subtitle="Who did what in the admin area — payments recorded, access changed, roles granted." />
      {q.error ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : q.isLoading ? <Skeleton className="h-96" /> : (q.data ?? []).length === 0 ? (
        <EmptyState icon={History} title="Nothing yet" body="Admin actions appear here." />
      ) : (
        <Card className="divide-y divide-line">
          {(q.data ?? []).map((a) => (
            <div key={a.id} className="flex flex-wrap gap-x-4 gap-y-1 px-5 py-3 text-sm">
              <span className="w-40 shrink-0 text-ink-muted">{formatDateTime(a.created_at)}</span>
              <span className="min-w-0 flex-1"><b>{a.actor}</b> — {LABELS[a.action] ?? a.action.replace(/_/g, ' ')}<span className="block break-words text-xs text-ink-muted">{describe(a.details)}</span></span>
            </div>
          ))}
        </Card>
      )}
    </div>
  )
}
