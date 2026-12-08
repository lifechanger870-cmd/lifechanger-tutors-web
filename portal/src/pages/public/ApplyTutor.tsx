import { useState, type FormEvent, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { CheckCircle2, FileText, Mail, Plus, Trash2 } from 'lucide-react'
import { LEVELS, SUBJECTS, submitApplication, uploadApplicationFile, type DocKind, type TeachingMethod } from '@/hooks/marketQueries'
import { Chips } from '@/pages/tutor/ApplicationForm'
import { Card, CardBody, CardHeader } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Field, Input, Select } from '@/components/ui/input'
import { Textarea } from '@/components/ui/dialog'
import { errorMessage } from '@/lib/utils'

const MB = 1024 * 1024
const isDoc = (f: File) => /\.(pdf|docx?)$/i.test(f.name)
const isImage = (f: File) => f.type.startsWith('image/')

function Shell({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-screen bg-surface">
      <header className="sticky top-0 z-20 border-b border-line bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-5xl items-center gap-3 px-4 py-3 sm:px-6">
          <a href="/" className="flex items-center gap-2"><img src="/logo.png" alt="LifeChanger Tutors" className="h-11 w-auto" /></a>
          <div className="flex-1" />
          <a href="/" className="text-sm font-semibold text-ink-muted hover:text-navy">Home</a>
          <Link to="/login" className="rounded-xl border border-line px-4 py-2 text-sm font-semibold hover:bg-surface">Log in</Link>
        </div>
      </header>
      {children}
    </div>
  )
}

