import { Link } from 'react-router-dom'
import { AlertTriangle, BookOpen, CheckCircle2, FileText, MonitorPlay, Users, Video } from 'lucide-react'
import { useInstructorCourses, type InstructorCourse } from '@/hooks/adminQueries'
import { useProfile } from '@/hooks/queries'
import { Card, CardBody, CardHeader } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Skeleton } from '@/components/ui/skeleton'
import { EmptyState, ErrorState, PageHeader } from '@/components/States'
import { greeting } from '@/lib/utils'

function Kpi({ icon: Icon, label, value }: { icon: typeof Users; label: string; value: string | number }) {
  return (
    <Card className="p-4">
      <div className="flex items-center gap-2 text-sm text-ink-muted"><Icon className="h-4 w-4 text-brand" aria-hidden />{label}</div>
      <div className="mt-1 font-display text-3xl font-extrabold text-navy">{value}</div>
    </Card>
  )
}

/** What still needs doing on a course, most important first. */
export function courseTodos(c: InstructorCourse) {
  const t: { icon: typeof Video; text: string }[] = []
  if (c.lessons === 0) t.push({ icon: BookOpen, text: 'Add the first module and lessons' })
  if (c.lessons_without_video > 0) t.push({ icon: Video, text: `${c.lessons_without_video} lesson${c.lessons_without_video === 1 ? '' : 's'} still need a video` })
  if (c.materials === 0) t.push({ icon: FileText, text: 'Upload notes or past questions' })
  if (c.tests === 0) t.push({ icon: MonitorPlay, text: 'Create a CBT practice test' })
  return t
}

export default function InstructorOverview() {
  const q = useInstructorCourses()
  const profile = useProfile().data
  if (q.error) return <ErrorState error={q.error} onRetry={() => q.refetch()} />
  const courses = q.data ?? []
  const sum = (k: keyof InstructorCourse) => courses.reduce((s, c) => s + Number(c[k] ?? 0), 0)
  const first = (profile?.full_name ?? '').split(' ')[0]

  return (
    <div className="space-y-6">
      <PageHeader title={`${greeting()}${first ? `, ${first}` : ''}`} subtitle="Build your courses and see how your students are doing." />
      {q.isLoading ? <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">{Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-24" />)}</div> : courses.length === 0 ? (
        <EmptyState icon={BookOpen} title="No courses assigned yet" body="When the academy adds you as an instructor on a course, it appears here and you can start adding lessons, notes and tests." />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <Kpi icon={BookOpen} label="My courses" value={courses.length} />
            <Kpi icon={Video} label="Lessons" value={sum('lessons')} />
            <Kpi icon={Users} label="Students" value={sum('students')} />
            <Kpi icon={MonitorPlay} label="CBT tests" value={sum('tests')} />
          </div>
          <Card>
            <CardHeader title="Your courses" action={<Link to="/instructor/courses" className="text-sm font-semibold text-brand hover:underline">All courses</Link>} />
            <CardBody>
              <ul className="divide-y divide-line">
                {courses.map((c) => {
                  const todos = courseTodos(c)
                  return (
                    <li key={c.id} className="flex flex-wrap items-start gap-4 py-4 first:pt-0 last:pb-0">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <Link to={`/instructor/courses/${c.id}`} className="font-display text-lg font-bold hover:text-brand">{c.title}</Link>
                          <Badge tone={c.is_published ? 'green' : 'grey'}>{c.is_published ? 'Live' : 'Draft'}</Badge>
                        </div>
                        <p className="text-sm text-ink-muted">{c.lessons} lessons · {c.materials} files · {c.tests} tests · {c.students} students · average progress {c.avg_completion}%</p>
                        {todos.length > 0 ? (
                          <ul className="mt-2 space-y-1">{todos.map((t) => <li key={t.text} className="flex items-center gap-2 text-sm text-amber-700"><AlertTriangle className="h-4 w-4" aria-hidden />{t.text}</li>)}</ul>
                        ) : <p className="mt-2 flex items-center gap-2 text-sm text-leaf-700"><CheckCircle2 className="h-4 w-4" aria-hidden />Everything’s in place</p>}
                      </div>
                      <Link to={`/instructor/courses/${c.id}`} className="rounded-xl border border-line px-4 py-2 text-sm font-semibold hover:bg-surface">Open</Link>
                    </li>
                  )
                })}
              </ul>
            </CardBody>
          </Card>
        </>
      )}
    </div>
  )
}
