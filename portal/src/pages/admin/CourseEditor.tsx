import { useEffect, useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { ArrowDown, ArrowLeft, ArrowUp, FileText, ImagePlus, MonitorPlay, Pencil, Plus, Trash2, Upload, UserPlus, Video } from 'lucide-react'
import { toast } from 'sonner'
import { supabase } from '@/lib/supabase'
import { uploadFile, useCourseInstructors, useSetCourseInstructor, useAdminCourse, useAdminWrite, useCourseMaterials, useLookups, type AdminCourse, type AdminLesson, type AdminModule } from '@/hooks/adminQueries'
import { Card, CardBody, CardHeader } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Field, Input, Select } from '@/components/ui/input'
import { Dialog, Textarea } from '@/components/ui/dialog'
import { Skeleton } from '@/components/ui/skeleton'
import { ErrorState } from '@/components/States'
import { durationLabel, errorMessage, youtubeId } from '@/lib/utils'

const slugify = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[^\w\s-]/g, '').trim().replace(/[\s_]+/g, '-').replace(/-+/g, '-').slice(0, 70)
const safeName = (name: string) => name.replace(/[^\w.-]+/g, '_').slice(-80)

type Details = Pick<AdminCourse, 'title' | 'slug' | 'description' | 'programme_id' | 'class_id' | 'subject_id' | 'exam_body' | 'course_type' | 'instructor_name' | 'thumbnail_url' | 'access_days'> & { price: string; objectives: string }

const blank: Details = { title: '', slug: '', description: '', programme_id: '', class_id: null, subject_id: null, exam_body: null, course_type: 'subject', instructor_name: '', thumbnail_url: null, access_days: null, price: '0', objectives: '' }

