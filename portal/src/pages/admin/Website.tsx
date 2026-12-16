import { useState, type FormEvent, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Award, BookOpen, CalendarDays, ExternalLink, HelpCircle, ImagePlus, Megaphone, MessageSquareQuote, Pencil, Plus, Trash2, Trophy } from 'lucide-react'
import { toast } from 'sonner'
import { supabase } from '@/lib/supabase'
import { uploadFile, useAdminWrite } from '@/hooks/adminQueries'
import { Card } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Field, Input, Select } from '@/components/ui/input'
import { Dialog, Textarea } from '@/components/ui/dialog'
import { Skeleton } from '@/components/ui/skeleton'
import { EmptyState, ErrorState, PageHeader } from '@/components/States'
import { cn, errorMessage, formatDate, naira } from '@/lib/utils'

// ───────────── data ─────────────
interface SiteExam { id: string; name: string; audience: string | null; description: string | null; image_url: string | null; status: 'open' | 'coming_soon' | 'closed'
  registration_closes: string | null; classes_start: string | null; exam_starts: string | null; exam_ends: string | null; subjects: string[]; sort_order: number; is_published: boolean }
interface SitePackage { id: string; exam_id: string; name: string; subjects: string[]; subjects_note: string | null; features: string[]; duration: string | null
  price_kobo: number | null; price_note: string | null; is_featured: boolean; sort_order: number; is_published: boolean }
interface Book { id: string; title: string; author: string | null; description: string | null; cover_url: string | null; format: 'print' | 'digital'; level: string | null
  subject: string | null; price_kobo: number | null; in_stock: boolean; sort_order: number; is_published: boolean }
interface Achievement { id: string; value: string; label: string; sort_order: number; is_published: boolean }
interface Testimonial { id: string; name: string; role: string | null; quote: string; photo_url: string | null; rating: number | null; sort_order: number; is_published: boolean }
interface Announcement { id: string; message: string; link_text: string | null; link_url: string | null; tone: 'info' | 'success' | 'urgent'; starts_at: string | null; ends_at: string | null; is_active: boolean; created_at: string }
interface Faq { id: string; question: string; answer: string; sort_order: number; is_published: boolean }

function useSite<T>(table: string, order: string, ascending = true) {
  return useQuery({
    queryKey: ['admin', 'site', table],
    queryFn: async () => {
      const { data, error } = await supabase.from(table).select('*').order(order, { ascending })
      if (error) throw new Error(error.message)
      return (data ?? []) as T[]
    },
  })
}

const lines = (s: string) => s.split(/\n|,/).map((x) => x.trim()).filter(Boolean)
const nullIf = (s: string) => (s.trim() ? s.trim() : null)
const STATUS: Record<SiteExam['status'], { label: string; tone: 'green' | 'amber' | 'grey' }> = {
  open: { label: 'Registration open', tone: 'green' }, coming_soon: { label: 'Coming soon', tone: 'amber' }, closed: { label: 'Closed', tone: 'grey' },
}
const imgSrc = (u: string | null) => (!u ? '' : /^https?:/.test(u) ? u : `/${u.replace(/^\//, '')}`)
const safeName = (n: string) => n.toLowerCase().replace(/[^a-z0-9.]+/g, '-')

function useSaver() {
  const write = useAdminWrite()
  const save = (table: string, id: string | undefined, values: Record<string, unknown>, done: () => void, okMsg = 'Saved. The website shows it now.') =>
    write.mutate(id ? { table, action: 'update', values, match: { id } } : { table, action: 'insert', values },
      { onSuccess: () => { toast.success(okMsg); done() }, onError: (e) => toast.error(errorMessage(e)) })
  const remove = (table: string, id: string, done: () => void) =>
    write.mutate({ table, action: 'delete', match: { id } }, { onSuccess: () => { toast.success('Deleted'); done() }, onError: (e) => toast.error(errorMessage(e)) })
  return { save, remove, busy: write.isPending }
}

function PhotoField({ value, onChange, folder }: { value: string; onChange: (url: string) => void; folder: string }) {
  const [busy, setBusy] = useState(false)
  const pick = async (f: File | undefined) => {
    if (!f) return
    if (!f.type.startsWith('image/')) { toast.error('Choose a photo (JPG, PNG or WebP).'); return }
    if (f.size > 3 * 1024 * 1024) { toast.error('That photo is over 3 MB. Please use a smaller one.'); return }
    setBusy(true)
    try { onChange(await uploadFile('course-media', `site/${folder}/${Date.now()}-${safeName(f.name)}`, f)); toast.success('Photo uploaded. Remember to save.') }
    catch (e) { toast.error(errorMessage(e)) } finally { setBusy(false) }
  }
  return (
    <div className="flex items-center gap-3">
      <div className="grid h-16 w-24 shrink-0 place-items-center overflow-hidden rounded-xl bg-surface">
        {value ? <img src={imgSrc(value)} alt="" className="h-full w-full object-cover" /> : <ImagePlus className="h-6 w-6 text-ink-muted" />}
      </div>
      <div className="flex flex-wrap gap-2">
        <label className={cn('inline-flex cursor-pointer items-center gap-2 rounded-xl border border-line px-3 py-2 text-sm font-semibold hover:bg-surface', busy && 'opacity-60')}>
          <ImagePlus className="h-4 w-4" />{busy ? 'Uploading…' : value ? 'Change photo' : 'Upload photo'}
          <input type="file" accept="image/*" className="sr-only" disabled={busy} onChange={(e) => pick(e.target.files?.[0])} />
        </label>
        {value && <Button type="button" variant="ghost" size="sm" onClick={() => onChange('')}>Remove</Button>}
      </div>
    </div>
  )
}

