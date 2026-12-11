import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Search } from 'lucide-react'
import { useCatalogue, useCourseProgress } from '@/hooks/queries'
import { Input, Select } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { Button, buttonClass } from '@/components/ui/button'
import { toast } from 'sonner'
import { useCheckout } from '@/hooks/payments'
import { EmptyState, ErrorState, PageHeader } from '@/components/States'
import { CourseThumb } from '@/components/CourseThumb'
import { errorMessage, naira } from '@/lib/utils'


export default function BrowseCourses() {
  const cat = useCatalogue()
  const checkout = useCheckout()
  const progress = useCourseProgress()
  const [q, setQ] = useState('')
  const [programme, setProgramme] = useState('')
  const [subject, setSubject] = useState('')
  const [exam, setExam] = useState('')
  const [type, setType] = useState('')
  const [maxPrice, setMaxPrice] = useState('')

  const access = new Set((progress.data ?? []).filter((p) => p.has_access).map((p) => p.course_id))
  const courses = cat.data ?? []
  const opts = useMemo(() => ({
    programmes: [...new Map(courses.filter((c) => c.programme).map((c) => [c.programme!.slug, c.programme!.name])).entries()],
    subjects: [...new Set(courses.map((c) => c.subject?.name).filter(Boolean) as string[])].sort(),
    exams: [...new Set(courses.map((c) => c.exam_body).filter(Boolean) as string[])].sort(),
  }), [courses])

  const shown = courses.filter((c) =>
    (!q || `${c.title} ${c.description} ${c.subject?.name ?? ''}`.toLowerCase().includes(q.toLowerCase())) &&
    (!programme || c.programme?.slug === programme) && (!subject || c.subject?.name === subject) &&
    (!exam || c.exam_body === exam) && (!type || c.course_type === type) && (!maxPrice || c.price_kobo <= Number(maxPrice)))

  if (cat.error) return <ErrorState error={cat.error} onRetry={() => cat.refetch()} />

  return (
    <div>
      <PageHeader title="Browse Courses" subtitle="Recorded lessons, notes and quizzes from Primary 1 to university." />
      <div className="mb-6 grid gap-3 rounded-2xl border border-line bg-white p-4 shadow-card md:grid-cols-3 xl:grid-cols-6">
        <label className="relative md:col-span-3 xl:col-span-2">
          <span className="sr-only">Search courses</span>
          <Search className="pointer-events-none absolute left-3 top-3.5 h-4 w-4 text-ink-muted" aria-hidden />
          <Input className="pl-9" placeholder="Search courses or subjects" value={q} onChange={(e) => setQ(e.target.value)} />
        </label>
        <Select aria-label="Education level" value={programme} onChange={(e) => setProgramme(e.target.value)}>
          <option value="">All levels</option>{opts.programmes.map(([s, n]) => <option key={s} value={s}>{n}</option>)}
        </Select>
        <Select aria-label="Subject" value={subject} onChange={(e) => setSubject(e.target.value)}>
          <option value="">All subjects</option>{opts.subjects.map((s) => <option key={s}>{s}</option>)}
        </Select>
        <Select aria-label="Examination body" value={exam} onChange={(e) => setExam(e.target.value)}>
          <option value="">Any exam</option>{opts.exams.map((s) => <option key={s}>{s}</option>)}
        </Select>
        <div className="grid grid-cols-2 gap-3">
          <Select aria-label="Course type" value={type} onChange={(e) => setType(e.target.value)}>
            <option value="">All types</option><option value="subject">Subject</option><option value="package">Package</option><option value="exam">Exam prep</option>
          </Select>
          <Select aria-label="Maximum price" value={maxPrice} onChange={(e) => setMaxPrice(e.target.value)}>
            <option value="">Any price</option><option value="250000">≤ ₦2,500</option><option value="500000">≤ ₦5,000</option><option value="1000000">≤ ₦10,000</option>
          </Select>
        </div>
      </div>

      {cat.isLoading ? (
        <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">{[0, 1, 2, 3, 4, 5].map((i) => <Skeleton key={i} className="h-80" />)}</div>
      ) : shown.length === 0 ? (
        <EmptyState icon={Search} title="No courses match" body="Try another level or subject, or clear your search." />
      ) : (
        <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
          {shown.map((c) => (
            <article key={c.id} className="flex flex-col overflow-hidden rounded-2xl border border-line bg-white shadow-card">
              <CourseThumb title={c.title} subject={c.subject?.name} programme={c.programme?.slug} src={c.thumbnail_url} />
              <div className="flex flex-1 flex-col gap-2 p-4">
                <span className="text-xs font-semibold uppercase tracking-wide text-leaf-700">{[c.class?.name ?? c.programme?.name, c.exam_body].filter(Boolean).join(' · ')}</span>
                <h2 className="font-display text-lg font-bold leading-snug text-navy">{c.title}</h2>
                <p className="line-clamp-3 text-sm text-ink-muted">{c.description}</p>
                <div className="mt-auto flex items-center justify-between gap-3 border-t border-line pt-3">
                  <div>
                    <div className="font-display text-lg font-extrabold text-navy">{naira(c.price_kobo)}</div>
                    <div className="text-xs text-ink-muted">{c.access_days ? `${c.access_days} days access` : 'Lifetime access'}</div>
                  </div>
                  {access.has(c.id)
                    ? <Link to={`/student/learn/${c.slug}`} className={buttonClass('secondary', 'sm')}>Open course</Link>
                    : <div className="flex gap-2">
                        <Link to={`/student/learn/${c.slug}`} className={buttonClass('outline', 'sm')}>Preview</Link>
                        {c.price_kobo > 0
                          ? <Button size="sm" loading={checkout.isPending && checkout.variables?.id === c.id} onClick={() => checkout.mutate({ kind: 'course', id: c.id }, { onError: (e) => toast.error(errorMessage(e)) })}>Buy</Button>
                          : <Link to="/student/subscriptions" className={buttonClass('primary', 'sm')}>Subscribe</Link>}
                      </div>}
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
      <p className="mt-6 text-sm text-ink-muted">Buy a single course, or choose a <Link to="/student/subscriptions" className="font-semibold text-brand hover:underline">subscription plan</Link> for every course. Payment is by card, bank transfer or USSD through Paystack, and access unlocks immediately.</p>
    </div>
  )
}