function DetailsForm({ course }: { course?: AdminCourse }) {
  const navigate = useNavigate()
  const lookups = useLookups()
  const write = useAdminWrite()
  const [d, setD] = useState<Details>(blank)
  const [slugTouched, setSlugTouched] = useState(false)
  const [uploading, setUploading] = useState(false)
  useEffect(() => {
    if (course) {
      setD({ ...course, price: String(course.price_kobo / 100), objectives: course.objectives.join('\n') })
      setSlugTouched(true)
    }
  }, [course])
  const set = <K extends keyof Details>(k: K, v: Details[K]) => setD((p) => ({ ...p, [k]: v }))
  const classes = (lookups.data?.classes ?? []).filter((c) => c.programme_id === d.programme_id)

  const save = (e: FormEvent) => {
    e.preventDefault()
    const values = {
      title: d.title.trim(), slug: slugify(d.slug || d.title), description: d.description, programme_id: d.programme_id,
      class_id: d.class_id || null, subject_id: d.subject_id || null, exam_body: d.course_type === 'exam' ? d.exam_body || null : null,
      course_type: d.course_type, instructor_name: d.instructor_name || null, thumbnail_url: d.thumbnail_url || null,
      price_kobo: Math.round(Number(d.price || 0) * 100), access_days: d.access_days || null,
      objectives: d.objectives.split('\n').map((s) => s.trim()).filter(Boolean),
      updated_at: new Date().toISOString(),
    }
    if (course) {
      write.mutate({ table: 'courses', action: 'update', values, match: { id: course.id } }, { onSuccess: () => toast.success('Course saved'), onError: (err) => toast.error(errorMessage(err)) })
    } else {
      write.mutate({ table: 'courses', action: 'insert', values, returning: true }, {
        onSuccess: (row) => { toast.success('Course created — now add modules and lessons'); navigate(`/admin/courses/${(row as { id: string }).id}`, { replace: true }) },
        onError: (err) => toast.error(/duplicate key.*slug/.test(errorMessage(err)) ? 'Another course already uses that web address. Change the slug.' : errorMessage(err)),
      })
    }
  }

  const onThumb = async (file: File | undefined) => {
    if (!file) return
    if (!file.type.startsWith('image/')) { toast.error('Choose an image file.'); return }
    if (file.size > 3 * 1024 * 1024) { toast.error('Keep the image under 3 MB.'); return }
    setUploading(true)
    try { set('thumbnail_url', await uploadFile('course-media', `thumbnails/${Date.now()}-${safeName(file.name)}`, file)); toast.success('Image uploaded — remember to save') }
    catch (err) { toast.error(errorMessage(err)) } finally { setUploading(false) }
  }

  return (
    <Card>
      <CardHeader title="Course details" />
      <CardBody>
        <form onSubmit={save} className="grid gap-4 md:grid-cols-2">
          <Field label="Title"><Input required value={d.title} onChange={(e) => { set('title', e.target.value); if (!slugTouched) set('slug', slugify(e.target.value)) }} placeholder="e.g. SS2 Physics" /></Field>
          <Field label="Web address (slug)" hint={`/student/learn/${d.slug || '…'}`}><Input required value={d.slug} onChange={(e) => { setSlugTouched(true); set('slug', slugify(e.target.value)) }} /></Field>
          <Field label="Programme"><Select required value={d.programme_id} onChange={(e) => { set('programme_id', e.target.value); set('class_id', null) }}><option value="">Choose…</option>{(lookups.data?.programmes ?? []).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select></Field>
          <Field label="Class (optional)"><Select value={d.class_id ?? ''} onChange={(e) => set('class_id', e.target.value || null)} disabled={!classes.length}><option value="">All classes</option>{classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></Field>
          <Field label="Subject (optional)"><Select value={d.subject_id ?? ''} onChange={(e) => set('subject_id', e.target.value || null)}><option value="">None</option>{(lookups.data?.subjects ?? []).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select></Field>
          <Field label="Type"><Select value={d.course_type} onChange={(e) => set('course_type', e.target.value as Details['course_type'])}><option value="subject">Subject course</option><option value="exam">Exam preparation</option><option value="package">Package</option></Select></Field>
          {d.course_type === 'exam' && <Field label="Exam body"><Select value={d.exam_body ?? ''} onChange={(e) => set('exam_body', e.target.value || null)}><option value="">Choose…</option>{['WAEC', 'NECO', 'JAMB', 'BECE', 'Common Entrance', 'IJMB', 'JUPEB', 'Post-UTME'].map((b) => <option key={b}>{b}</option>)}</Select></Field>}
          <Field label="Instructor name"><Input value={d.instructor_name ?? ''} onChange={(e) => set('instructor_name', e.target.value)} /></Field>
          <Field label="Price on its own (₦)" hint="0 means it’s only available through a plan or free"><Input type="number" min={0} step="0.01" value={d.price} onChange={(e) => set('price', e.target.value)} /></Field>
          <Field label="Days of access when bought alone" hint="Leave empty for lifetime"><Input type="number" min={1} value={d.access_days ?? ''} onChange={(e) => set('access_days', e.target.value ? Number(e.target.value) : null)} /></Field>
          <div className="md:col-span-2"><Field label="Description"><Textarea rows={4} value={d.description} onChange={(e) => set('description', e.target.value)} /></Field></div>
          <div className="md:col-span-2"><Field label="What students will learn" hint="One point per line"><Textarea rows={4} value={d.objectives} onChange={(e) => set('objectives', e.target.value)} /></Field></div>
          <div className="flex flex-wrap items-center gap-4 md:col-span-2">
            {d.thumbnail_url ? <img src={d.thumbnail_url} alt="" className="h-20 w-32 rounded-xl object-cover" /> : <div className="grid h-20 w-32 place-items-center rounded-xl bg-surface text-ink-muted"><ImagePlus className="h-6 w-6" /></div>}
            <label className={`inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-xl border border-line px-4 text-sm font-semibold hover:bg-surface ${uploading ? 'opacity-60' : ''}`}>
              <Upload className="h-4 w-4" />{uploading ? 'Uploading…' : 'Upload cover image'}
              <input type="file" accept="image/*" className="sr-only" disabled={uploading} onChange={(e) => onThumb(e.target.files?.[0])} />
            </label>
            {d.thumbnail_url && <Button type="button" variant="ghost" size="sm" onClick={() => set('thumbnail_url', null)}>Remove</Button>}
          </div>
          <div className="flex justify-end md:col-span-2"><Button type="submit" loading={write.isPending}>{course ? 'Save changes' : 'Create course'}</Button></div>
        </form>
      </CardBody>
    </Card>
  )
}

type LessonDraft = { id?: string; module_id: string; title: string; description: string; minutes: string; is_preview: boolean; provider: string; video_ref: string }

function LessonDialog({ courseId, draft, onClose }: { courseId: string; draft: LessonDraft | null; onClose: () => void }) {
  const write = useAdminWrite()
  const [l, setL] = useState<LessonDraft | null>(draft)
  const [busy, setBusy] = useState(false)
  useEffect(() => setL(draft), [draft])
  if (!l) return null
  const set = <K extends keyof LessonDraft>(k: K, v: LessonDraft[K]) => setL((p) => p && { ...p, [k]: v })

  const save = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    try {
      const values = { course_id: courseId, module_id: l.module_id, title: l.title.trim(), description: l.description, duration_seconds: Math.round(Number(l.minutes || 0) * 60), is_preview: l.is_preview }
      let id = l.id
      if (id) await write.mutateAsync({ table: 'lessons', action: 'update', values, match: { id } })
      else {
        const { data: last } = await supabase.from('lessons').select('position').eq('module_id', l.module_id).order('position', { ascending: false }).limit(1)
        const row = await write.mutateAsync({ table: 'lessons', action: 'insert', values: { ...values, position: (last?.[0]?.position ?? 0) + 1 }, returning: true })
        id = (row as { id: string }).id
      }
      if (l.video_ref.trim()) await write.mutateAsync({ table: 'lesson_media', action: 'upsert', values: { lesson_id: id, provider: l.provider, video_ref: l.provider === 'youtube' ? youtubeId(l.video_ref) : l.video_ref.trim() } })
      else if (l.id) await write.mutateAsync({ table: 'lesson_media', action: 'delete', match: { lesson_id: id } })
      toast.success('Lesson saved'); onClose()
    } catch (err) { toast.error(errorMessage(err)) } finally { setBusy(false) }
  }

  return (
    <Dialog open onClose={onClose} title={l.id ? 'Edit lesson' : 'Add a lesson'}>
      <form onSubmit={save} className="space-y-4">
        <Field label="Lesson title"><Input required value={l.title} onChange={(e) => set('title', e.target.value)} /></Field>
        <Field label="Short description"><Textarea rows={3} value={l.description} onChange={(e) => set('description', e.target.value)} /></Field>
        <div className="grid gap-3 sm:grid-cols-[160px_1fr]">
          <Field label="Video from"><Select value={l.provider} onChange={(e) => set('provider', e.target.value)}><option value="youtube">YouTube</option><option value="url">Video link (MP4)</option><option value="bunny">Bunny Stream</option><option value="mux">Mux</option></Select></Field>
          <Field label={l.provider === 'youtube' ? 'YouTube link or video ID' : l.provider === 'url' ? 'Video URL' : 'Video ID'} hint={l.provider === 'youtube' ? 'Set the YouTube video to Unlisted so only students can find it' : undefined}>
            <Input value={l.video_ref} onChange={(e) => set('video_ref', e.target.value)} placeholder={l.provider === 'youtube' ? 'https://youtu.be/…' : ''} />
          </Field>
        </div>
        <div className="grid grid-cols-2 items-end gap-3">
          <Field label="Length (minutes)"><Input type="number" min={0} step="0.5" value={l.minutes} onChange={(e) => set('minutes', e.target.value)} /></Field>
          <label className="flex h-11 items-center gap-2 text-sm font-medium"><input type="checkbox" checked={l.is_preview} onChange={(e) => set('is_preview', e.target.checked)} className="h-4 w-4 accent-brand" />Free preview</label>
        </div>
        <div className="flex justify-end gap-3"><Button type="button" variant="outline" onClick={onClose}>Cancel</Button><Button type="submit" loading={busy}>Save lesson</Button></div>
      </form>
    </Dialog>
  )
}

export function Curriculum({ courseId, modules }: { courseId: string; modules: AdminModule[] }) {
  const write = useAdminWrite()
  const [newModule, setNewModule] = useState('')
  const [lesson, setLesson] = useState<LessonDraft | null>(null)
  const [renaming, setRenaming] = useState<{ id: string; title: string } | null>(null)
  const [deleting, setDeleting] = useState<{ table: 'course_modules' | 'lessons'; id: string; title: string } | null>(null)
  const fail = (err: unknown) => toast.error(errorMessage(err))

  const addModule = (e: FormEvent) => {
    e.preventDefault()
    if (!newModule.trim()) return
    write.mutate({ table: 'course_modules', action: 'insert', values: { course_id: courseId, title: newModule.trim(), position: (modules.at(-1)?.position ?? 0) + 1 } },
      { onSuccess: () => setNewModule(''), onError: fail })
  }
  const swap = async (table: 'course_modules' | 'lessons', a: { id: string; position: number }, b: { id: string; position: number }) => {
    try {
      // equal positions (e.g. after imports) would swap to the same values, so fall back to distinct ones
      const [pa, pb] = a.position === b.position ? [b.position + 1, a.position] : [b.position, a.position]
      await write.mutateAsync({ table, action: 'update', values: { position: pa }, match: { id: a.id } })
      await write.mutateAsync({ table, action: 'update', values: { position: pb }, match: { id: b.id } })
    } catch (err) { fail(err) }
  }
  const editLesson = (m: AdminModule, x?: AdminLesson) => setLesson(x
    ? { id: x.id, module_id: m.id, title: x.title, description: x.description, minutes: String(Math.round(x.duration_seconds / 6) / 10), is_preview: x.is_preview, provider: x.lesson_media?.provider ?? 'youtube', video_ref: x.lesson_media?.video_ref ?? '' }
    : { module_id: m.id, title: '', description: '', minutes: '', is_preview: false, provider: 'youtube', video_ref: '' })

  return (
    <Card>
      <CardHeader title="Modules and lessons" />
      <CardBody className="space-y-4">
        {modules.length === 0 && <p className="text-sm text-ink-muted">Start with a module (e.g. “Term 1: Motion”), then add lessons to it.</p>}
        {modules.map((m, mi) => (
          <div key={m.id} className="rounded-2xl border border-line">
            <div className="flex flex-wrap items-center gap-2 border-b border-line bg-surface/60 px-4 py-3">
              <span className="text-xs font-bold text-ink-muted">MODULE {mi + 1}</span>
              <span className="flex-1 font-semibold">{m.title}</span>
              <Button size="sm" variant="ghost" aria-label="Move module up" disabled={mi === 0} onClick={() => swap('course_modules', m, modules[mi - 1])}><ArrowUp className="h-4 w-4" /></Button>
              <Button size="sm" variant="ghost" aria-label="Move module down" disabled={mi === modules.length - 1} onClick={() => swap('course_modules', m, modules[mi + 1])}><ArrowDown className="h-4 w-4" /></Button>
              <Button size="sm" variant="ghost" aria-label="Rename module" onClick={() => setRenaming({ id: m.id, title: m.title })}><Pencil className="h-4 w-4" /></Button>
              <Button size="sm" variant="ghost" aria-label="Delete module" className="text-red-700" onClick={() => setDeleting({ table: 'course_modules', id: m.id, title: m.title })}><Trash2 className="h-4 w-4" /></Button>
            </div>
            <ul className="divide-y divide-line">
              {m.lessons.map((x, li) => (
                <li key={x.id} className="flex flex-wrap items-center gap-2 px-4 py-2.5">
                  <Video className={`h-4 w-4 ${x.lesson_media ? 'text-leaf-700' : 'text-ink-muted/40'}`} aria-label={x.lesson_media ? 'Has video' : 'No video yet'} />
                  <span className="min-w-0 flex-1 truncate text-sm">{x.title}</span>
                  {x.is_preview && <Badge tone="blue">Preview</Badge>}
                  {!x.lesson_media && <Badge tone="amber">No video</Badge>}
                  <span className="w-14 text-right text-xs text-ink-muted">{x.duration_seconds ? durationLabel(x.duration_seconds) : ''}</span>
                  <Button size="sm" variant="ghost" aria-label="Move lesson up" disabled={li === 0} onClick={() => swap('lessons', x, m.lessons[li - 1])}><ArrowUp className="h-4 w-4" /></Button>
                  <Button size="sm" variant="ghost" aria-label="Move lesson down" disabled={li === m.lessons.length - 1} onClick={() => swap('lessons', x, m.lessons[li + 1])}><ArrowDown className="h-4 w-4" /></Button>
                  <Button size="sm" variant="ghost" aria-label="Edit lesson" onClick={() => editLesson(m, x)}><Pencil className="h-4 w-4" /></Button>
                  <Button size="sm" variant="ghost" aria-label="Delete lesson" className="text-red-700" onClick={() => setDeleting({ table: 'lessons', id: x.id, title: x.title })}><Trash2 className="h-4 w-4" /></Button>
                </li>
              ))}
              <li className="px-4 py-2.5"><Button size="sm" variant="outline" onClick={() => editLesson(m)}><Plus className="h-4 w-4" />Add lesson</Button></li>
            </ul>
          </div>
        ))}
        <form onSubmit={addModule} className="flex gap-2">
          <label className="flex-1"><span className="sr-only">New module title</span><Input placeholder="New module title" value={newModule} onChange={(e) => setNewModule(e.target.value)} /></label>
          <Button type="submit" variant="navy" loading={write.isPending && !!newModule}><Plus className="h-4 w-4" />Add module</Button>
        </form>
      </CardBody>
      <LessonDialog courseId={courseId} draft={lesson} onClose={() => setLesson(null)} />
      <Dialog open={!!renaming} onClose={() => setRenaming(null)} title="Rename module">
        <form onSubmit={(e) => { e.preventDefault(); if (renaming) write.mutate({ table: 'course_modules', action: 'update', values: { title: renaming.title.trim() }, match: { id: renaming.id } }, { onSuccess: () => setRenaming(null), onError: fail }) }} className="space-y-4">
          <Field label="Module title"><Input required value={renaming?.title ?? ''} onChange={(e) => setRenaming((r) => r && { ...r, title: e.target.value })} /></Field>
          <div className="flex justify-end gap-3"><Button type="button" variant="outline" onClick={() => setRenaming(null)}>Cancel</Button><Button type="submit" loading={write.isPending}>Save</Button></div>
        </form>
      </Dialog>
      <Dialog open={!!deleting} onClose={() => setDeleting(null)} title={deleting?.table === 'lessons' ? 'Delete lesson?' : 'Delete module?'}>
        <p className="text-ink-muted">“{deleting?.title}” {deleting?.table === 'course_modules' ? 'and every lesson in it' : ''} will be deleted, along with students’ progress on {deleting?.table === 'lessons' ? 'it' : 'them'}. This can’t be undone.</p>
        <div className="mt-6 flex justify-end gap-3"><Button variant="outline" onClick={() => setDeleting(null)}>Cancel</Button>
          <Button variant="danger" loading={write.isPending} onClick={() => deleting && write.mutate({ table: deleting.table, action: 'delete', match: { id: deleting.id } }, { onSuccess: () => { toast.success('Deleted'); setDeleting(null) }, onError: fail })}>Delete</Button></div>
      </Dialog>
    </Card>
  )
}

export function Materials({ courseId, modules }: { courseId: string; modules: AdminModule[] }) {
  const q = useCourseMaterials(courseId)
  const write = useAdminWrite()
  const [title, setTitle] = useState('')
  const [kind, setKind] = useState('pdf')
  const [lessonId, setLessonId] = useState('')
  const [file, setFile] = useState<File | null>(null)
  const [busy, setBusy] = useState(false)
  const lessons = modules.flatMap((m) => m.lessons)

  const add = async (e: FormEvent) => {
    e.preventDefault()
    if (!file) { toast.error('Choose a file to upload.'); return }
    if (file.size > 50 * 1024 * 1024) { toast.error('Files must be under 50 MB.'); return }
    setBusy(true)
    try {
      const path = await uploadFile('learning-materials', `${courseId}/${Date.now()}-${safeName(file.name)}`, file)
      await write.mutateAsync({ table: 'learning_materials', action: 'insert', values: { course_id: courseId, lesson_id: lessonId || null, title: title.trim() || file.name, kind, storage_path: path } })
      toast.success('Material uploaded'); setTitle(''); setFile(null); setLessonId(''); (e.target as HTMLFormElement).reset()
    } catch (err) { toast.error(errorMessage(err)) } finally { setBusy(false) }
  }
  const remove = async (id: string, path: string) => {
    try {
      await write.mutateAsync({ table: 'learning_materials', action: 'delete', match: { id } })
      await supabase.storage.from('learning-materials').remove([path])
      toast.success('Material removed')
    } catch (err) { toast.error(errorMessage(err)) }
  }

  return (
    <Card>
      <CardHeader title="Notes, past questions and files" />
      <CardBody className="space-y-4">
        {(q.data ?? []).length === 0 ? <p className="text-sm text-ink-muted">No files yet. Students with access can download what you upload here.</p> : (
          <ul className="divide-y divide-line rounded-2xl border border-line">
            {(q.data ?? []).map((m) => (
              <li key={m.id} className="flex items-center gap-3 px-4 py-2.5 text-sm">
                <FileText className="h-4 w-4 text-brand" aria-hidden />
                <span className="min-w-0 flex-1 truncate">{m.title}<span className="ml-2 text-xs text-ink-muted">{m.kind.replace('_', ' ')}{m.lesson_id ? ` · ${lessons.find((l) => l.id === m.lesson_id)?.title ?? ''}` : ''}</span></span>
                <Button size="sm" variant="ghost" className="text-red-700" aria-label={`Remove ${m.title}`} onClick={() => remove(m.id, m.storage_path)}><Trash2 className="h-4 w-4" /></Button>
              </li>
            ))}
          </ul>
        )}
        <form onSubmit={add} className="grid gap-3 rounded-2xl bg-surface/60 p-4 md:grid-cols-2">
          <Field label="File"><Input type="file" required accept=".pdf,.doc,.docx,.ppt,.pptx,.xls,.xlsx,image/*" onChange={(e) => setFile(e.target.files?.[0] ?? null)} /></Field>
          <Field label="Title shown to students"><Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder={file?.name ?? 'e.g. Week 3 notes'} /></Field>
          <Field label="Kind"><Select value={kind} onChange={(e) => setKind(e.target.value)}><option value="pdf">PDF notes</option><option value="past_paper">Past questions</option><option value="guide">Study guide</option><option value="doc">Document</option><option value="image">Image</option><option value="other">Other</option></Select></Field>
          <Field label="Attach to a lesson (optional)"><Select value={lessonId} onChange={(e) => setLessonId(e.target.value)}><option value="">Whole course</option>{lessons.map((l) => <option key={l.id} value={l.id}>{l.title}</option>)}</Select></Field>
          <div className="flex justify-end md:col-span-2"><Button type="submit" loading={busy}><Upload className="h-4 w-4" />Upload</Button></div>
        </form>
      </CardBody>
    </Card>
  )
}

function Instructors({ courseId }: { courseId: string }) {
  const q = useCourseInstructors(courseId)
  const set = useSetCourseInstructor()
  const [email, setEmail] = useState('')
  const [removing, setRemoving] = useState<{ email: string; name: string } | null>(null)
  const add = (e: FormEvent) => {
    e.preventDefault()
    set.mutate({ course: courseId, email: email.trim(), on: true }, { onSuccess: () => { toast.success('Instructor added — they’ll see this course on their instructor dashboard'); setEmail('') }, onError: (err) => toast.error(errorMessage(err)) })
  }
  return (
    <Card>
      <CardHeader title="Instructors" />
      <CardBody className="space-y-4">
        <p className="text-sm text-ink-muted">Instructors can add lessons, videos, notes and CBT tests to this course and follow its students’ progress. They can’t change the price, publish, or see payments.</p>
        {(q.data ?? []).length > 0 && (
          <ul className="divide-y divide-line rounded-2xl border border-line">
            {(q.data ?? []).map((i) => (
              <li key={i.user_id} className="flex items-center gap-3 px-4 py-2.5 text-sm">
                <span className="min-w-0 flex-1"><b>{i.full_name || i.email}</b><span className="ml-2 text-ink-muted">{i.email}</span></span>
                <Button size="sm" variant="ghost" className="text-red-700" onClick={() => setRemoving({ email: i.email, name: i.full_name || i.email })}>Remove</Button>
              </li>
            ))}
          </ul>
        )}
        <form onSubmit={add} className="flex flex-wrap items-end gap-3">
          <div className="min-w-[240px] flex-1"><Field label="Instructor’s email" hint="They must register on the portal first."><Input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="off" /></Field></div>
          <Button type="submit" variant="navy" loading={set.isPending && !removing}><UserPlus className="h-4 w-4" />Add instructor</Button>
        </form>
      </CardBody>
      <Dialog open={!!removing} onClose={() => setRemoving(null)} title="Remove this instructor?">
        <p className="text-ink-muted">{removing?.name} will no longer be able to edit this course. The lessons and files they added stay.</p>
        <div className="mt-6 flex justify-end gap-3"><Button variant="outline" onClick={() => setRemoving(null)}>Cancel</Button>
          <Button variant="danger" loading={set.isPending} onClick={() => removing && set.mutate({ course: courseId, email: removing.email, on: false }, {
            onSuccess: () => { toast.success('Instructor removed'); setRemoving(null) }, onError: (e) => toast.error(errorMessage(e)),
          })}>Remove</Button></div>
      </Dialog>
    </Card>
  )
}

export default function CourseEditor() {
  const { id } = useParams()
  const isNew = id === 'new'
  const q = useAdminCourse(id)
  const write = useAdminWrite()
  const [confirmDelete, setConfirmDelete] = useState(false)
  const navigate = useNavigate()

  if (!isNew && q.error) return <ErrorState error={q.error} onRetry={() => q.refetch()} />
  if (!isNew && (q.isLoading || !q.data)) return <Skeleton className="h-96" />
  const c = q.data
  const lessonCount = c?.course_modules.reduce((s, m) => s + m.lessons.length, 0) ?? 0

  const togglePublish = () => {
    if (!c) return
    if (!c.is_published && lessonCount === 0) { toast.error('Add at least one lesson before publishing.'); return }
    write.mutate({ table: 'courses', action: 'update', values: { is_published: !c.is_published, updated_at: new Date().toISOString() }, match: { id: c.id } },
      { onSuccess: () => toast.success(c.is_published ? 'Course hidden from students' : 'Course published — students can now see it'), onError: (e) => toast.error(errorMessage(e)) })
  }

  return (
    <div className="space-y-6">
      <Link to="/admin/courses" className="inline-flex items-center gap-2 text-sm font-semibold text-brand hover:underline"><ArrowLeft className="h-4 w-4" />All courses</Link>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-extrabold sm:text-3xl">{isNew ? 'New course' : c!.title}</h1>
          {c && <p className="mt-1 text-ink-muted"><Badge tone={c.is_published ? 'green' : 'grey'}>{c.is_published ? 'Published' : 'Draft'}</Badge> <span className="ml-2">{c.course_modules.length} modules · {lessonCount} lessons</span></p>}
        </div>
        {c && <div className="flex gap-2">
          <Button variant={c.is_published ? 'outline' : 'primary'} loading={write.isPending} onClick={togglePublish}>{c.is_published ? 'Unpublish' : 'Publish'}</Button>
          <Button variant="ghost" className="text-red-700" onClick={() => setConfirmDelete(true)}><Trash2 className="h-4 w-4" />Delete</Button>
        </div>}
      </div>
      <DetailsForm course={c} />
      {c && <Curriculum courseId={c.id} modules={c.course_modules} />}
      {c && <Materials courseId={c.id} modules={c.course_modules} />}
      {c && <Instructors courseId={c.id} />}
      {c && <Link to={`/admin/cbt/new?course=${c.id}`} className="inline-flex items-center gap-2 text-sm font-semibold text-brand hover:underline"><MonitorPlay className="h-4 w-4" />Create a CBT test for this course</Link>}
      <Dialog open={confirmDelete} onClose={() => setConfirmDelete(false)} title="Delete this course?">
        <p className="text-ink-muted">All its modules, lessons, files and student progress are deleted. Students who paid for it lose access. To hide it without losing anything, unpublish it instead.</p>
        <div className="mt-6 flex justify-end gap-3"><Button variant="outline" onClick={() => setConfirmDelete(false)}>Cancel</Button>
          <Button variant="danger" loading={write.isPending} onClick={() => c && write.mutate({ table: 'courses', action: 'delete', match: { id: c.id } }, {
            onSuccess: () => { toast.success('Course deleted'); navigate('/admin/courses', { replace: true }) },
            onError: (e) => toast.error(/foreign key/.test(errorMessage(e)) ? 'Students have bought this course, so it can’t be deleted. Unpublish it instead.' : errorMessage(e)),
          })}>Delete course</Button></div>
      </Dialog>
    </div>
  )
}