const Check = ({ checked, onChange, children }: { checked: boolean; onChange: (v: boolean) => void; children: ReactNode }) => (
  <label className="flex items-center gap-2 text-sm font-medium"><input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="h-4 w-4 accent-brand" />{children}</label>
)
const Actions = ({ onCancel, busy, label = 'Save', onDelete }: { onCancel: () => void; busy: boolean; label?: string; onDelete?: () => void }) => (
  <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
    {onDelete ? <Button type="button" variant="ghost" className="text-red-600" onClick={onDelete}><Trash2 className="h-4 w-4" />Delete</Button> : <span />}
    <div className="flex gap-3"><Button type="button" variant="outline" onClick={onCancel}>Cancel</Button><Button type="submit" loading={busy}>{label}</Button></div>
  </div>
)

// ───────────── exam preparation ─────────────
type ExamDraft = { id?: string; name: string; audience: string; description: string; image_url: string; status: SiteExam['status']; registration_closes: string; classes_start: string; exam_starts: string; exam_ends: string; subjects: string; sort_order: string; is_published: boolean }
type PkgDraft = { id?: string; exam_id: string; name: string; subjects: string; subjects_note: string; features: string; duration: string; price: string; price_note: string; is_featured: boolean; sort_order: string; is_published: boolean }