export default function ApplyTutor() {
  const [f, setF] = useState({
    email: '', full_name: '', phone: '', city: 'Jos', state: 'Plateau', area: '', qualification: '', institution: '', bio: '',
    subjects: [] as string[], levels: [] as string[], experience_years: '', teaching_method: 'both' as TeachingMethod,
    rate_online: '', rate_physical: '', working_days: '', working_hours: '', bank_name: '', account_number: '', account_name: '', website: '',
  })
  const [cv, setCv] = useState<File | null>(null)
  const [photo, setPhoto] = useState<File | null>(null)
  const [docs, setDocs] = useState<{ file: File; title: string; kind: DocKind }[]>([])
  const [agree, setAgree] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState<string | null>(null)
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }))
  const online = f.teaching_method !== 'physical'
  const physical = f.teaching_method !== 'online'

  const pick = (file: File | undefined, kind: 'cv' | 'photo' | 'doc') => {
    setError(null)
    if (!file) return null
    if (file.size > (kind === 'photo' ? 5 * MB : 10 * MB)) { setError(`${file.name} is too large (${kind === 'photo' ? 5 : 10} MB max).`); return null }
    if (kind === 'cv' && !isDoc(file)) { setError('Upload your CV as a PDF or Word document.'); return null }
    if (kind === 'photo' && !isImage(file)) { setError('Your photo must be an image (JPG or PNG).'); return null }
    if (kind === 'doc' && !isDoc(file) && !isImage(file)) { setError(`${file.name}: use a PDF, Word document or photo.`); return null }
    return file
  }

  async function submit(e: FormEvent) {
    e.preventDefault()
    setError(null)
    if (!cv) { setError('Upload your CV.'); return }
    if (!f.subjects.length) { setError('Choose at least one subject you teach.'); return }
    if (!f.levels.length) { setError('Choose at least one level you teach.'); return }
    if (f.account_number && !/^\d{10}$/.test(f.account_number)) { setError('Account number must be 10 digits.'); return }
    const id = crypto.randomUUID()
    try {
      setBusy('Uploading your CV…')
      const cv_path = await uploadApplicationFile(id, cv, 'cv')
      let photo_path = ''
      if (photo) { setBusy('Uploading your photo…'); photo_path = await uploadApplicationFile(id, photo, 'photo') }
      const documents: { title: string; kind: DocKind; path: string }[] = []
      for (const [i, d] of docs.entries()) {
        setBusy(`Uploading document ${i + 1} of ${docs.length}…`)
        documents.push({ title: d.title.trim() || d.file.name, kind: d.kind, path: await uploadApplicationFile(id, d.file, d.kind) })
      }
      setBusy('Sending your application…')
      await submitApplication(id, {
        ...f, email: f.email.trim(), experience_years: Number(f.experience_years || 0),
        rate_online_kobo: online ? Math.round(Number(f.rate_online || 0) * 100) : null,
        rate_physical_kobo: physical ? Math.round(Number(f.rate_physical || 0) * 100) : null,
        cv_path, photo_path, documents,
      })
      setDone(f.email.trim())
      window.scrollTo({ top: 0 })
    } catch (err) {
      setError(errorMessage(err))
    } finally { setBusy(null) }
  }

  if (done) {
    return (
      <Shell>
        <main className="mx-auto max-w-xl px-4 py-16 text-center sm:px-6">
          <span className="mx-auto grid h-16 w-16 place-items-center rounded-full bg-leaf/15 text-leaf-700"><CheckCircle2 className="h-9 w-9" aria-hidden /></span>
          <h1 className="mt-5 font-display text-3xl font-extrabold text-navy">Application received!</h1>
          <p className="mt-3 text-lg text-ink-muted">Thank you for applying to teach with LifeChanger Tutors.</p>
          <Card className="mt-6 flex gap-3 p-5 text-left">
            <Mail className="mt-0.5 h-5 w-5 shrink-0 text-brand" aria-hidden />
            <p className="text-sm">We’ve sent a confirmation to <b>{done}</b>. Our team will review your application and email you there with the decision — <b>keep checking your email</b>, including the spam folder. If you’re accepted, the email will contain your login details.</p>
          </Card>
          <a href="/" className="mt-8 inline-block font-semibold text-brand hover:underline">Back to the website</a>
        </main>
      </Shell>
    )
  }

  return (
    <Shell>
      <main className="mx-auto max-w-4xl space-y-6 px-4 py-8 sm:px-6">
        <div>
          <span className="text-sm font-bold uppercase tracking-wider text-leaf-700">Apply to teach</span>
          <h1 className="mt-1 font-display text-3xl font-extrabold text-navy sm:text-4xl">Become a LifeChanger tutor</h1>
          <p className="mt-2 max-w-2xl text-ink-muted">No account needed. Fill in your details and upload your CV. We’ll review your application and email you — if you’re accepted, we’ll send your login details.</p>
        </div>

        <form onSubmit={submit} className="space-y-6" noValidate={false}>
          {/* hidden from people; bots fill it in */}
          <input type="text" name="website" tabIndex={-1} autoComplete="off" className="hidden" aria-hidden value={f.website} onChange={(e) => set('website', e.target.value)} />

          <Card>
            <CardHeader title="Your details" />
            <CardBody className="grid gap-4 md:grid-cols-2">
              <Field label="Full name"><Input required autoComplete="name" value={f.full_name} onChange={(e) => set('full_name', e.target.value)} /></Field>
              <Field label="Email address" hint="We’ll send the decision and your login details here"><Input required type="email" autoComplete="email" value={f.email} onChange={(e) => set('email', e.target.value)} /></Field>
              <Field label="Phone number"><Input required type="tel" autoComplete="tel" value={f.phone} onChange={(e) => set('phone', e.target.value)} placeholder="080…" /></Field>
              <Field label="Years of teaching experience"><Input type="number" min={0} max={60} value={f.experience_years} onChange={(e) => set('experience_years', e.target.value)} /></Field>
              <Field label="City / town"><Input required value={f.city} onChange={(e) => set('city', e.target.value)} /></Field>
              <Field label="State"><Input required value={f.state} onChange={(e) => set('state', e.target.value)} /></Field>
              <Field label="Area (optional)" hint="Shown to students looking for home lessons, e.g. Rayfield"><Input value={f.area} onChange={(e) => set('area', e.target.value)} /></Field>
              <Field label="Photo of you (optional)" hint="A clear photo of your face, JPG or PNG, up to 5 MB"><Input type="file" accept="image/*" onChange={(e) => { const ok = pick(e.target.files?.[0], 'photo'); setPhoto(ok); if (!ok) e.target.value = '' }} /></Field>
            </CardBody>
          </Card>

          <Card>
            <CardHeader title="Qualifications and CV" />
            <CardBody className="space-y-4">
              <div className="grid gap-4 md:grid-cols-2">
                <Field label="Highest qualification"><Input required value={f.qualification} onChange={(e) => set('qualification', e.target.value)} placeholder="e.g. B.Sc. Physics Education" /></Field>
                <Field label="Institution attended"><Input required value={f.institution} onChange={(e) => set('institution', e.target.value)} placeholder="e.g. University of Jos" /></Field>
              </div>
              <Field label="Your CV" hint="PDF or Word document, up to 10 MB"><Input type="file" required accept=".pdf,.doc,.docx" onChange={(e) => { const ok = pick(e.target.files?.[0], 'cv'); setCv(ok); if (!ok) e.target.value = '' }} /></Field>
              <fieldset className="space-y-2">
                <legend className="text-sm font-semibold text-ink-muted">Certificates and ID (optional, recommended)</legend>
                {docs.map((d, i) => (
                  <div key={i} className="flex flex-wrap items-center gap-2 rounded-xl border border-line p-2">
                    <FileText className="h-4 w-4 text-brand" aria-hidden />
                    <span className="min-w-0 flex-1 truncate text-sm">{d.file.name}</span>
                    <Select aria-label="Document type" className="h-9 w-36" value={d.kind} onChange={(e) => setDocs((x) => x.map((y, j) => j === i ? { ...y, kind: e.target.value as DocKind } : y))}>
                      <option value="certificate">Certificate</option><option value="id">ID</option><option value="other">Other</option>
                    </Select>
                    <Input aria-label="Description" className="h-9 w-48" placeholder="e.g. Degree certificate" value={d.title} onChange={(e) => setDocs((x) => x.map((y, j) => j === i ? { ...y, title: e.target.value } : y))} />
                    <button type="button" aria-label={`Remove ${d.file.name}`} onClick={() => setDocs((x) => x.filter((_, j) => j !== i))} className="grid h-9 w-9 place-items-center rounded-lg text-red-700 hover:bg-red-50"><Trash2 className="h-4 w-4" /></button>
                  </div>
                ))}
                {docs.length < 6 && (
                  <label className="inline-flex min-h-[40px] cursor-pointer items-center gap-2 rounded-xl border border-dashed border-line px-4 text-sm font-semibold hover:border-brand">
                    <Plus className="h-4 w-4" />Add a certificate or ID
                    <input type="file" className="sr-only" accept=".pdf,.doc,.docx,image/*" onChange={(e) => { const ok = pick(e.target.files?.[0], 'doc'); if (ok) setDocs((x) => [...x, { file: ok, title: '', kind: 'certificate' }]); e.target.value = '' }} />
                  </label>
                )}
              </fieldset>
              <Field label="Introduce yourself" hint="How you teach and the results you’ve helped students get"><Textarea rows={4} value={f.bio} onChange={(e) => set('bio', e.target.value)} /></Field>
            </CardBody>
          </Card>

          <Card>
            <CardHeader title="What you teach" />
            <CardBody className="space-y-5">
              <Chips label="Subjects" options={SUBJECTS} value={f.subjects} onChange={(v) => set('subjects', v)} />
              <Chips label="Levels" options={LEVELS} value={f.levels} onChange={(v) => set('levels', v)} />
              <div className="grid gap-4 md:grid-cols-3">
                <Field label="How you teach"><Select value={f.teaching_method} onChange={(e) => set('teaching_method', e.target.value as TeachingMethod)}><option value="both">Online and physical</option><option value="online">Online only</option><option value="physical">Physical only</option></Select></Field>
                {online && <Field label="Hourly rate online (₦)"><Input type="number" min={500} step={100} required value={f.rate_online} onChange={(e) => set('rate_online', e.target.value)} /></Field>}
                {physical && <Field label="Hourly rate physical (₦)"><Input type="number" min={500} step={100} required value={f.rate_physical} onChange={(e) => set('rate_physical', e.target.value)} /></Field>}
                <Field label="Preferred days"><Input value={f.working_days} onChange={(e) => set('working_days', e.target.value)} placeholder="e.g. Weekdays and Saturday" /></Field>
                <Field label="Preferred hours"><Input value={f.working_hours} onChange={(e) => set('working_hours', e.target.value)} placeholder="e.g. 4pm – 8pm" /></Field>
              </div>
            </CardBody>
          </Card>

          <Card>
            <CardHeader title="Bank account for payouts (optional)" />
            <CardBody className="space-y-2">
              <div className="grid gap-4 md:grid-cols-3">
                <Field label="Bank"><Input value={f.bank_name} onChange={(e) => set('bank_name', e.target.value)} placeholder="e.g. GTBank" /></Field>
                <Field label="Account number"><Input inputMode="numeric" maxLength={10} value={f.account_number} onChange={(e) => set('account_number', e.target.value.replace(/\D/g, ''))} /></Field>
                <Field label="Account name"><Input value={f.account_name} onChange={(e) => set('account_name', e.target.value)} /></Field>
              </div>
              <p className="text-xs text-ink-muted">You can also add this later from your tutor dashboard. Only the academy’s admins can see it.</p>
            </CardBody>
          </Card>

          <label className="flex items-start gap-3 text-sm">
            <input type="checkbox" required checked={agree} onChange={(e) => setAgree(e.target.checked)} className="mt-0.5 h-5 w-5 accent-brand" />
            <span>The information I’ve given is true, and I agree that LifeChanger Online Academy may contact me and check my documents.</span>
          </label>
          {error && <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm font-medium text-red-700">{error}</p>}
          <div className="flex flex-wrap items-center justify-end gap-3">
            {busy && <span className="text-sm text-ink-muted" aria-live="polite">{busy}</span>}
            <Button type="submit" size="lg" loading={!!busy}>Submit application</Button>
          </div>
        </form>
      </main>
    </Shell>
  )
}
