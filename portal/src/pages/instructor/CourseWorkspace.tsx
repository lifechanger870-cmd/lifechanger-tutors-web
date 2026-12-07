import { Link, useParams } from 'react-router-dom'
import { ArrowLeft, ExternalLink, MonitorPlay, Plus } from 'lucide-react'
import { useAdminCourse, useAdminExams } from '@/hooks/adminQueries'
import { Curriculum, Materials } from '@/pages/admin/CourseEditor'
import { Card, CardBody, CardHeader } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { buttonClass } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { ErrorState } from '@/components/States'
import { StudentsTable } from './StudentsTable'

export default function CourseWorkspace() {
  const { id } = useParams()
  const q = useAdminCourse(id)
  const exams = useAdminExams()
  if (q.error) return <ErrorState error={q.error} onRetry={() => q.refetch()} />
  if (q.isLoading) return <Skeleton className="h-96" />
  const c = q.data
  if (!c) return <ErrorState error={new Error('This course isn’t assigned to you.')} />
  const lessons = c.course_modules.reduce((s, m) => s + m.lessons.length, 0)
  const tests = (exams.data ?? []).filter((e) => e.course_id === c.id)

  return (
    <div className="space-y-6">
      <Link to="/instructor/courses" className="inline-flex items-center gap-2 text-sm font-semibold text-brand hover:underline"><ArrowLeft className="h-4 w-4" />My courses</Link>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-extrabold sm:text-3xl">{c.title}</h1>
          <p className="mt-1 text-ink-muted"><Badge tone={c.is_published ? 'green' : 'grey'}>{c.is_published ? 'Live — students can see it' : 'Draft — the admin publishes it when it’s ready'}</Badge><span className="ml-2">{c.course_modules.length} modules · {lessons} lessons</span></p>
        </div>
        {c.is_published && <a href={`/student/learn/${c.slug}`} target="_blank" rel="noreferrer" className={buttonClass('outline')}><ExternalLink className="h-4 w-4" />View as a student</a>}
      </div>
      {c.description && <p className="max-w-3xl text-ink-muted">{c.description}</p>}

      <Curriculum courseId={c.id} modules={c.course_modules} />
      <Materials courseId={c.id} modules={c.course_modules} />

      <Card>
        <CardHeader title="CBT tests for this course" action={<Link to={`/instructor/cbt/new?course=${c.id}`} className={buttonClass('primary', 'sm')}><Plus className="h-4 w-4" />New test</Link>} />
        <CardBody>
          {tests.length === 0 ? <p className="text-sm text-ink-muted">No tests yet. Students of this course can take any test you publish here.</p> : (
            <ul className="divide-y divide-line">
              {tests.map((e) => (
                <li key={e.id} className="flex items-center gap-3 py-2.5">
                  <MonitorPlay className="h-4 w-4 text-brand" aria-hidden />
                  <Link to={`/instructor/cbt/${e.id}`} className="flex-1 font-medium hover:text-brand">{e.title}</Link>
                  <span className="text-sm text-ink-muted">{e.questions[0]?.count ?? 0} questions</span>
                  <Badge tone={e.is_published ? 'green' : 'grey'}>{e.is_published ? 'Published' : 'Draft'}</Badge>
                </li>
              ))}
            </ul>
          )}
        </CardBody>
      </Card>

      <Card><CardHeader title="Students" /><StudentsTable courseId={c.id} /></Card>
    </div>
  )
}
