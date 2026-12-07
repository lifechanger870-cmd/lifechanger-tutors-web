import { useEffect, useState } from 'react'
import { Users } from 'lucide-react'
import { useInstructorCourses } from '@/hooks/adminQueries'
import { Card } from '@/components/ui/card'
import { Select } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { EmptyState, ErrorState, PageHeader } from '@/components/States'
import { StudentsTable } from './StudentsTable'

export default function InstructorStudents() {
  const q = useInstructorCourses()
  const [course, setCourse] = useState('')
  useEffect(() => { if (!course && q.data?.[0]) setCourse(q.data[0].id) }, [q.data, course])
  return (
    <div>
      <PageHeader title="My Students" subtitle="Progress and CBT scores for students in your courses."
        action={(q.data ?? []).length > 1 ? (
          <Select aria-label="Course" className="w-64" value={course} onChange={(e) => setCourse(e.target.value)}>
            {(q.data ?? []).map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
          </Select>
        ) : undefined} />
      {q.error ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : q.isLoading ? <Skeleton className="h-64" /> : !course ? (
        <EmptyState icon={Users} title="No courses assigned yet" body="Your students appear here once the academy assigns you a course." />
      ) : <Card><StudentsTable courseId={course} /></Card>}
    </div>
  )
}