function ExamsTab() {
  const exams = useSite<SiteExam>('site_exams', 'sort_order')
  const pkgs = useSite<SitePackage>('site_exam_packages', 'sort_order')
  const { save, remove, busy } = useSaver()
  const [e, setE] = useState<ExamDraft | null>(null)
  const [p, setP] = useState<PkgDraft | null>(null)
  const [confirmDel, setConfirmDel] = useState<{ table: string; id: string; label: string } | null>(null)

  const editExam = (x?: SiteExam) => setE(x
    ? { id: x.id, name: x.name, audience: x.audience ?? '', description: x.description ?? '', image_url: x.image_url ?? '', status: x.status, registration_closes: x.registration_closes ?? '', classes_start: x.classes_start ?? '', exam_starts: x.exam_starts ?? '', exam_ends: x.exam_ends ?? '', subjects: x.subjects.join('\n'), sort_order: String(x.sort_order), is_published: x.is_published }
    : { name: '', audience: '', description: '', image_url: '', status: 'open', registration_closes: '', classes_start: '', exam_starts: '', exam_ends: '', subjects: '', sort_order: String(((exams.data?.length ?? 0) + 1) * 10), is_published: true })
  const editPkg = (examId: string, x?: SitePackage) => setP(x
    ? { id: x.id, exam_id: x.exam_id, name: x.name, subjects: x.subjects.join('\n'), subjects_note: x.subjects_note ?? '', features: x.features.join('\n'), duration: x.duration ?? '', price: x.price_kobo === null ? '' : String(x.price_kobo / 100), price_note: x.price_note ?? '', is_featured: x.is_featured, sort_order: String(x.sort_order), is_published: x.is_published }
    : { exam_id: examId, name: '', subjects: '', subjects_note: '', features: '', duration: '', price: '', price_note: '', is_featured: false, sort_order: '0', is_published: true })

  const saveExam = (ev: FormEvent) => {
    ev.preventDefault(); if (!e) return
    save('site_exams', e.id, {
      name: e.name.trim(), audience: nullIf(e.audience), description: nullIf(e.description), image_url: nullIf(e.image_url), status: e.status,
      registration_closes: e.registration_closes || null, classes_start: e.classes_start || null, exam_starts: e.exam_starts || null, exam_ends: e.exam_ends || null,
      subjects: lines(e.subjects), sort_order: Number(e.sort_order) || 0, is_published: e.is_published, updated_at: new Date().toISOString(),
    }, () => setE(null))
  }
  const savePkg = (ev: FormEvent) => {
    ev.preventDefault(); if (!p) return
    const price = p.price.trim() === '' ? null : Math.round(Number(p.price) * 100)
    if (price !== null && (!isFinite(price) || price < 0)) { toast.error('Enter the price in naira, or leave it empty for “price on request”.'); return }
    save('site_exam_packages', p.id, {
      exam_id: p.exam_id, name: p.name.trim(), subjects: lines(p.subjects), subjects_note: nullIf(p.subjects_note), features: p.features.split('\n').map((x) => x.trim()).filter(Boolean),
      duration: nullIf(p.duration), price_kobo: price, price_note: nullIf(p.price_note), is_featured: p.is_featured, sort_order: Number(p.sort_order) || 0, is_published: p.is_published, updated_at: new Date().toISOString(),
    }, () => setP(null))
  }

  if (exams.error) return <ErrorState error={exams.error} onRetry={() => exams.refetch()} />
  if (exams.isLoading || pkgs.isLoading) return <Skeleton className="h-72" />
  const list = exams.data ?? []
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-ink-muted">Shown on the website’s <b>Examination Preparation</b> page, in this order. Each exam can have packages with their subjects and price.</p>
        <Button onClick={() => editExam()}><Plus className="h-4 w-4" />Add exam</Button>
      </div>
      {list.length === 0 ? <EmptyState icon={Trophy} title="No exams yet" body="Add WAEC, NECO, JAMB and others." /> : list.map((x) => {
        const mine = (pkgs.data ?? []).filter((k) => k.exam_id === x.id)
        const dates = [['Registration closes', x.registration_closes], ['Classes start', x.classes_start], ['Exam starts', x.exam_starts], ['Exam ends', x.exam_ends]].filter(([, v]) => v) as [string, string][]
        return (
          <Card key={x.id} className="overflow-hidden">
            <div className="flex flex-col gap-4 p-5 sm:flex-row">
              {x.image_url ? <img src={imgSrc(x.image_url)} alt="" className="h-28 w-full rounded-xl object-cover sm:w-44" /> : <div className="grid h-28 w-full place-items-center rounded-xl bg-surface sm:w-44"><ImagePlus className="h-6 w-6 text-ink-muted" /></div>}
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="font-display text-xl font-extrabold text-navy">{x.name}</h2>
                  <Badge tone={STATUS[x.status].tone}>{STATUS[x.status].label}</Badge>
                  {!x.is_published && <Badge tone="grey">Hidden</Badge>}
                </div>
                {x.audience && <p className="text-sm font-semibold text-leaf-700">{x.audience}</p>}
                {dates.length > 0 && <p className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-sm text-ink-muted"><CalendarDays className="h-4 w-4" />{dates.map(([k, v]) => <span key={k}>{k}: <b className="text-navy">{formatDate(v)}</b></span>)}</p>}
                <p className="mt-2 text-sm text-ink-muted">{x.subjects.length} subject{x.subjects.length === 1 ? '' : 's'} offered{x.subjects.length ? `: ${x.subjects.slice(0, 6).join(', ')}${x.subjects.length > 6 ? '…' : ''}` : ''}</p>
              </div>
              <Button variant="outline" size="sm" className="self-start" onClick={() => editExam(x)}><Pencil className="h-4 w-4" />Edit exam</Button>
            </div>
            <div className="border-t border-line bg-surface/60 p-5">
              <div className="mb-3 flex items-center justify-between gap-3"><h3 className="font-display font-bold text-navy">Packages</h3><Button size="sm" variant="ghost" onClick={() => editPkg(x.id)}><Plus className="h-4 w-4" />Add package</Button></div>
              {mine.length === 0 ? <p className="text-sm text-ink-muted">No packages yet. Visitors will be asked to contact the academy for details.</p> : (
                <div className="grid gap-3 md:grid-cols-2">{mine.map((k) => (
                  <div key={k.id} className="rounded-xl border border-line bg-white p-4">
                    <div className="flex items-start justify-between gap-2">
                      <div><p className="font-bold text-navy">{k.name}{k.is_featured && <Badge tone="blue" className="ml-2">Featured</Badge>}</p>
                        <p className="text-sm text-ink-muted">{k.subjects_note || k.subjects.join(', ') || 'No subjects listed'}</p></div>
                      {!k.is_published && <Badge tone="grey">Draft</Badge>}
                    </div>
                    <p className="mt-2 font-display text-xl font-extrabold text-navy">{k.price_kobo === null ? <span className="text-base font-semibold text-amber-700">No price yet (shows “price on request”)</span> : naira(k.price_kobo)}{k.price_note && <span className="ml-1 text-sm font-normal text-ink-muted">{k.price_note}</span>}</p>
                    <Button variant="outline" size="sm" className="mt-3" onClick={() => editPkg(x.id, k)}><Pencil className="h-4 w-4" />Edit package</Button>
                  </div>))}</div>
              )}
            </div>
          </Card>
        )
      })}

      <Dialog open={!!e} onClose={() => setE(null)} title={e?.id ? `Edit ${e.name || 'exam'}` : 'Add an exam'}>
        {e && (
          <form onSubmit={saveExam} className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Exam name"><Input required value={e.name} onChange={(v) => setE({ ...e, name: v.target.value })} placeholder="e.g. JAMB / UTME" /></Field>
              <Field label="Who it’s for"><Input value={e.audience} onChange={(v) => setE({ ...e, audience: v.target.value })} placeholder="e.g. SS3 candidates" /></Field>
            </div>
            <Field label="Short description"><Textarea rows={3} value={e.description} onChange={(v) => setE({ ...e, description: v.target.value })} /></Field>
            <Field label="Status"><Select value={e.status} onChange={(v) => setE({ ...e, status: v.target.value as SiteExam['status'] })}>
              <option value="open">Registration open</option><option value="coming_soon">Coming soon</option><option value="closed">Closed</option></Select></Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Registration closes"><Input type="date" value={e.registration_closes} onChange={(v) => setE({ ...e, registration_closes: v.target.value })} /></Field>
              <Field label="Our classes start"><Input type="date" value={e.classes_start} onChange={(v) => setE({ ...e, classes_start: v.target.value })} /></Field>
              <Field label="Exam starts"><Input type="date" value={e.exam_starts} onChange={(v) => setE({ ...e, exam_starts: v.target.value })} /></Field>
              <Field label="Exam ends"><Input type="date" value={e.exam_ends} onChange={(v) => setE({ ...e, exam_ends: v.target.value })} /></Field>
            </div>
            <Field label="Subjects offered" hint="One per line (or separated by commas)."><Textarea rows={5} value={e.subjects} onChange={(v) => setE({ ...e, subjects: v.target.value })} /></Field>
            <Field label="Photo"><PhotoField folder="exams" value={e.image_url} onChange={(u) => setE({ ...e, image_url: u })} /></Field>
            <div className="grid grid-cols-2 items-end gap-3">
              <Field label="Order on the page" hint="Smaller numbers come first."><Input type="number" value={e.sort_order} onChange={(v) => setE({ ...e, sort_order: v.target.value })} /></Field>
              <Check checked={e.is_published} onChange={(v) => setE({ ...e, is_published: v })}>Show on the website</Check>
            </div>
            <Actions onCancel={() => setE(null)} busy={busy} label="Save exam" onDelete={e.id ? () => setConfirmDel({ table: 'site_exams', id: e.id!, label: `${e.name} and all its packages` }) : undefined} />
          </form>
        )}
      </Dialog>

      <Dialog open={!!p} onClose={() => setP(null)} title={p?.id ? 'Edit package' : 'Add a package'}>
        {p && (
          <form onSubmit={savePkg} className="space-y-4">
            <Field label="Package name"><Input required value={p.name} onChange={(v) => setP({ ...p, name: v.target.value })} placeholder="e.g. JAMB Standard Package" /></Field>
            <Field label="Subjects included" hint="One per line, e.g. Use of English, Mathematics."><Textarea rows={4} value={p.subjects} onChange={(v) => setP({ ...p, subjects: v.target.value })} /></Field>
            <Field label="Subjects in one sentence (optional)" hint="e.g. Use of English + Mathematics + any 2 subjects for your course"><Input value={p.subjects_note} onChange={(v) => setP({ ...p, subjects_note: v.target.value })} /></Field>
            <Field label="What’s included" hint="One per line, e.g. Weekly classes · Full CBT mock exams."><Textarea rows={4} value={p.features} onChange={(v) => setP({ ...p, features: v.target.value })} /></Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Price (₦)" hint="Leave empty for “price on request”."><Input type="number" min={0} step="1" value={p.price} onChange={(v) => setP({ ...p, price: v.target.value })} /></Field>
              <Field label="Price note (optional)"><Input value={p.price_note} onChange={(v) => setP({ ...p, price_note: v.target.value })} placeholder="e.g. one-off payment" /></Field>
              <Field label="Length (optional)"><Input value={p.duration} onChange={(v) => setP({ ...p, duration: v.target.value })} placeholder="e.g. 12 weeks" /></Field>
              <Field label="Order"><Input type="number" value={p.sort_order} onChange={(v) => setP({ ...p, sort_order: v.target.value })} /></Field>
            </div>
            <div className="flex flex-wrap gap-5">
              <Check checked={p.is_published} onChange={(v) => setP({ ...p, is_published: v })}>Show on the website</Check>
              <Check checked={p.is_featured} onChange={(v) => setP({ ...p, is_featured: v })}>Highlight as “Most popular”</Check>
            </div>
            <Actions onCancel={() => setP(null)} busy={busy} label="Save package" onDelete={p.id ? () => setConfirmDel({ table: 'site_exam_packages', id: p.id!, label: p.name }) : undefined} />
          </form>
        )}
      </Dialog>

      <ConfirmDelete what={confirmDel?.label} busy={busy} onCancel={() => setConfirmDel(null)}
        onConfirm={() => confirmDel && remove(confirmDel.table, confirmDel.id, () => { setConfirmDel(null); setE(null); setP(null) })} />
    </div>
  )
}

