import { Users } from 'lucide-react'
import { useCourseStudents } from '@/hooks/adminQueries'
import { Badge } from '@/components/ui/badge'
import { Skeleton } from '@/components/ui/skeleton'
import { EmptyState, ErrorState } from '@/components/States'
import { formatDate } from '@/lib/utils'

export function StudentsTable({ courseId }: { courseId: string }) {
  const q = useCourseStudents(courseId)
  if (q.error) return <ErrorState error={q.error} onRetry={() => q.refetch()} />
  if (q.isLoading) return <Skeleton className="h-40" />
  const rows = q.data ?? []
  if (rows.length === 0) return <EmptyState icon={Users} title="No students yet" body="Students appear here once they buy this course, watch a lesson or take one of its tests." />
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[620px] text-left text-sm">
        <thead className="bg-surface text-xs uppercase tracking-wide text-ink-muted">
          <tr><th className="px-5 py-3">Student</th><th className="px-3">Progress</th><th className="px-3">Last active</th><th className="px-3 text-right">Tests</th><th className="px-5 text-right">Average score</th></tr>
        </thead>
        <tbody className="divide-y divide-line">
          {rows.map((s) => {
            const pct = s.total ? Math.round((s.completed / s.total) * 100) : 0
            return (
              <tr key={s.user_id}>
                <td className="px-5 py-3"><span className="font-semibold">{s.full_name}</span>{s.class_name && <span className="block text-xs text-ink-muted">{s.class_name}</span>}</td>
                <td className="px-3">
                  <div className="flex items-center gap-2"><div className="h-2 w-28 overflow-hidden rounded-full bg-surface"><div className="h-full rounded-full bg-leaf" style={{ width: `${pct}%` }} /></div><span className="tabular-nums text-ink-muted">{s.completed}/{s.total}</span></div>
                </td>
                <td className="whitespace-nowrap px-3 text-ink-muted">{s.last_active ? formatDate(s.last_active) : '—'}</td>
                <td className="px-3 text-right tabular-nums">{s.tests_taken}</td>
                <td className="px-5 text-right">{s.avg_score === null ? <span className="text-ink-muted">—</span> : <Badge tone={s.avg_score >= 50 ? 'green' : 'amber'}>{s.avg_score}%</Badge>}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
