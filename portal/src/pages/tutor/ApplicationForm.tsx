import { useEffect, useState, type FormEvent } from 'react'
import { Camera, FileText, Trash2, Upload } from 'lucide-react'
import { toast } from 'sonner'
import { useAuth } from '@/hooks/useAuth'
import { supabase } from '@/lib/supabase'
import { DOC_KINDS, LEVELS, SUBJECTS, documentUrl, type DocKind, uploadTutorDocument, uploadTutorPhoto, useDeleteDocument, useMyTutorProfile, useSaveApplication, type TeachingMethod } from '@/hooks/marketQueries'
import { Card, CardBody, CardHeader } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Field, Input, Select } from '@/components/ui/input'
import { Textarea } from '@/components/ui/dialog'
import { cn, errorMessage, initials } from '@/lib/utils'

export function Chips({ options, value, onChange, label }: { options: string[]; value: string[]; onChange: (v: string[]) => void; label: string }) {
  return (
    <fieldset>
      <legend className="mb-2 text-sm font-semibold">{label}</legend>
      <div className="flex flex-wrap gap-2">
        {options.map((o) => {
          const on = value.includes(o)
          return (
            <button key={o} type="button" aria-pressed={on} onClick={() => onChange(on ? value.filter((x) => x !== o) : [...value, o])}
              className={cn('min-h-[36px] rounded-full border px-3 text-sm font-medium transition-colors', on ? 'border-brand bg-brand text-white' : 'border-line bg-white hover:border-brand')}>{o}</button>
          )
        })}
      </div>
    </fieldset>
  )
}

const empty = {
  full_name: '', phone: '', photo_url: '', city: 'Jos', state: 'Plateau', area: '', qualification: '', institution: '', bio: '',
  subjects: [] as string[], levels: [] as string[], experience_years: '0', teaching_method: 'both' as TeachingMethod,
  rate_online: '', rate_physical: '', working_days: '', working_hours: '',
}