function ConfirmDelete({ what, busy, onCancel, onConfirm }: { what?: string; busy: boolean; onCancel: () => void; onConfirm: () => void }) {
  return (
    <Dialog open={!!what} onClose={onCancel} title="Delete for good?">
      <p className="text-ink-muted"><b className="text-navy">{what}</b> will be removed from the website and can’t be brought back. To hide it for now instead, untick “Show on the website”.</p>
      <div className="mt-6 flex justify-end gap-3"><Button variant="outline" onClick={onCancel}>Cancel</Button><Button variant="danger" loading={busy} onClick={onConfirm}>Delete</Button></div>
    </Dialog>
  )
}

// ───────────── books & materials ─────────────
const BOOK_LEVELS = ['All levels', 'Primary', 'JSS', 'SSS', 'University', 'Exam preparation']
type BDraft = { id?: string; title: string; author: string; description: string; cover_url: string; format: Book['format']; level: string; subject: string; price: string; in_stock: boolean; sort_order: string; is_published: boolean }
function BooksTab() {
  const q = useSite<Book>('site_books', 'sort_order')
  const { save, remove, busy } = useSaver()
  const [d, setD] = useState<BDraft | null>(null)
  const [del, setDel] = useState<BDraft | null>(null)
  const edit = (b?: Book) => setD(b
    ? { id: b.id, title: b.title, author: b.author ?? '', description: b.description ?? '', cover_url: b.cover_url ?? '', format: b.format, level: b.level ?? 'All levels', subject: b.subject ?? '',
        price: b.price_kobo === null ? '' : String(b.price_kobo / 100), in_stock: b.in_stock, sort_order: String(b.sort_order), is_published: b.is_published }
    : { title: '', author: '', description: '', cover_url: '', format: 'print', level: 'All levels', subject: '', price: '', in_stock: true, sort_order: String(((q.data?.length ?? 0) + 1) * 10), is_published: true })
  const submit = (ev: FormEvent) => {
    ev.preventDefault(); if (!d) return
    const price = d.price.trim() === '' ? null : Math.round(Number(d.price) * 100)
    if (price !== null && (!isFinite(price) || price < 0)) { toast.error('Enter the price in naira, or leave it empty for “price on request”.'); return }
    save('site_books', d.id, {
      title: d.title.trim(), author: nullIf(d.author), description: nullIf(d.description), cover_url: nullIf(d.cover_url), format: d.format, level: nullIf(d.level), subject: nullIf(d.subject),
      price_kobo: price, in_stock: d.in_stock, sort_order: Number(d.sort_order) || 0, is_published: d.is_published, updated_at: new Date().toISOString(),
    }, () => setD(null))
  }
  if (q.error) return <ErrorState error={q.error} onRetry={() => q.refetch()} />
  if (q.isLoading) return <Skeleton className="h-60" />
  const list = q.data ?? []
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-ink-muted">Books, past questions and other materials on the website’s Books page. Buyers send an order request and get an email reply from the academy.</p>
        <Button onClick={() => edit()}><Plus className="h-4 w-4" />Add a book</Button>
      </div>
      {list.length === 0 ? <EmptyState icon={BookOpen} title="No books yet" body="Until you add one, the Books page says new materials are coming and invites visitors to tell you what they need." /> : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{list.map((b) => (
          <Card key={b.id} className="flex gap-4 p-4">
            <div className="grid h-28 w-20 shrink-0 place-items-center overflow-hidden rounded-lg bg-surface">
              {b.cover_url ? <img src={imgSrc(b.cover_url)} alt="" className="h-full w-full object-cover" /> : <BookOpen className="h-6 w-6 text-ink-muted" />}
            </div>
            <div className="min-w-0 flex-1">
              <p className="font-bold text-navy">{b.title}</p>
              <p className="text-xs text-ink-muted">{[b.format === 'digital' ? 'Digital (PDF)' : 'Printed', b.level, b.subject].filter(Boolean).join(' · ')}</p>
              <p className="mt-1 font-display text-lg font-extrabold text-navy">{b.price_kobo === null ? <span className="text-sm font-semibold text-ink-muted">Price on request</span> : naira(b.price_kobo)}</p>
              <div className="mt-1 flex flex-wrap gap-1">{!b.is_published && <Badge tone="grey">Hidden</Badge>}{!b.in_stock && <Badge tone="grey">Out of stock</Badge>}</div>
              <Button variant="outline" size="sm" className="mt-2" onClick={() => edit(b)}><Pencil className="h-4 w-4" />Edit</Button>
            </div>
          </Card>))}</div>
      )}
      <Dialog open={!!d} onClose={() => setD(null)} title={d?.id ? 'Edit book' : 'Add a book'}>
        {d && (
          <form onSubmit={submit} className="space-y-4">
            <Field label="Title"><Input required value={d.title} onChange={(v) => setD({ ...d, title: v.target.value })} placeholder="WAEC Mathematics Past Questions 2015–2026" /></Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Author (optional)"><Input value={d.author} onChange={(v) => setD({ ...d, author: v.target.value })} /></Field>
              <Field label="Type"><Select value={d.format} onChange={(v) => setD({ ...d, format: v.target.value as Book['format'] })}><option value="print">Printed book</option><option value="digital">Digital (PDF)</option></Select></Field>
              <Field label="Class / level"><Select value={d.level} onChange={(v) => setD({ ...d, level: v.target.value })}>{BOOK_LEVELS.map((l) => <option key={l}>{l}</option>)}</Select></Field>
              <Field label="Subject (optional)"><Input value={d.subject} onChange={(v) => setD({ ...d, subject: v.target.value })} placeholder="Mathematics" /></Field>
            </div>
            <Field label="Description"><Textarea rows={4} value={d.description} onChange={(v) => setD({ ...d, description: v.target.value })} placeholder="What's inside, number of pages, edition…" /></Field>
            <Field label="Cover picture"><PhotoField folder="books" value={d.cover_url} onChange={(u) => setD({ ...d, cover_url: u })} /></Field>
            <div className="grid grid-cols-2 items-end gap-3">
              <Field label="Price (₦)" hint="Leave empty for “price on request”."><Input inputMode="decimal" value={d.price} onChange={(v) => setD({ ...d, price: v.target.value })} placeholder="3500" /></Field>
              <Field label="Order" hint="Smaller numbers come first."><Input type="number" value={d.sort_order} onChange={(v) => setD({ ...d, sort_order: v.target.value })} /></Field>
            </div>
            <div className="flex flex-wrap gap-5">
              <Check checked={d.in_stock} onChange={(v) => setD({ ...d, in_stock: v })}>In stock</Check>
              <Check checked={d.is_published} onChange={(v) => setD({ ...d, is_published: v })}>Show on the website</Check>
            </div>
            <Actions onCancel={() => setD(null)} busy={busy} label="Save book" onDelete={d.id ? () => setDel(d) : undefined} />
          </form>
        )}
      </Dialog>
      <ConfirmDelete what={del ? `“${del.title}”` : undefined} busy={busy} onCancel={() => setDel(null)} onConfirm={() => del?.id && remove('site_books', del.id, () => { setDel(null); setD(null) })} />
    </div>
  )
}

