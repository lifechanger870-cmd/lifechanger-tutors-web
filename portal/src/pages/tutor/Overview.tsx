import { Link } from 'react-router-dom'
import { CalendarClock, CheckCircle2, Clock, Inbox, Star, Users, Globe } from 'lucide-react'
import { useMyTutorProfile, useTutorBookings, useTutorOverview } from '@/hooks/marketQueries'
import { useProfile } from '@/hooks/queries'
import { Card, CardBody, CardHeader } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { ErrorState, PageHeader } from '@/components/States'
import { cn, formatTime, greeting } from '@/lib/utils'

function Kpi({ icon: Icon, label, value, to }: { icon: typeof Users; label: string; value: string | number; to?: string }) {
  const body = (
    <Card className={cn('h-full p-4', to && 'transition-shadow hover:shadow-md')}>
      <div className="flex items-center gap-2 text-sm text-ink-muted"><Icon className="h-4 w-4 text-brand" aria-hidden />{label}</div>
      <div className="mt-1 font-display text-3xl font-extrabold text-navy">{value}</div>
    </Card>
  )
  return to ? <Link to={to}>{body}</Link> : body
}

const TZ = 'Africa/Lagos'
const dayKey = (d: Date) => d.toLocaleDateString('en-CA', { timeZone: TZ })

export default function TutorOverview() {
  const o = useTutorOverview()
  const b = useTutorBookings()
  const me = useMyTutorProfile()
  const first = (useProfile().data?.full_name ?? '').split(' ')[0]
  if (o.error) return <ErrorState error={o.error} onRetry={() => o.refetch()} />
  const d = o.data

  // this week, Monday to Sunday, in Lagos time
  const today = new Date()
  const lagosDow = new Date(today.toLocaleString('en-US', { timeZone: TZ })).getDay()
  const monday = new Date(today.getTime() - ((lagosDow + 6) % 7) * 86_400_000)
  const days = Array.from({ length: 7 }, (_, i) => new Date(monday.getTime() + i * 86_400_000))
  const sessions = (b.data ?? []).filter((x) => ['confirmed', 'in_progress', 'completed', 'pending_tutor_confirmation'].includes(x.status))
  const noAvailability = (me.data?.availability ?? []).length === 0

  return (
    <div className="space-y-6">
      <PageHeader title={`${greeting()}${first ? `, ${first}` : ''}`} subtitle="Your lessons, requests and reviews at a glance." />
      {me.data?.profile?.status === 'approved' && me.data.profile.is_listed === false && (
        <Card className="flex flex-wrap items-center gap-3 border-brand-50 bg-brand-50 p-4">
          <Globe className="h-5 w-5 text-brand" aria-hidden />
          <p className="flex-1 text-sm text-navy"><b>Your profile isn’t on the website yet.</b> Finish your photo, bio, subjects and availability; the academy will then publish you in Find a Tutor.</p>
        </Card>
      )}
      {noAvailability && !me.isLoading && (
        <Card className="flex flex-wrap items-center gap-3 border-amber-200 bg-amber-50 p-4">
          <Clock className="h-5 w-5 text-amber-700" aria-hidden />
          <p className="flex-1 text-sm text-amber-900"><b>Students can’t book you yet.</b> Add the days and times you’re free.</p>
          <Link to="/tutor/availability" className="rounded-xl bg-navy px-4 py-2 text-sm font-semibold text-white">Set availability</Link>
        </Card>
      )}
      {o.isLoading || !d ? <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">{Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-24" />)}</div> : (
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          <Kpi icon={Inbox} label="New requests" value={d.requests} to="/tutor/requests" />
          <Kpi icon={CalendarClock} label="Upcoming sessions" value={d.upcoming} to="/tutor/sessions" />
          <Kpi icon={CheckCircle2} label="Completed sessions" value={d.completed} />
          <Kpi icon={Users} label="Students taught" value={d.students} />
          <Kpi icon={Star} label="Average rating" value={d.rating_avg ? `${Number(d.rating_avg).toFixed(1)} ★` : '—'} to="/tutor/reviews" />
          <Kpi icon={Clock} label="Hours taught" value={Math.round(Number(d.hours_taught) * 10) / 10} />
          <Kpi icon={CalendarClock} label="Total bookings" value={d.total_bookings} />
          <Kpi icon={Star} label="Reviews" value={d.rating_count} to="/tutor/reviews" />
        </div>
      )}
      <Card>
        <CardHeader title="This week" action={<Link to="/tutor/sessions" className="text-sm font-semibold text-brand hover:underline">All sessions</Link>} />
        <CardBody>
          {b.isLoading ? <Skeleton className="h-40" /> : (
            <div className="grid gap-2 sm:grid-cols-7">
              {days.map((day) => {
                const items = sessions.filter((x) => dayKey(new Date(x.starts_at)) === dayKey(day)).sort((a, z) => a.starts_at.localeCompare(z.starts_at))
                const isToday = dayKey(day) === dayKey(today)
                return (
                  <div key={day.toISOString()} className={cn('min-h-[110px] rounded-2xl border p-2', isToday ? 'border-brand bg-brand-50' : 'border-line')}>
                    <div className="mb-2 text-xs font-bold uppercase text-ink-muted">{day.toLocaleDateString('en-NG', { weekday: 'short', day: 'numeric', timeZone: TZ })}</div>
                    <ul className="space-y-1.5">
                      {items.map((x) => (
                        <li key={x.id} className={cn('rounded-lg px-2 py-1.5 text-xs', x.status === 'pending_tutor_confirmation' ? 'bg-amber-100 text-amber-900' : x.status === 'completed' ? 'bg-surface text-ink-muted' : 'bg-leaf/15 text-navy')}>
                          <b>{formatTime(x.starts_at)}</b> {x.subject}<span className="block truncate">{x.student_name}{x.mode === 'physical' ? ' · in person' : ' · online'}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )
              })}
            </div>
          )}
        </CardBody>
      </Card>
    </div>
  )
}