export function ApplicationForm({ submitLabel, onSaved }: { submitLabel: string; onSaved?: () => void }) {
  const { user } = useAuth()
  const me = useMyTutorProfile()
  const save = useSaveApplication()
  const delDoc = useDeleteDocument()
  const [f, setF] = useState(empty)
  const [bank, setBank] = useState({ bank_name: '', account_number: '', account_name: '' })
  const [photoBusy, setPhotoBusy] = useState(false)
  const [doc, setDoc] = useState<{ file: File | null; title: string; kind: DocKind }>({ file: null, title: '', kind: 'certificate' })
  const [cv, setCv] = useState<File | null>(null)
  const [cvKey, setCvKey] = useState(0)
  const [cvBusy, setCvBusy] = useState(false)
  const currentCv = me.data?.docs.find((d) => d.kind === 'cv')
  const [docBusy, setDocBusy] = useState(false)

  useEffect(() => {
    const p = me.data?.profile
    const w = p?.pending_changes ?? {}   // changes waiting for the academy: show the tutor what they last saved
    if (p) setF({ full_name: w.full_name ?? p.full_name, phone: p.phone, photo_url: ('photo_url' in w ? w.photo_url : p.photo_url) ?? '', city: p.city, state: p.state, area: p.area ?? '', qualification: p.qualification,
      institution: p.institution, bio: w.bio ?? p.bio, subjects: p.subjects, levels: p.levels, experience_years: String(p.experience_years), teaching_method: p.teaching_method,
      rate_online: p.rate_online_kobo ? String(p.rate_online_kobo / 100) : '', rate_physical: p.rate_physical_kobo ? String(p.rate_physical_kobo / 100) : '',
      working_days: p.working_days ?? '', working_hours: p.working_hours ?? '' })
    else if (user) setF((x) => ({ ...x, full_name: x.full_name || (user.user_metadata?.full_name as string) || '', phone: x.phone || (user.user_metadata?.phone as string) || '' }))
    if (me.data?.bank) setBank({ bank_name: me.data.bank.bank_name, account_number: me.data.bank.account_number, account_name: me.data.bank.account_name })
  }, [me.data, user])
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }))
  const online = f.teaching_method !== 'physical'
  const physical = f.teaching_method !== 'online'

  const checkCv = (file?: File | null) => {
    if (!file) return null
    if (!/\.(pdf|docx?)$/i.test(file.name)) { toast.error('Upload your CV as a PDF or Word document.'); return null }
    if (file.size > 5 * 1024 * 1024) { toast.error('Your CV must be under 5 MB.'); return null }
    return file
  }
  /** Upload a new CV and remove the previous file. */
  const sendCv = async (file: File) => {
    if (!user) return
    const old = currentCv
    await uploadTutorDocument(user.id, file, `CV — ${f.full_name || 'tutor'}`, 'cv')
    if (old) await supabase.storage.from('tutor-documents').remove([old.storage_path])
    setCv(null); setCvKey((k) => k + 1)
    await me.refetch()
  }

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (bank.account_number && !/^\d{10}$/.test(bank.account_number.replace(/\s/g, ''))) { toast.error('Account number must be 10 digits.'); return }
    if (!currentCv && !cv) { toast.error('Upload your CV to submit your application.'); return }
    save.mutate({
      profile: { ...f, experience_years: Number(f.experience_years || 0),
        rate_online_kobo: online ? Math.round(Number(f.rate_online || 0) * 100) : null, rate_physical_kobo: physical ? Math.round(Number(f.rate_physical || 0) * 100) : null },
      bank: bank.account_number ? bank : null,
    }, {
      onSuccess: async () => {
        if (cv) {
          setCvBusy(true)
          try { await sendCv(cv) } catch (err) { toast.error(`Saved, but your CV didn’t upload: ${errorMessage(err)}`); return } finally { setCvBusy(false) }
        }
        toast.success('Saved'); onSaved?.()
      },
      onError: (err) => toast.error(errorMessage(err)),
    })
  }

  const onPhoto = async (file?: File) => {
    if (!file || !user) return
    if (!file.type.startsWith('image/') || file.size > 3 * 1024 * 1024) { toast.error('Choose an image under 3 MB.'); return }
    setPhotoBusy(true)
    try { set('photo_url', await uploadTutorPhoto(user.id, file)); toast.success('Photo uploaded — remember to save') } catch (err) { toast.error(errorMessage(err)) } finally { setPhotoBusy(false) }
  }
  const addDoc = async (e: FormEvent) => {
    e.preventDefault()
    if (!doc.file || !user) return
    if (doc.file.size > 10 * 1024 * 1024) { toast.error('Files must be under 10 MB.'); return }
    setDocBusy(true)
    try { await uploadTutorDocument(user.id, doc.file, doc.title || doc.file.name, doc.kind); await me.refetch(); setDoc({ file: null, title: '', kind: 'certificate' }); (e.target as HTMLFormElement).reset(); toast.success('Document uploaded') }
    catch (err) { toast.error(errorMessage(err)) } finally { setDocBusy(false) }
  }

  return (
    <div className="space-y-6">
      <form onSubmit={submit} className="space-y-6">
        {me.data?.profile?.status === 'approved' && (
          me.data.profile.pending_changes ? (
            <p className="rounded-2xl bg-amber-50 px-4 py-3 text-sm text-amber-900"><b>Waiting for the academy:</b> your new {Object.keys(me.data.profile.pending_changes).map((k) => (k === 'full_name' ? 'name' : k === 'photo_url' ? 'photo' : k)).join(', ')} will show on the website once approved. Students still see your previous version until then.</p>
          ) : me.data.profile.changes_note ? (
            <p className="rounded-2xl bg-red-50 px-4 py-3 text-sm text-red-800"><b>Your last changes weren’t accepted:</b> {me.data.profile.changes_note}</p>
          ) : (
            <p className="rounded-2xl bg-brand-50 px-4 py-3 text-sm text-navy">Changes to your <b>name, photo or bio</b> are checked by the academy before they show. Subjects, rates and other details update straight away.</p>
          )
        )}
        <Card>
          <CardHeader title="About you" />
          <CardBody className="space-y-4">
            <div className="flex flex-wrap items-center gap-4">
              {f.photo_url ? <img src={f.photo_url} alt="" className="h-20 w-20 rounded-full object-cover" /> : <span className="grid h-20 w-20 place-items-center rounded-full bg-brand text-xl font-bold text-white">{initials(f.full_name)}</span>}
              <label className={cn('inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-xl border border-line px-4 text-sm font-semibold hover:bg-surface', photoBusy && 'opacity-60')}>
                <Camera className="h-4 w-4" />{photoBusy ? 'Uploading…' : 'Upload a clear photo of your face'}
                <input type="file" accept="image/*" className="sr-only" disabled={photoBusy} onChange={(e) => onPhoto(e.target.files?.[0])} />
              </label>
            </div>
            <div className="grid gap-4 md:grid-cols-2">
              <Field label="Full name"><Input required value={f.full_name} onChange={(e) => set('full_name', e.target.value)} /></Field>
              <Field label="Phone number" hint="Shared with a student only after you confirm their lesson"><Input required type="tel" value={f.phone} onChange={(e) => set('phone', e.target.value)} /></Field>
              <Field label="City / town"><Input required value={f.city} onChange={(e) => set('city', e.target.value)} /></Field>
              <Field label="State"><Input required value={f.state} onChange={(e) => set('state', e.target.value)} /></Field>
              <Field label="Area (optional)" hint="Shown to students looking for physical lessons, e.g. Rayfield"><Input value={f.area} onChange={(e) => set('area', e.target.value)} /></Field>
              <Field label="Years of teaching experience"><Input type="number" min={0} max={60} value={f.experience_years} onChange={(e) => set('experience_years', e.target.value)} /></Field>
              <Field label="Highest qualification"><Input required value={f.qualification} onChange={(e) => set('qualification', e.target.value)} placeholder="e.g. B.Sc. Physics Education" /></Field>
              <Field label="Institution attended"><Input required value={f.institution} onChange={(e) => set('institution', e.target.value)} placeholder="e.g. University of Jos" /></Field>
            </div>
            <Field label="Introduce yourself to students" hint="How you teach, results you’ve helped students get"><Textarea rows={4} value={f.bio} onChange={(e) => set('bio', e.target.value)} /></Field>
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
            <p className="text-xs text-ink-muted">You set the exact times students can book in <b>My Availability</b> once you’re approved.</p>
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="Bank account for payouts" />
          <CardBody className="space-y-3">
            <div className="grid gap-4 md:grid-cols-3">
              <Field label="Bank"><Input value={bank.bank_name} onChange={(e) => setBank({ ...bank, bank_name: e.target.value })} placeholder="e.g. GTBank" /></Field>
              <Field label="Account number"><Input inputMode="numeric" maxLength={10} value={bank.account_number} onChange={(e) => setBank({ ...bank, account_number: e.target.value.replace(/\D/g, '') })} /></Field>
              <Field label="Account name"><Input value={bank.account_name} onChange={(e) => setBank({ ...bank, account_name: e.target.value })} /></Field>
            </div>
            <p className="text-xs text-ink-muted">Only you and the academy’s admins can see this. {me.data?.bank ? (me.data.bank.verified ? 'Verified by the academy.' : 'Not yet verified — changing it means it’s checked again.') : ''}</p>
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="Your CV" />
          <CardBody className="space-y-3">
            {currentCv && (
              <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-line px-4 py-3 text-sm">
                <FileText className="h-5 w-5 text-brand" aria-hidden />
                <span className="min-w-0 flex-1 truncate"><b>CV uploaded</b> <span className="text-ink-muted">· {new Date(currentCv.created_at).toLocaleDateString('en-NG', { day: 'numeric', month: 'short', year: 'numeric' })}</span></span>
                <button type="button" className="font-semibold text-brand hover:underline" onClick={async () => { try { window.open(await documentUrl(currentCv.storage_path), '_blank', 'noopener') } catch (err) { toast.error(errorMessage(err)) } }}>View</button>
              </div>
            )}
            <Field label={currentCv ? 'Replace your CV (optional)' : 'Upload your CV'} hint="PDF or Word document, up to 5 MB. You can replace it any time while your application is reviewed.">
              <Input key={cvKey} type="file" required={!currentCv} accept=".pdf,.doc,.docx,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                onChange={(e) => { const ok = checkCv(e.target.files?.[0]); setCv(ok); if (!ok) e.target.value = '' }} />
            </Field>
            {cv && currentCv && <p className="text-xs text-ink-muted">Your new CV replaces the old one when you click “{submitLabel}”.</p>}
          </CardBody>
        </Card>

        <div className="flex justify-end"><Button type="submit" size="lg" loading={save.isPending || cvBusy}>{submitLabel}</Button></div>
      </form>

      <Card>
        <CardHeader title="Certificates and ID" />
        <CardBody className="space-y-4">
          {!me.data?.profile ? <p className="text-sm text-ink-muted">Submit your application first, then upload your certificates and a means of ID here.</p> : (
            <>
              {me.data.docs.filter((d) => d.kind !== 'cv').length > 0 && (
                <ul className="divide-y divide-line rounded-2xl border border-line">
                  {me.data.docs.filter((d) => d.kind !== 'cv').map((d) => (
                    <li key={d.id} className="flex items-center gap-3 px-4 py-2.5 text-sm">
                      <FileText className="h-4 w-4 text-brand" aria-hidden />
                      <button type="button" className="min-w-0 flex-1 truncate text-left font-medium hover:text-brand" onClick={async () => { try { window.open(await documentUrl(d.storage_path), '_blank', 'noopener') } catch (err) { toast.error(errorMessage(err)) } }}>{d.title}</button>
                      <span className="text-xs text-ink-muted">{DOC_KINDS[d.kind]}</span>
                      <Button size="sm" variant="ghost" className="text-red-700" aria-label={`Delete ${d.title}`} onClick={() => delDoc.mutate(d, { onError: (err) => toast.error(errorMessage(err)) })}><Trash2 className="h-4 w-4" /></Button>
                    </li>
                  ))}
                </ul>
              )}
              <form onSubmit={addDoc} className="grid gap-3 md:grid-cols-[140px_1fr_1fr_auto] md:items-end">
                <Field label="Type"><Select value={doc.kind} onChange={(e) => setDoc({ ...doc, kind: e.target.value as DocKind })}><option value="certificate">Certificate</option><option value="id">ID (NIN, passport…)</option><option value="other">Other</option></Select></Field>
                <Field label="File (PDF or photo)"><Input type="file" required accept=".pdf,image/*" onChange={(e) => setDoc({ ...doc, file: e.target.files?.[0] ?? null })} /></Field>
                <Field label="What is it?"><Input value={doc.title} onChange={(e) => setDoc({ ...doc, title: e.target.value })} placeholder="e.g. Degree certificate, NIN slip" /></Field>
                <Button type="submit" loading={docBusy}><Upload className="h-4 w-4" />Upload</Button>
              </form>
            </>
          )}
        </CardBody>
      </Card>
    </div>
  )
}