// ───────────── achievements ─────────────
type AchDraft = { id?: string; value: string; label: string; sort_order: string; is_published: boolean }
function AchievementsTab() {
  const q = useSite<Achievement>('site_achievements', 'sort_order')
  const { save, remove, busy } = useSaver()
  const [d, setD] = useState<AchDraft | null>(null)
  const [del, setDel] = useState<AchDraft | null>(null)
  const submit = (ev: FormEvent) => {
    ev.preventDefault(); if (!d) return
    save('site_achievements', d.id, { value: d.value.trim(), label: d.label.trim(), sort_order: Number(d.sort_order) || 0, is_published: d.is_published }, () => setD(null))
  }
  if (q.error) return <ErrorState error={q.error} onRetry={() => q.refetch()} />
  if (q.isLoading) return <Skeleton className="h-60" />
  const list = q.data ?? []
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-ink-muted">The big numbers in the “Our achievements” section on the homepage, e.g. “500+ students taught” or “98% WAEC pass rate”. Only add results you can stand behind.</p>
        <Button onClick={() => setD({ value: '', label: '', sort_order: String((list.length + 1) * 10), is_published: true })}><Plus className="h-4 w-4" />Add achievement</Button>
      </div>
      {list.length === 0 ? <EmptyState icon={Award} title="No achievements yet" body="The website shows three facts about the platform until you add your own." /> : (
        <Card className="divide-y divide-line">{list.map((a) => (
          <div key={a.id} className="flex items-center gap-3 p-4">
            <span className="w-24 shrink-0 font-display text-xl font-extrabold text-leaf">{a.value}</span>
            <p className="min-w-0 flex-1 text-sm text-ink">{a.label}{!a.is_published && <Badge tone="grey" className="ml-2">Hidden</Badge>}</p>
            <Button variant="outline" size="sm" onClick={() => setD({ id: a.id, value: a.value, label: a.label, sort_order: String(a.sort_order), is_published: a.is_published })}><Pencil className="h-4 w-4" />Edit</Button>
          </div>))}</Card>
      )}
      <Dialog open={!!d} onClose={() => setD(null)} title={d?.id ? 'Edit achievement' : 'Add an achievement'}>
        {d && (
          <form onSubmit={submit} className="space-y-4">
            <Field label="Big number or short text" hint="e.g. 500+, 98%, 12 years"><Input required maxLength={20} value={d.value} onChange={(v) => setD({ ...d, value: v.target.value })} /></Field>
            <Field label="What it means"><Input required maxLength={120} value={d.label} onChange={(v) => setD({ ...d, label: v.target.value })} placeholder="Students taught since 2020" /></Field>
            <div className="grid grid-cols-2 items-end gap-3">
              <Field label="Order" hint="Smaller numbers come first."><Input type="number" value={d.sort_order} onChange={(v) => setD({ ...d, sort_order: v.target.value })} /></Field>
              <Check checked={d.is_published} onChange={(v) => setD({ ...d, is_published: v })}>Show on the website</Check>
            </div>
            <Actions onCancel={() => setD(null)} busy={busy} onDelete={d.id ? () => setDel(d) : undefined} />
          </form>
        )}
      </Dialog>
      <ConfirmDelete what={del ? `“${del.value}”` : undefined} busy={busy} onCancel={() => setDel(null)} onConfirm={() => del?.id && remove('site_achievements', del.id, () => { setDel(null); setD(null) })} />
    </div>
  )
}

