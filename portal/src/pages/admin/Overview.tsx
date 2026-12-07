import { Link } from 'react-router-dom'
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { AlertTriangle, BookOpen, CalendarClock, CreditCard, GraduationCap, MonitorPlay, TrendingUp, Users, Wallet } from 'lucide-react'
import { useMonthly, useOverview, usePopularCourses } from '@/hooks/adminQueries'
import { Card, CardBody, CardHeader } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { buttonClass } from '@/components/ui/button'
import { ErrorState, PageHeader } from '@/components/States'
import { naira } from '@/lib/utils'

function Kpi({ icon: Icon, label, value, note, tone = 'text-brand' }: { icon: typeof Users; label: string; value: string | number; note?: string; tone?: string }) {
  return (
    <Card className="p-4">
      <div className="flex items-center gap-2 text-sm text-ink-muted"><Icon className={`h-4 w-4 ${tone}`} aria-hidden />{label}</div>
      <div className="mt-1 whitespace-nowrap font-display text-2xl font-extrabold text-navy sm:text-3xl">{value}</div>
      {note && <div className="mt-0.5 text-xs text-ink-muted">{note}</div>}
    </Card>
  )
}

const month = (iso: string) => new Date(iso + 'T00:00:00').toLocaleDateString('en-NG', { month: 'short' })

export default function AdminOverview() {
  const o = useOverview()
  const m = useMonthly(6)
  const pop = usePopularCourses()
  if (o.error) return <ErrorState error={o.error} onRetry={() => o.refetch()} />
  const d = o.data
  const chart = (m.data ?? []).map((r) => ({ month: month(r.month), revenue: Math.round(Number(r.revenue_kobo) / 100), students: r.registrations, enrolments: r.enrolments }))

  return (
    <div className="space-y-6">
      <PageHeader title="Overview" subtitle="How LifeChanger Tutors is doing today."
        action={<div className="flex gap-2"><Link to="/admin/payments?record=1" className={buttonClass('primary')}><CreditCard className="h-4 w-4" />Record a payment</Link><Link to="/admin/courses/new" className={buttonClass('outline')}>New course</Link></div>} />

      {o.isLoading || !d ? <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">{Array.from({ length: 8 }, (_, i) => <Skeleton key={i} className="h-24" />)}</div> : (
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          <Kpi icon={Users} label="Students" value={d.students} note={`+${d.new_students_30d} in the last 30 days`} />
          <Kpi icon={Wallet} label="Students with access" value={d.students_with_access} note={`${d.active_entitlements} active subscriptions`} tone="text-leaf-700" />
          <Kpi icon={TrendingUp} label="Revenue (30 days)" value={naira(d.revenue_30d_kobo)} note={`${naira(d.revenue_total_kobo)} all time`} tone="text-leaf-700" />
          <Kpi icon={AlertTriangle} label="Access ending in 7 days" value={d.expiring_7d} note="Remind these students to renew" tone="text-amber-600" />
          <Kpi icon={BookOpen} label="Published courses" value={d.courses_published} note={`${d.courses_draft} drafts · ${d.lessons} lessons`} />
          <Kpi icon={MonitorPlay} label="CBT tests taken" value={d.cbt_attempts} note={d.cbt_avg_score !== null ? `Average score ${d.cbt_avg_score}%` : `${d.exams_published} tests published`} />
          <Kpi icon={CalendarClock} label="Upcoming tutor sessions" value={d.bookings_upcoming} note={`${d.bookings_completed} completed`} />
          <Kpi icon={GraduationCap} label="Parents · Tutors" value={`${d.parents} · ${d.tutors}`} note={`${d.certificates} certificates issued`} />
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader title="Revenue by month" />
          <CardBody>
            {m.isLoading ? <Skeleton className="h-64" /> : (
              <div className="h-64" role="img" aria-label="Revenue by month for the last six months">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={chart} margin={{ top: 8, right: 8, left: 8, bottom: 0 }}>
                    <CartesianGrid stroke="#E3EAF1" vertical={false} />
                    <XAxis dataKey="month" tick={{ fontSize: 12, fill: '#4A5B7A' }} axisLine={false} tickLine={false} />
                    <YAxis tick={{ fontSize: 12, fill: '#4A5B7A' }} axisLine={false} tickLine={false} tickFormatter={(v: number) => v >= 1000 ? `₦${Math.round(v / 1000)}k` : `₦${v}`} width={56} />
                    <Tooltip formatter={(v) => [`₦${Number(v).toLocaleString('en-NG')}`, 'Revenue']} cursor={{ fill: '#F3F7FA' }} />
                    <Bar dataKey="revenue" fill="#60C000" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="New sign-ups and enrolments" />
          <CardBody>
            {m.isLoading ? <Skeleton className="h-64" /> : (
              <div className="h-64" role="img" aria-label="Sign-ups and enrolments by month">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={chart} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
                    <CartesianGrid stroke="#E3EAF1" vertical={false} />
                    <XAxis dataKey="month" tick={{ fontSize: 12, fill: '#4A5B7A' }} axisLine={false} tickLine={false} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 12, fill: '#4A5B7A' }} axisLine={false} tickLine={false} />
                    <Tooltip cursor={{ fill: '#F3F7FA' }} />
                    <Bar dataKey="students" name="Sign-ups" fill="#0875D1" radius={[6, 6, 0, 0]} />
                    <Bar dataKey="enrolments" name="Enrolments" fill="#001D57" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
            <div className="mt-3 flex gap-5 text-xs text-ink-muted"><span className="flex items-center gap-1.5"><span className="h-3 w-3 rounded bg-brand" />Sign-ups</span><span className="flex items-center gap-1.5"><span className="h-3 w-3 rounded bg-navy" />Enrolments</span></div>
          </CardBody>
        </Card>
      </div>

      <Card>
        <CardHeader title="Most studied courses" action={<Link to="/admin/courses" className="text-sm font-semibold text-brand hover:underline">All courses</Link>} />
        <CardBody>
          {pop.isLoading ? <Skeleton className="h-32" /> : (pop.data ?? []).length === 0 ? <p className="text-sm text-ink-muted">No courses yet.</p> : (
            <ul className="space-y-3">
              {(() => { const max = Math.max(1, ...(pop.data ?? []).map((c) => c.students)); return (pop.data ?? []).map((c) => (
                <li key={c.course_id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 sm:grid-cols-[220px_minmax(0,1fr)_auto]">
                  <Link to={`/admin/courses/${c.course_id}`} className="truncate font-medium hover:text-brand">{c.title}</Link>
                  <div className="order-3 col-span-2 h-2.5 overflow-hidden rounded-full bg-surface sm:order-none sm:col-span-1"><div className="h-full rounded-full bg-brand" style={{ width: `${(c.students / max) * 100}%` }} /></div>
                  <span className="whitespace-nowrap text-sm text-ink-muted">{c.students} student{c.students === 1 ? '' : 's'}</span>
                </li>)) })()}
            </ul>
          )}
        </CardBody>
      </Card>
    </div>
  )
}
