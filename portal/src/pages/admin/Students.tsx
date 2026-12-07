import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { ChevronLeft, ChevronRight, Search, Users } from 'lucide-react'
import { useAdminUsers } from '@/hooks/adminQueries'
import { Card } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input, Select } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { EmptyState, ErrorState, PageHeader } from '@/components/States'
import { formatDate } from '@/lib/utils'
import type { AppRole } from '@/lib/types'

const PAGE = 25

export default function Students() {
  const [text, setText] = useState('')
  const [search, setSearch] = useState('')
  const [role, setRole] = useState<AppRole | ''>('')
  const [page, setPage] = useState(0)
  useEffect(() => { const t = setTimeout(() => { setSearch(text.trim()); setPage(0) }, 300); return () => clearTimeout(t) }, [text])
  const q = useAdminUsers(search, role || null, page, PAGE)
  const rows = q.data ?? []
  const total = rows[0]?.total_count ?? 0

  return (
    <div>
      <PageHeader title="Students & Parents" subtitle="Everyone with an account. Open a person to grant access, extend it or see their progress." />
      <Card className="mb-5 flex flex-wrap gap-3 p-4">
        <label className="relative min-w-[240px] flex-1">
          <span className="sr-only">Search by name, email or phone</span>
          <Search className="pointer-events-none absolute left-3 top-3.5 h-4 w-4 text-ink-muted" aria-hidden />
          <Input className="pl-9" placeholder="Search by name, email or phone" value={text} onChange={(e) => setText(e.target.value)} />
        </label>
        <Select aria-label="Role" className="w-48" value={role} onChange={(e) => { setRole(e.target.value as AppRole | ''); setPage(0) }}>
          <option value="">Everyone</option><option value="student">Students</option><option value="parent">Parents</option><option value="tutor">Tutors</option><option value="admin">Admins</option>
        </Select>
      </Card>
      {q.error ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : q.isLoading ? <Skeleton className="h-96" /> : rows.length === 0 ? (
        <EmptyState icon={Users} title={search ? 'No one matches that search' : 'No accounts yet'} body={search ? 'Check the spelling, or search by email or phone instead.' : 'People appear here when they register on the portal.'} />
      ) : (
        <Card className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-left text-sm">
            <thead className="bg-surface text-xs uppercase tracking-wide text-ink-muted">
              <tr><th className="px-5 py-3">Name</th><th className="px-3">Contact</th><th className="px-3">Class</th><th className="px-3">Role</th><th className="px-3">Access</th><th className="px-3">Joined</th><th className="px-5" /></tr>
            </thead>
            <tbody className={`divide-y divide-line ${q.isFetching ? 'opacity-60' : ''}`}>
              {rows.map((u) => (
                <tr key={u.id} className="hover:bg-surface/60">
                  <td className="px-5 py-3"><Link to={`/admin/students/${u.id}`} className="font-semibold text-navy hover:text-brand">{u.full_name || '(no name)'}</Link></td>
                  <td className="px-3"><div>{u.email}</div><div className="text-xs text-ink-muted">{u.phone}</div></td>
                  <td className="px-3">{u.class_name || u.education_level || '—'}</td>
                  <td className="px-3"><div className="flex flex-wrap gap-1">{u.roles.map((r) => <Badge key={r} tone={r === 'admin' ? 'navy' : r === 'student' ? 'blue' : 'grey'}>{r}</Badge>)}</div></td>
                  <td className="px-3">{u.active_access > 0 ? <Badge tone="green">{u.active_access} active</Badge> : <span className="text-ink-muted">None</span>}</td>
                  <td className="whitespace-nowrap px-3 text-ink-muted">{formatDate(u.created_at)}</td>
                  <td className="px-5 text-right"><Link to={`/admin/students/${u.id}`} className="font-semibold text-brand hover:underline">Open</Link></td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="flex items-center justify-between gap-3 border-t border-line px-5 py-3 text-sm">
            <span className="text-ink-muted">{page * PAGE + 1}–{page * PAGE + rows.length} of {total}</span>
            <div className="flex gap-2">
              <Button variant="outline" size="sm" disabled={page === 0} onClick={() => setPage((p) => p - 1)} aria-label="Previous page"><ChevronLeft className="h-4 w-4" /></Button>
              <Button variant="outline" size="sm" disabled={(page + 1) * PAGE >= total} onClick={() => setPage((p) => p + 1)} aria-label="Next page"><ChevronRight className="h-4 w-4" /></Button>
            </div>
          </div>
        </Card>
      )}
    </div>
  )
}