// ───────────── testimonials ─────────────
type TDraft = { id?: string; name: string; role: string; quote: string; photo_url: string; rating: string; sort_order: string; is_published: boolean }
function TestimonialsTab() {
  const q = useSite<Testimonial>('site_testimonials', 'sort_order')
  const { save, remove, busy } = useSaver()
  const [d, setD] = useState<TDraft | null>(null)
  const [del, setDel] = useState<TDraft | null>(null)
  const submit = (ev: FormEvent) => {
    ev.preventDefault(); if (!d) return
    save('site_testimonials', d.id, { name: d.name.trim(), role: nullIf(d.role), quote: d.quote.trim(), photo_url: nullIf(d.photo_url), rating: d.rating ? Number(d.rating) : null, sort_order: Number(d.sort_order) || 0, is_published: d.is_published }, () => setD(null))
  }
  if (q.error) return <ErrorState error={q.error} onRetry={() => q.refetch()} />
  if (q.isLoading) return <Skeleton className="h-60" />
  const list = q.data ?? []
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-ink-muted">Real words from parents and students, shown on the homepage. Please only add quotes you have permission to use.</p>
        <Button onClick={() => setD({ name: '', role: '', quote: '', photo_url: '', rating: '5', sort_order: String((list.length + 1) * 10), is_published: true })}><Plus className="h-4 w-4" />Add testimonial</Button>
      </div>
      {list.length === 0 ? <EmptyState icon={MessageSquareQuote} title="No testimonials yet" body="Until you add one, the website invites families to share their story. Only add real words from real parents or students, with their permission." /> : (
        <div className="grid gap-4 md:grid-cols-2">{list.map((t) => (
          <Card key={t.id} className="p-5">
            <div className="flex items-start gap-3">
              {t.photo_url ? <img src={imgSrc(t.photo_url)} alt="" className="h-12 w-12 rounded-full object-cover" /> : <span className="grid h-12 w-12 place-items-center rounded-full bg-brand-50 font-bold text-brand">{t.name.slice(0, 1)}</span>}
              <div className="min-w-0 flex-1"><p className="font-bold text-navy">{t.name}</p>{t.role && <p className="text-sm text-ink-muted">{t.role}</p>}</div>
              {!t.is_published && <Badge tone="grey">Hidden</Badge>}
            </div>
            <p className="mt-3 text-sm italic text-ink">“{t.quote}”</p>
            {t.rating && <p className="mt-1 text-amber-500">{'★'.repeat(t.rating)}</p>}
            <Button variant="outline" size="sm" className="mt-3" onClick={() => setD({ id: t.id, name: t.name, role: t.role ?? '', quote: t.quote, photo_url: t.photo_url ?? '', rating: t.rating ? String(t.rating) : '', sort_order: String(t.sort_order), is_published: t.is_published })}><Pencil className="h-4 w-4" />Edit</Button>
          </Card>))}</div>
      )}
      <Dialog open={!!d} onClose={() => setD(null)} title={d?.id ? 'Edit testimonial' : 'Add a testimonial'}>
        {d && (
          <form onSubmit={submit} className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Name"><Input required value={d.name} onChange={(v) => setD({ ...d, name: v.target.value })} placeholder="e.g. Mrs Dachung" /></Field>
              <Field label="Who they are (optional)"><Input value={d.role} onChange={(v) => setD({ ...d, role: v.target.value })} placeholder="e.g. Parent of an SS3 student" /></Field>
            </div>
            <Field label="What they said"><Textarea required rows={4} maxLength={600} value={d.quote} onChange={(v) => setD({ ...d, quote: v.target.value })} /></Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Stars (optional)"><Select value={d.rating} onChange={(v) => setD({ ...d, rating: v.target.value })}><option value="">No stars</option>{[5, 4, 3].map((n) => <option key={n} value={n}>{'★'.repeat(n)}</option>)}</Select></Field>
              <Field label="Order"><Input type="number" value={d.sort_order} onChange={(v) => setD({ ...d, sort_order: v.target.value })} /></Field>
            </div>
            <Field label="Photo (optional)"><PhotoField folder="testimonials" value={d.photo_url} onChange={(u) => setD({ ...d, photo_url: u })} /></Field>
            <Check checked={d.is_published} onChange={(v) => setD({ ...d, is_published: v })}>Show on the website</Check>
            <Actions onCancel={() => setD(null)} busy={busy} onDelete={d.id ? () => setDel(d) : undefined} />
          </form>
        )}
      </Dialog>
      <ConfirmDelete what={del ? `${del.name}’s testimonial` : undefined} busy={busy} onCancel={() => setDel(null)} onConfirm={() => del?.id && remove('site_testimonials', del.id, () => { setDel(null); setD(null) })} />
    </div>
  )
}

