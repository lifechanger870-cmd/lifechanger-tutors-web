import { useMemo } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft, CheckCircle2, ChevronLeft, ChevronRight, Circle, FileText, Lock, PlayCircle } from 'lucide-react'
import { toast } from 'sonner'
import {
  materialUrl, useCourse, useCourseProgress, useLessonMedia, useLessonProgress, useMaterials, useRecordProgress,
} from '@/hooks/queries'
import { Card } from '@/components/ui/card'
import { Button, buttonClass } from '@/components/ui/button'
import { Progress } from '@/components/ui/progress'
import { Skeleton } from '@/components/ui/skeleton'
import { ErrorState } from '@/components/States'
import { VideoPlayer } from '@/components/VideoPlayer'
import { cn, durationLabel, errorMessage, naira } from '@/lib/utils'
import { useCheckout } from '@/hooks/payments'
import type { LessonProgress } from '@/lib/types'

export default function CoursePlayer() {
  const { slug, lessonId } = useParams()
  const navigate = useNavigate()
  const course = useCourse(slug)
  const lp = useLessonProgress(course.data?.id)
  const cp = useCourseProgress()
  const materials = useMaterials()
  const record = useRecordProgress()
  const checkout = useCheckout()

  const lessons = useMemo(() => course.data?.course_modules.flatMap((m) => m.lessons) ?? [], [course.data])
  const progressById = new Map<string, LessonProgress>((lp.data ?? []).map((p) => [p.lesson_id, p]))
  const hasAccess = !!cp.data?.find((c) => c.course_id === course.data?.id)?.has_access
  const firstOpen = lessons.find((l) => !progressById.get(l.id)?.completed_at) ?? lessons[0]
  const current = lessons.find((l) => l.id === lessonId) ?? firstOpen
  const idx = current ? lessons.indexOf(current) : -1
  const media = useLessonMedia(current && (hasAccess || current.is_preview) ? current.id : undefined)
  const done = lessons.filter((l) => progressById.get(l.id)?.completed_at).length
  const lessonMaterials = (materials.data ?? []).filter((m) => m.course_id === course.data?.id)

  if (course.error) return <ErrorState error={course.error} onRetry={() => course.refetch()} />
  if (course.isLoading || cp.isLoading) return <div className="grid gap-6 lg:grid-cols-[1fr_340px]"><Skeleton className="aspect-video" /><Skeleton className="h-96" /></div>
  if (!course.data || !current) return <ErrorState error={new Error('This course has no lessons yet.')} />

  const go = (i: number) => { const l = lessons[i]; if (l) navigate(`/student/learn/${slug}/${l.id}`) }
  const canPlay = hasAccess || current.is_preview
  const isDone = !!progressById.get(current.id)?.completed_at

  const markComplete = () =>
    record.mutate({ lessonId: current.id, position: progressById.get(current.id)?.last_position_seconds ?? 0, watchedDelta: 0, completed: true }, {
      onSuccess: () => { toast.success('Lesson marked complete'); if (idx < lessons.length - 1) go(idx + 1) },
      onError: (e) => toast.error(errorMessage(e)),
    })

  const openMaterial = async (path: string) => {
    try { window.open(await materialUrl(path), '_blank', 'noopener') } catch (e) { toast.error(errorMessage(e)) }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link to="/student/courses" className="inline-flex items-center gap-2 text-sm font-semibold text-brand hover:underline"><ArrowLeft className="h-4 w-4" />My courses</Link>
        <div className="flex min-w-[220px] items-center gap-3 text-sm"><Progress value={lessons.length ? (done / lessons.length) * 100 : 0} label="Course progress" /><span className="whitespace-nowrap font-semibold">{done}/{lessons.length} lessons</span></div>
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-w-0 space-y-5">
          {canPlay ? (
            media.isLoading ? <Skeleton className="aspect-video w-full" /> : media.data ? (
              <VideoPlayer
                key={current.id}
                media={media.data}
                startAt={progressById.get(current.id)?.last_position_seconds ?? 0}
                onProgress={(position, delta) => record.mutate({ lessonId: current.id, position, watchedDelta: delta })}
                onEnded={() => record.mutate({ lessonId: current.id, position: 0, watchedDelta: 0, completed: true })}
              />
            ) : <div className="grid aspect-video place-items-center rounded-2xl bg-navy text-white/80">Video for this lesson is being uploaded.</div>
          ) : (
            <div className="grid aspect-video place-items-center rounded-2xl bg-[linear-gradient(135deg,#001D57,#0A4FA3)] p-6 text-center text-white">
              <div className="max-w-sm space-y-3">
                <Lock className="mx-auto h-8 w-8 text-leaf" aria-hidden />
                <h2 className="font-display text-xl font-bold">Enrol to watch this lesson</h2>
                <p className="text-sm text-[#C3D2EA]">Preview lessons are free. Buy this course or a subscription plan to unlock everything.</p>
                <div className="flex flex-wrap justify-center gap-2">
                  {course.data.price_kobo > 0 && (
                    <Button loading={checkout.isPending} onClick={() => checkout.mutate({ kind: 'course', id: course.data!.id }, { onError: (e) => toast.error(errorMessage(e)) })}>Buy for {naira(course.data.price_kobo)}</Button>
                  )}
                  <Link to="/student/subscriptions" className={buttonClass(course.data.price_kobo > 0 ? 'outline' : 'primary', 'md', course.data.price_kobo > 0 ? 'border-white/40 text-white hover:bg-white/10' : '')}>See plans</Link>
                </div>
              </div>
            </div>
          )}

          <Card className="space-y-4 p-5">
            <div className="text-xs font-semibold uppercase tracking-wide text-leaf-700">{course.data.title} · Lesson {idx + 1} of {lessons.length}</div>
            <h1 className="font-display text-2xl font-extrabold text-navy">{current.title}</h1>
            {current.description && <p className="text-ink-muted">{current.description}</p>}
            <div className="flex flex-wrap items-center gap-3">
              <Button variant="outline" size="sm" onClick={() => go(idx - 1)} disabled={idx <= 0}><ChevronLeft className="h-4 w-4" />Previous</Button>
              <Button variant="outline" size="sm" onClick={() => go(idx + 1)} disabled={idx >= lessons.length - 1}>Next<ChevronRight className="h-4 w-4" /></Button>
              <div className="flex-1" />
              {canPlay && (isDone
                ? <span className="inline-flex items-center gap-2 text-sm font-semibold text-leaf-700"><CheckCircle2 className="h-5 w-5" />Completed</span>
                : <Button size="sm" onClick={markComplete} loading={record.isPending}>Mark as complete</Button>)}
            </div>
          </Card>

          {hasAccess && lessonMaterials.length > 0 && (
            <Card className="p-5">
              <h2 className="mb-3 font-display text-lg font-bold">Notes and resources</h2>
              <ul className="divide-y divide-line">
                {lessonMaterials.map((m) => (
                  <li key={m.id} className="flex items-center justify-between gap-3 py-3">
                    <span className="flex items-center gap-3"><FileText className="h-5 w-5 text-brand" aria-hidden /><span className="font-medium">{m.title}</span></span>
                    {m.downloadable && <Button variant="outline" size="sm" onClick={() => openMaterial(m.storage_path)}>Open</Button>}
                  </li>
                ))}
              </ul>
            </Card>
          )}

          {course.data.objectives.length > 0 && (
            <Card className="p-5">
              <h2 className="mb-3 font-display text-lg font-bold">What you’ll learn</h2>
              <ul className="grid gap-2 sm:grid-cols-2">
                {course.data.objectives.map((o) => <li key={o} className="flex gap-2 text-sm"><CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-leaf-700" aria-hidden />{o}</li>)}
              </ul>
            </Card>
          )}
        </div>

        <aside className="lg:sticky lg:top-24 lg:self-start">
          <Card className="overflow-hidden">
            <div className="border-b border-line p-4"><h2 className="font-display font-bold">Course content</h2></div>
            <div className="max-h-[70vh] overflow-y-auto">
              {course.data.course_modules.map((m, mi) => (
                <div key={m.id}>
                  <div className="bg-surface px-4 py-2.5 text-xs font-bold uppercase tracking-wide text-ink-muted">Module {mi + 1} · {m.title}</div>
                  <ul>
                    {m.lessons.map((l) => {
                      const p = progressById.get(l.id); const active = l.id === current.id; const locked = !hasAccess && !l.is_preview
                      return (
                        <li key={l.id}>
                          <Link to={`/student/learn/${slug}/${l.id}`} aria-current={active ? 'true' : undefined}
                            className={cn('flex items-start gap-3 px-4 py-3 text-sm hover:bg-surface', active && 'bg-brand-50')}>
                            {p?.completed_at ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-leaf-700" aria-label="Completed" />
                              : locked ? <Lock className="mt-0.5 h-4 w-4 shrink-0 text-ink-muted" aria-label="Locked" />
                                : active ? <PlayCircle className="mt-0.5 h-4 w-4 shrink-0 text-brand" aria-hidden />
                                  : <Circle className="mt-0.5 h-4 w-4 shrink-0 text-line" aria-hidden />}
                            <span className="flex-1">
                              <span className={cn('block', active ? 'font-semibold text-navy' : 'text-navy')}>{l.title}</span>
                              <span className="text-xs text-ink-muted">{durationLabel(l.duration_seconds)}{l.is_preview && !hasAccess ? ' · Free preview' : ''}</span>
                            </span>
                          </Link>
                        </li>
                      )
                    })}
                  </ul>
                </div>
              ))}
            </div>
          </Card>
        </aside>
      </div>
    </div>
  )
}
