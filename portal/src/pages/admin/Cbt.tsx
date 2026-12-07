import { useEffect, useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { ArrowLeft, MonitorPlay, Pencil, Plus } from 'lucide-react'
import { toast } from 'sonner'
import { useAdminCourses, useAdminExams, useInstructorCourses, useAdminWrite, useExamQuestions, useLookups, useSaveQuestion, type AdminExam, type AdminQuestion } from '@/hooks/adminQueries'
import { Card, CardBody, CardHeader } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button, buttonClass } from '@/components/ui/button'
import { Field, Input, Select } from '@/components/ui/input'
import { Dialog, Textarea } from '@/components/ui/dialog'
import { Skeleton } from '@/components/ui/skeleton'
import { EmptyState, ErrorState, PageHeader } from '@/components/States'
import { errorMessage } from '@/lib/utils'
import { usePortal } from '@/lib/portal'

const BODIES = ['WAEC', 'NECO', 'JAMB', 'BECE', 'Common Entrance', 'IJMB', 'JUPEB', 'Post-UTME', 'Practice']

export function CbtList() {
  const { base, isAdmin } = usePortal()
  const all = useAdminExams()
  const mine = useInstructorCourses(!isAdmin)
  const myIds = new Set((mine.data ?? []).map((c) => c.id))
  // instructors only list tests that belong to their courses (published tests of other courses are visible to them as students would see them)
  const q = { ...all, data: isAdmin ? all.data : all.data?.filter((e) => e.course_id && myIds.has(e.course_id)), isLoading: all.isLoading || (!isAdmin && mine.isLoading) }
  return (
    <div>
      <PageHeader title="CBT Exams" subtitle="Timed practice tests. Questions and answers stay on the server — students only see answers after they submit."
        action={<Link to={`${base}/cbt/new`} className={buttonClass('primary')}><Plus className="h-4 w-4" />New test</Link>} />
      {q.error ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : q.isLoading ? <Skeleton className="h-80" /> : (q.data ?? []).length === 0 ? (
        <EmptyState icon={MonitorPlay} title="No tests yet" body="Create a test, add its questions, then publish it." action={<Link to={`${base}/cbt/new`} className={buttonClass('primary')}>New test</Link>} />
      ) : (
        <Card className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-left text-sm">
            <thead className="bg-surface text-xs uppercase tracking-wide text-ink-muted"><tr><th className="px-5 py-3">Test</th><th className="px-3">Exam</th><th className="px-3 text-right">Questions</th><th className="px-3 text-right">Time</th><th className="px-5">Status</th></tr></thead>
            <tbody className="divide-y divide-line">
              {(q.data ?? []).map((e) => (
                <tr key={e.id} className="hover:bg-surface/60">
                  <td className="px-5 py-3"><Link to={`${base}/cbt/${e.id}`} className="font-semibold text-navy hover:text-brand">{e.title}</Link></td>
                  <td className="px-3">{e.exam_body}</td>
                  <td className="px-3 text-right tabular-nums">{e.questions[0]?.count ?? 0}</td>
                  <td className="px-3 text-right tabular-nums">{e.duration_minutes} min</td>
                  <td className="px-5"><Badge tone={e.is_published ? 'green' : 'grey'}>{e.is_published ? 'Published' : 'Draft'}</Badge></td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
    </div>
  )
}

type ExamDraft = { title: string; exam_body: string; subject_id: string; course_id: string; description: string; duration_minutes: string; pass_mark: string; shuffle_questions: boolean }

function ExamDetails({ exam }: { exam?: AdminExam }) {
  const { base, isAdmin } = usePortal()
  const lookups = useLookups()
  const allCourses = useAdminCourses()
  const mine = useInstructorCourses(!isAdmin)
  const courseOptions = isAdmin ? (allCourses.data ?? []) : (mine.data ?? [])
  const write = useAdminWrite()
  const navigate = useNavigate()
  const [d, setD] = useState<ExamDraft>({ title: '', exam_body: 'WAEC', subject_id: '', course_id: isAdmin ? '' : (mine.data?.[0]?.id ?? ''), description: '', duration_minutes: '30', pass_mark: '50', shuffle_questions: true })
  useEffect(() => {
    if (exam) setD({ title: exam.title, exam_body: exam.exam_body, subject_id: exam.subject_id ?? '', course_id: exam.course_id ?? '', description: exam.description ?? '', duration_minutes: String(exam.duration_minutes), pass_mark: String(exam.pass_mark), shuffle_questions: exam.shuffle_questions })
  }, [exam])
  // new test: preselect ?course=… (from a course page), or an instructor's first course
  const [params] = useSearchParams()
  const preset = params.get('course') ?? (isAdmin ? '' : mine.data?.[0]?.id ?? '')
  useEffect(() => { if (!exam && preset) setD((p) => (p.course_id ? p : { ...p, course_id: preset })) }, [exam, preset])
  const set = <K extends keyof ExamDraft>(k: K, v: ExamDraft[K]) => setD((p) => ({ ...p, [k]: v }))

  const save = (e: FormEvent) => {
    e.preventDefault()
    const values = { title: d.title.trim(), exam_body: d.exam_body, subject_id: d.subject_id || null, course_id: d.course_id || null, description: d.description || null, duration_minutes: Number(d.duration_minutes), pass_mark: Number(d.pass_mark), shuffle_questions: d.shuffle_questions }
    if (exam) write.mutate({ table: 'examinations', action: 'update', values, match: { id: exam.id } }, { onSuccess: () => toast.success('Test saved'), onError: (err) => toast.error(errorMessage(err)) })
    else write.mutate({ table: 'examinations', action: 'insert', values, returning: true }, {
      onSuccess: (row) => { toast.success('Test created — now add questions'); navigate(`${base}/cbt/${(row as { id: string }).id}`, { replace: true }) },
      onError: (err) => toast.error(errorMessage(err)),
    })
  }

  return (
    <Card>
      <CardHeader title="Test details" />
      <CardBody>
        <form onSubmit={save} className="grid gap-4 md:grid-cols-2">
          <div className="md:col-span-2"><Field label="Title"><Input required value={d.title} onChange={(e) => set('title', e.target.value)} placeholder="e.g. WAEC Physics 2024 Practice" /></Field></div>
          <Field label="Exam"><Select value={d.exam_body} onChange={(e) => set('exam_body', e.target.value)}>{BODIES.map((b) => <option key={b}>{b}</option>)}</Select></Field>
          <Field label="Subject (optional)"><Select value={d.subject_id} onChange={(e) => set('subject_id', e.target.value)}><option value="">None</option>{(lookups.data?.subjects ?? []).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select></Field>
          <Field label="Time allowed (minutes)"><Input type="number" min={1} max={600} required value={d.duration_minutes} onChange={(e) => set('duration_minutes', e.target.value)} /></Field>
          <Field label="Pass mark (%)"><Input type="number" min={0} max={100} required value={d.pass_mark} onChange={(e) => set('pass_mark', e.target.value)} /></Field>
          <Field label="Who can take it" hint={isAdmin ? 'Linked to a course: only students with access to that course. Otherwise: any student with an active plan.' : 'Tests belong to one of your courses; its students can take them.'}>
            <Select required={!isAdmin} value={d.course_id} onChange={(e) => set('course_id', e.target.value)}>
              <option value="">{isAdmin ? 'Any subscribed student' : 'Choose your course…'}</option>
              {courseOptions.map((c) => <option key={c.id} value={c.id}>Students of {c.title}</option>)}
            </Select>
          </Field>
          <label className="flex items-center gap-2 self-end pb-3 text-sm font-medium"><input type="checkbox" checked={d.shuffle_questions} onChange={(e) => set('shuffle_questions', e.target.checked)} className="h-4 w-4 accent-brand" />Shuffle question order for each student</label>
          <div className="md:col-span-2"><Field label="Instructions (optional)"><Textarea rows={3} value={d.description} onChange={(e) => set('description', e.target.value)} /></Field></div>
          <div className="flex justify-end md:col-span-2"><Button type="submit" loading={write.isPending}>{exam ? 'Save changes' : 'Create test'}</Button></div>
        </form>
      </CardBody>
    </Card>
  )
}

type QDraft = { id: string | null; body: string; explanation: string; options: { label: string; body: string }[]; correct: string }
const LABELS = ['A', 'B', 'C', 'D', 'E']
const emptyQ = (): QDraft => ({ id: null, body: '', explanation: '', options: LABELS.slice(0, 4).map((label) => ({ label, body: '' })), correct: 'A' })

function QuestionDialog({ examId, draft, onClose }: { examId: string; draft: QDraft | null; onClose: () => void }) {
  const save = useSaveQuestion()
  const [q, setQ] = useState<QDraft | null>(draft)
  useEffect(() => setQ(draft), [draft])
  if (!q) return null
  const setOpt = (i: number, body: string) => setQ({ ...q, options: q.options.map((o, j) => j === i ? { ...o, body } : o) })
  const submit = (keepOpen: boolean) => (e: FormEvent) => {
    e.preventDefault()
    const options = q.options.filter((o) => o.body.trim())
    if (options.length < 2) { toast.error('Give at least two options.'); return }
    if (!options.some((o) => o.label === q.correct)) { toast.error('The correct answer must be one of the filled options.'); return }
    save.mutate({ exam: examId, id: q.id, body: q.body.trim(), explanation: q.explanation.trim(), options, correct: q.correct }, {
      onSuccess: () => { toast.success('Question saved'); if (keepOpen) setQ(emptyQ()); else onClose() },
      onError: (err) => toast.error(errorMessage(err)),
    })
  }
  return (
    <Dialog open onClose={onClose} title={q.id ? 'Edit question' : 'Add a question'} wide>
      <form onSubmit={submit(false)} className="space-y-4">
        <Field label="Question"><Textarea required rows={3} value={q.body} onChange={(e) => setQ({ ...q, body: e.target.value })} /></Field>
        <fieldset className="space-y-2">
          <legend className="mb-1 text-sm font-semibold">Options — tick the correct answer</legend>
          {q.options.map((o, i) => (
            <div key={o.label} className="flex items-center gap-3">
              <input type="radio" name="correct" aria-label={`Option ${o.label} is correct`} checked={q.correct === o.label} onChange={() => setQ({ ...q, correct: o.label })} className="h-5 w-5 accent-leaf" />
              <span className="w-5 font-bold">{o.label}</span>
              <Input aria-label={`Option ${o.label}`} value={o.body} onChange={(e) => setOpt(i, e.target.value)} />
            </div>
          ))}
          {q.options.length < LABELS.length && <Button type="button" size="sm" variant="ghost" onClick={() => setQ({ ...q, options: [...q.options, { label: LABELS[q.options.length], body: '' }] })}><Plus className="h-4 w-4" />Add option {LABELS[q.options.length]}</Button>}
        </fieldset>
        <Field label="Explanation shown after submitting (optional)"><Textarea rows={2} value={q.explanation} onChange={(e) => setQ({ ...q, explanation: e.target.value })} /></Field>
        <div className="flex flex-wrap justify-end gap-3">
          <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
          {!q.id && <Button type="button" variant="navy" loading={save.isPending} onClick={(e) => submit(true)(e as unknown as FormEvent)}>Save and add another</Button>}
          <Button type="submit" loading={save.isPending}>Save question</Button>
        </div>
      </form>
    </Dialog>
  )
}

export function CbtEditor() {
  const { base } = usePortal()
  const { id } = useParams()
  const isNew = id === 'new'
  const exams = useAdminExams()
  const questions = useExamQuestions(id)
  const write = useAdminWrite()
  const [draft, setDraft] = useState<QDraft | null>(null)
  const [removing, setRemoving] = useState<AdminQuestion | null>(null)
  const exam = (exams.data ?? []).find((e) => e.id === id)

  if (!isNew && exams.error) return <ErrorState error={exams.error} onRetry={() => exams.refetch()} />
  if (!isNew && exams.isLoading) return <Skeleton className="h-96" />
  if (!isNew && !exam) return <ErrorState error={new Error('That test no longer exists.')} />
  const qs = questions.data ?? []

  const togglePublish = () => {
    if (!exam) return
    if (!exam.is_published && qs.length === 0) { toast.error('Add questions before publishing.'); return }
    write.mutate({ table: 'examinations', action: 'update', values: { is_published: !exam.is_published }, match: { id: exam.id } },
      { onSuccess: () => toast.success(exam.is_published ? 'Test hidden from students' : 'Test published'), onError: (e) => toast.error(errorMessage(e)) })
  }

  return (
    <div className="space-y-6">
      <Link to={`${base}/cbt`} className="inline-flex items-center gap-2 text-sm font-semibold text-brand hover:underline"><ArrowLeft className="h-4 w-4" />All tests</Link>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-extrabold sm:text-3xl">{exam?.title ?? 'New test'}</h1>
          {exam && <p className="mt-1 text-ink-muted"><Badge tone={exam.is_published ? 'green' : 'grey'}>{exam.is_published ? 'Published' : 'Draft'}</Badge><span className="ml-2">{qs.length} questions · {exam.duration_minutes} minutes</span></p>}
        </div>
        {exam && <Button variant={exam.is_published ? 'outline' : 'primary'} loading={write.isPending} onClick={togglePublish}>{exam.is_published ? 'Unpublish' : 'Publish'}</Button>}
      </div>
      <ExamDetails exam={exam} />
      {exam && (
        <Card>
          <CardHeader title={`Questions (${qs.length})`} action={<Button size="sm" onClick={() => setDraft(emptyQ())}><Plus className="h-4 w-4" />Add question</Button>} />
          <CardBody>
            {questions.isLoading ? <Skeleton className="h-40" /> : qs.length === 0 ? <p className="text-sm text-ink-muted">No questions yet.</p> : (
              <ol className="space-y-3">
                {qs.map((q, i) => (
                  <li key={q.id} className="rounded-2xl border border-line p-4">
                    <div className="flex items-start gap-3">
                      <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-surface text-xs font-bold">{i + 1}</span>
                      <p className="flex-1 whitespace-pre-line font-medium">{q.body}</p>
                      <Button size="sm" variant="ghost" aria-label={`Edit question ${i + 1}`} onClick={() => setDraft({ id: q.id, body: q.body, explanation: q.explanation ?? '', options: q.options.map((o) => ({ label: o.label, body: o.body })), correct: q.options.find((o) => o.is_correct)?.label ?? 'A' })}><Pencil className="h-4 w-4" /></Button>
                      <Button size="sm" variant="ghost" className="text-red-700" onClick={() => setRemoving(q)}>Remove</Button>
                    </div>
                    <ul className="mt-2 grid gap-1 pl-10 text-sm sm:grid-cols-2">
                      {q.options.map((o) => <li key={o.id} className={o.is_correct ? 'font-semibold text-leaf-700' : 'text-ink-muted'}>{o.label}. {o.body}{o.is_correct ? ' ✓' : ''}</li>)}
                    </ul>
                  </li>
                ))}
              </ol>
            )}
          </CardBody>
        </Card>
      )}
      {exam && <QuestionDialog examId={exam.id} draft={draft} onClose={() => setDraft(null)} />}
      <Dialog open={!!removing} onClose={() => setRemoving(null)} title="Remove this question?">
        <p className="text-ink-muted">It’s removed from the test. Students who already took the test keep their scores.</p>
        <div className="mt-6 flex justify-end gap-3"><Button variant="outline" onClick={() => setRemoving(null)}>Cancel</Button>
          <Button variant="danger" loading={write.isPending} onClick={() => removing && write.mutate({ table: 'questions', action: 'delete', match: { id: removing.id } }, {
            onSuccess: () => { toast.success('Question removed'); setRemoving(null) },
            onError: (e) => toast.error(/foreign key/.test(errorMessage(e)) ? 'Students have answered this question, so it can’t be removed. Edit it instead.' : errorMessage(e)),
          })}>Remove</Button></div>
      </Dialog>
    </div>
  )
}