// ───────────── announcements ─────────────
type ADraft = { id?: string; message: string; link_text: string; link_url: string; tone: Announcement['tone']; starts_at: string; ends_at: string; is_active: boolean }
const toLocal = (iso: string | null) => (iso ? new Date(new Date(iso).getTime() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16) : '')
function annState(a: Announcement) {
  const now = Date.now()
  if (!a.is_active) return { label: 'Switched off', tone: 'grey' as const }
  if (a.starts_at && new Date(a.starts_at).getTime() > now) return { label: `Starts ${formatDate(a.starts_at)}`, tone: 'amber' as const }
  if (a.ends_at && new Date(a.ends_at).getTime() <= now) return { label: 'Ended', tone: 'grey' as const }
  return { label: 'Showing now', tone: 'green' as const }
}
const TONE_BG: Record<Announcement['tone'], string> = { info: 'bg-brand text-white', success: 'bg-leaf text-navy', urgent: 'bg-red-600 text-white' }
function AnnouncementsTab() {
  const q = useSite<Announcement>('site_announcements', 'created_at', false)
  const { save, remove, busy } = useSaver()
  const [d, setD] = useState<ADraft | null>(null)
  const [del, setDel] = useState<ADraft | null>(null)
  const submit = (ev: FormEvent) => {
    ev.preventDefault(); if (!d) return
    if (d.link_url && !/^(https?:\/\/|\/|#)/.test(d.link_url.trim())) { toast.error('The link must start with https://, / or #'); return }
    save('site_announcements', d.id, {
      message: d.message.trim(), link_text: nullIf(d.link_text), link_url: nullIf(d.link_url), tone: d.tone,
      starts_at: d.starts_at ? new Date(d.starts_at).toISOString() : null, ends_at: d.ends_at ? new Date(d.ends_at).toISOString() : null, is_active: d.is_active,
    }, () => setD(null))
  }
  if (q.error) return <ErrorState error={q.error} onRetry={() => q.refetch()} />
  if (q.isLoading) return <Skeleton className="h-60" />
  const list = q.data ?? []
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-ink-muted">A strip across the top of the website, e.g. “WAEC classes start 6 January — register now”. Set an end date and it disappears by itself.</p>
        <Button onClick={() => setD({ message: '', link_text: '', link_url: '', tone: 'info', starts_at: '', ends_at: '', is_active: true })}><Plus className="h-4 w-4" />New announcement</Button>
      </div>
      {list.length === 0 ? <EmptyState icon={Megaphone} title="No announcements" body="Nothing shows on the website until you add one." /> : list.map((a) => {
        const st = annState(a)
        return (
          <Card key={a.id} className="p-5">
            <div className={cn('rounded-xl px-4 py-2.5 text-sm font-semibold', TONE_BG[a.tone])}>{a.message}{a.link_text && <span className="ml-2 underline">{a.link_text} →</span>}</div>
            <div className="mt-3 flex flex-wrap items-center gap-3 text-sm text-ink-muted">
              <Badge tone={st.tone}>{st.label}</Badge>
              {a.ends_at && <span>Until {formatDate(a.ends_at)}</span>}
              <Button variant="outline" size="sm" className="ml-auto" onClick={() => setD({ id: a.id, message: a.message, link_text: a.link_text ?? '', link_url: a.link_url ?? '', tone: a.tone, starts_at: toLocal(a.starts_at), ends_at: toLocal(a.ends_at), is_active: a.is_active })}><Pencil className="h-4 w-4" />Edit</Button>
            </div>
          </Card>
        )
      })}
      <Dialog open={!!d} onClose={() => setD(null)} title={d?.id ? 'Edit announcement' : 'New announcement'}>
        {d && (
          <form onSubmit={submit} className="space-y-4">
            <Field label="Message" hint="Keep it short: one sentence."><Input required maxLength={180} value={d.message} onChange={(v) => setD({ ...d, message: v.target.value })} placeholder="e.g. JAMB 2027 classes start 6 January" /></Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Button text (optional)"><Input value={d.link_text} onChange={(v) => setD({ ...d, link_text: v.target.value })} placeholder="e.g. Register now" /></Field>
              <Field label="Button link (optional)" hint="e.g. /register or #exams"><Input value={d.link_url} onChange={(v) => setD({ ...d, link_url: v.target.value })} /></Field>
            </div>
            <Field label="Colour"><Select value={d.tone} onChange={(v) => setD({ ...d, tone: v.target.value as Announcement['tone'] })}><option value="info">Blue (news)</option><option value="success">Green (good news, offers)</option><option value="urgent">Red (urgent, deadline)</option></Select></Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Show from (optional)"><Input type="datetime-local" value={d.starts_at} onChange={(v) => setD({ ...d, starts_at: v.target.value })} /></Field>
              <Field label="Show until (optional)"><Input type="datetime-local" value={d.ends_at} onChange={(v) => setD({ ...d, ends_at: v.target.value })} /></Field>
            </div>
            <Check checked={d.is_active} onChange={(v) => setD({ ...d, is_active: v })}>Switched on</Check>
            <div className={cn('rounded-xl px-4 py-2.5 text-sm font-semibold', TONE_BG[d.tone])}>{d.message || 'Your message'}{d.link_text && <span className="ml-2 underline">{d.link_text} →</span>}</div>
            <Actions onCancel={() => setD(null)} busy={busy} onDelete={d.id ? () => setDel(d) : undefined} />
          </form>
        )}
      </Dialog>
      <ConfirmDelete what={del ? 'This announcement' : undefined} busy={busy} onCancel={() => setDel(null)} onConfirm={() => del?.id && remove('site_announcements', del.id, () => { setDel(null); setD(null) })} />
    </div>
  )
}

// ───────────── FAQ ─────────────
type FDraft = { id?: string; question: string; answer: string; sort_order: string; is_published: boolean }
function FaqTab() {
  const q = useSite<Faq>('site_faqs', 'sort_order')
  const { save, remove, busy } = useSaver()
  const [d, setD] = useState<FDraft | null>(null)
  const [del, setDel] = useState<FDraft | null>(null)
  const submit = (ev: FormEvent) => {
    ev.preventDefault(); if (!d) return
    save('site_faqs', d.id, { question: d.question.trim(), answer: d.answer.trim(), sort_order: Number(d.sort_order) || 0, is_published: d.is_published, updated_at: new Date().toISOString() }, () => setD(null))
  }
  if (q.error) return <ErrorState error={q.error} onRetry={() => q.refetch()} />
  if (q.isLoading) return <Skeleton className="h-60" />
  const list = q.data ?? []
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-ink-muted">The “Frequently asked questions” on the homepage, in this order.</p>
        <Button onClick={() => setD({ question: '', answer: '', sort_order: String((list.length + 1) * 10), is_published: true })}><Plus className="h-4 w-4" />Add question</Button>
      </div>
      {list.length === 0 ? <EmptyState icon={HelpCircle} title="No questions yet" body="The FAQ section stays hidden until you add one." /> : (
        <Card className="divide-y divide-line">{list.map((f) => (
          <div key={f.id} className="flex items-start gap-3 p-4">
            <span className="mt-0.5 w-10 shrink-0 text-xs text-ink-muted">#{f.sort_order}</span>
            <div className="min-w-0 flex-1"><p className="font-bold text-navy">{f.question}{!f.is_published && <Badge tone="grey" className="ml-2">Hidden</Badge>}</p><p className="mt-1 line-clamp-2 text-sm text-ink-muted">{f.answer}</p></div>
            <Button variant="outline" size="sm" onClick={() => setD({ id: f.id, question: f.question, answer: f.answer, sort_order: String(f.sort_order), is_published: f.is_published })}><Pencil className="h-4 w-4" />Edit</Button>
          </div>))}</Card>
      )}
      <Dialog open={!!d} onClose={() => setD(null)} title={d?.id ? 'Edit question' : 'Add a question'}>
        {d && (
          <form onSubmit={submit} className="space-y-4">
            <Field label="Question"><Input required value={d.question} onChange={(v) => setD({ ...d, question: v.target.value })} /></Field>
            <Field label="Answer"><Textarea required rows={6} value={d.answer} onChange={(v) => setD({ ...d, answer: v.target.value })} /></Field>
            <div className="grid grid-cols-2 items-end gap-3">
              <Field label="Order" hint="Smaller numbers come first."><Input type="number" value={d.sort_order} onChange={(v) => setD({ ...d, sort_order: v.target.value })} /></Field>
              <Check checked={d.is_published} onChange={(v) => setD({ ...d, is_published: v })}>Show on the website</Check>
            </div>
            <Actions onCancel={() => setD(null)} busy={busy} onDelete={d.id ? () => setDel(d) : undefined} />
          </form>
        )}
      </Dialog>
      <ConfirmDelete what={del ? `“${del.question}”` : undefined} busy={busy} onCancel={() => setDel(null)} onConfirm={() => del?.id && remove('site_faqs', del.id, () => { setDel(null); setD(null) })} />
    </div>
  )
}

