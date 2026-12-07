import { Link } from 'react-router-dom'
import { BookOpen, ImageIcon } from 'lucide-react'
import { useInstructorCourses } from '@/hooks/adminQueries'
import { Card } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Progress } from '@/components/ui/progress'
import { Skeleton } from '@/components/ui/skeleton'
import { EmptyState, ErrorState, PageHeader } from '@/components/States'

export default function InstructorCourses() {
  const q = useInstructorCourses()
  return (
    <div>
      <PageHeader title="My Courses" subtitle="Courses the academy has assigned to you. The academy sets prices and decides when a course goes live." />
      {q.error ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : q.isLoading ? <Skeleton className="h-64" /> : (q.data ?? []).length === 0 ? (
        <EmptyState icon={BookOpen} title="No courses assigned yet" body="Ask the academy’s admin to add you as an instructor on a course." />
      ) : (
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {(q.data ?? []).map((c) => (
            <Link key={c.id} to={`/instructor/courses/${c.id}`} className="group">
              <Card className="h-full overflow-hidden transition-shadow group-hover:shadow-lg">
                {c.thumbnail_url ? <img src={c.thumbnail_url} alt="" className="h-36 w-full object-cover" /> : <div className="grid h-36 place-items-center bg-gradient-to-br from-navy to-brand text-white/60"><ImageIcon className="h-8 w-8" aria-hidden /></div>}
                <div className="space-y-2 p-5">
                  <div className="flex items-start justify-between gap-2"><h2 className="font-display text-lg font-bold group-hover:text-brand">{c.title}</h2><Badge tone={c.is_published ? 'green' : 'grey'}>{c.is_published ? 'Live' : 'Draft'}</Badge></div>
                  <p className="text-sm text-ink-muted">{c.modules} modules · {c.lessons} lessons · {c.materials} files · {c.tests} tests</p>
                  <Progress value={c.avg_completion} label={`Average student progress ${c.avg_completion}%`} />
                  <p className="text-xs text-ink-muted">{c.students} student{c.students === 1 ? '' : 's'} · average progress {c.avg_completion}%</p>
                </div>
              </Card>
            </Link>
          ))}
        </div>
      )}
    </div>
  )
}
