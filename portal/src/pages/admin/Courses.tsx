import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { BookOpen, Plus, Search } from 'lucide-react'
import { useAdminCourses, useLookups } from '@/hooks/adminQueries'
import { Card } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { buttonClass } from '@/components/ui/button'
import { Input, Select } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { EmptyState, ErrorState, PageHeader } from '@/components/States'
import { formatDate, naira } from '@/lib/utils'

export default function AdminCourses() {
  const q = useAdminCourses()
  const lookups = useLookups()
  const [text, setText] = useState('')
  const [programme, setProgramme] = useState('')
  const [status, setStatus] = useState('')
  const programmes = lookups.data?.programmes ?? []
  const progName = (id: string) => programmes.find((p) => p.id === id)?.name ?? ''

  const rows = useMemo(() => (q.data ?? []).filter((c) =>
    (!text || c.title.toLowerCase().includes(text.toLowerCase())) &&
    (!programme || c.programme_id === programme) &&
    (!status || (status === 'published') === c.is_published)), [q.data, text, programme, status])

  return (
    <div>
      <PageHeader title="Courses & Lessons" subtitle="Create courses, add lessons and videos, upload notes, and publish when ready."
        action={<Link to="/admin/courses/new" className={buttonClass('primary')}><Plus className="h-4 w-4" />New course</Link>} />
      <Card className="mb-5 flex flex-wrap gap-3 p-4">
        <label className="relative min-w-[220px] flex-1">
          <span className="sr-only">Search courses</span>
          <Search className="pointer-events-none absolute left-3 top-3.5 h-4 w-4 text-ink-muted" aria-hidden />
          <Input className="pl-9" placeholder="Search courses" value={text} onChange={(e) => setText(e.target.value)} />
        </label>
        <Select aria-label="Programme" className="w-48" value={programme} onChange={(e) => setProgramme(e.target.value)}>
          <option value="">All programmes</option>{programmes.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </Select>
        <Select aria-label="Status" className="w-40" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">Any status</option><option value="published">Published</option><option value="draft">Draft</option>
        </Select>
      </Card>
      {q.error ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : q.isLoading ? <Skeleton className="h-96" /> : rows.length === 0 ? (
        <EmptyState icon={BookOpen} title={q.data?.length ? 'No courses match' : 'No courses yet'} body="Create your first course, then add modules and lessons."
          action={<Link to="/admin/courses/new" className={buttonClass('primary')}>New course</Link>} />
      ) : (
        <Card className="overflow-x-auto">
          <table className="w-full min-w-[720px] text-left text-sm">
            <thead className="bg-surface text-xs uppercase tracking-wide text-ink-muted">
              <tr><th className="px-5 py-3">Course</th><th className="px-3">Programme</th><th className="px-3 text-right">Lessons</th><th className="px-3 text-right">Price</th><th className="px-3">Status</th><th className="px-5">Updated</th></tr>
            </thead>
            <tbody className="divide-y divide-line">
              {rows.map((c) => {
                const lessons = c.course_modules.reduce((s, m) => s + (m.lessons[0]?.count ?? 0), 0)
                return (
                  <tr key={c.id} className="hover:bg-surface/60">
                    <td className="px-5 py-3"><Link to={`/admin/courses/${c.id}`} className="font-semibold text-navy hover:text-brand">{c.title}</Link><div className="text-xs text-ink-muted">{c.course_type === 'exam' ? `Exam prep · ${c.exam_body ?? ''}` : c.course_type}</div></td>
                    <td className="px-3">{progName(c.programme_id)}</td>
                    <td className="px-3 text-right tabular-nums">{lessons}</td>
                    <td className="whitespace-nowrap px-3 text-right tabular-nums">{c.price_kobo ? naira(c.price_kobo) : 'Free'}</td>
                    <td className="px-3"><Badge tone={c.is_published ? 'green' : 'grey'}>{c.is_published ? 'Published' : 'Draft'}</Badge></td>
                    <td className="whitespace-nowrap px-5 text-ink-muted">{formatDate(c.updated_at)}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </Card>
      )}
    </div>
  )
}