// ───────────── page ─────────────
const TABS = [
  { key: 'exams', label: 'Exam preparation', icon: Trophy, el: <ExamsTab /> },
  { key: 'books', label: 'Books', icon: BookOpen, el: <BooksTab /> },
  { key: 'achievements', label: 'Achievements', icon: Award, el: <AchievementsTab /> },
  { key: 'testimonials', label: 'Testimonials', icon: MessageSquareQuote, el: <TestimonialsTab /> },
  { key: 'announcements', label: 'Announcements', icon: Megaphone, el: <AnnouncementsTab /> },
  { key: 'faq', label: 'FAQ', icon: HelpCircle, el: <FaqTab /> },
] as const

export default function WebsiteContent() {
  const [tab, setTab] = useState<(typeof TABS)[number]['key']>('exams')
  return (
    <div>
      <PageHeader title="Website Content" subtitle="Changes show on the public website as soon as you save. Visitors may need to refresh the page."
        action={<a href="/#exams" target="_blank" rel="noreferrer" className="inline-flex items-center gap-2 rounded-xl border border-line bg-white px-4 py-2.5 text-sm font-semibold hover:bg-surface">View website <ExternalLink className="h-4 w-4" /></a>} />
      <div role="tablist" className="mb-6 flex gap-2 overflow-x-auto pb-1">
        {TABS.map((t) => (
          <button key={t.key} role="tab" aria-selected={tab === t.key} onClick={() => setTab(t.key)}
            className={cn('inline-flex shrink-0 items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold', tab === t.key ? 'bg-navy text-white' : 'bg-white text-ink-muted hover:text-navy')}>
            <t.icon className="h-4 w-4" />{t.label}
          </button>
        ))}
      </div>
      {TABS.find((t) => t.key === tab)!.el}
    </div>
  )
}
