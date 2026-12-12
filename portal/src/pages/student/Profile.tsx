import { useEffect, useState, type FormEvent } from 'react'
import { Camera } from 'lucide-react'
import { toast } from 'sonner'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@/hooks/useAuth'
import { useProfile, useUpdateProfile } from '@/hooks/queries'
import { Card } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Field, Input, Select, PasswordInput } from '@/components/ui/input'
import { usernameOf } from '@/lib/learners'
import { Skeleton } from '@/components/ui/skeleton'
import { ErrorState, PageHeader } from '@/components/States'
import { cn, errorMessage, initials } from '@/lib/utils'

const LEVELS = ['Primary School', 'Junior Secondary', 'Senior Secondary', 'University', 'Exam candidate']
const SUBJECTS = ['Mathematics', 'English Language', 'Physics', 'Chemistry', 'Biology', 'Further Mathematics', 'Basic Science', 'Digital Technology',
  'Financial Accounting', 'Commerce', 'Literature in English', 'Government', 'CRS', 'Statistics', 'Calculus']
const EXAMS = ['WAEC', 'NECO', 'JAMB / UTME', 'BECE', 'Common Entrance', 'IJMB']

function Chips({ options, value, onChange, label }: { options: string[]; value: string[]; onChange: (v: string[]) => void; label: string }) {
  return (
    <fieldset>
      <legend className="mb-2 text-sm font-semibold text-ink-muted">{label}</legend>
      <div className="flex flex-wrap gap-2">
        {options.map((o) => {
          const on = value.includes(o)
          return (
            <button key={o} type="button" aria-pressed={on} onClick={() => onChange(on ? value.filter((x) => x !== o) : [...value, o])}
              className={cn('h-9 rounded-full border px-3 text-sm font-medium', on ? 'border-brand bg-brand-50 text-brand-600' : 'border-line bg-white hover:border-navy')}>{o}</button>
          )
        })}
      </div>
    </fieldset>
  )
}

function SecurityCard() {
  const { user, signOut } = useAuth()
  const [pw, setPw] = useState('')
  const [busy, setBusy] = useState(false)
  const change = async (e: FormEvent) => {
    e.preventDefault()
    if (pw.length < 8) { toast.error('Use at least 8 characters.'); return }
    setBusy(true)
    const { error } = await supabase.auth.updateUser({ password: pw })
    setBusy(false)
    if (error) toast.error(error.message); else { toast.success('Password changed'); setPw('') }
  }
  return (
    <Card className="space-y-5 p-6">
      <h2 className="font-display text-lg font-bold">Account and security</h2>
      <p className="text-sm text-ink-muted">Signed in as <b className="text-navy">{usernameOf(user?.email) ?? user?.email}</b>.{usernameOf(user?.email) ? ' This is your username. Password reset emails go to your parent.' : ' To change your email address, contact the academy.'}</p>
      <form onSubmit={change} className="flex flex-wrap items-end gap-3">
        <div className="min-w-[240px] flex-1"><Field label="New password"><PasswordInput autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} /></Field></div>
        <Button type="submit" variant="navy" loading={busy}>Change password</Button>
      </form>
      <Button variant="outline" onClick={() => signOut()}>Sign out of this device</Button>
    </Card>
  )
}

export default function Profile({ settings = false }: { settings?: boolean }) {
  const { user } = useAuth()
  const q = useProfile()
  const update = useUpdateProfile()
  const [f, setF] = useState({ full_name: '', phone: '', school: '', education_level: '', class_name: '', subjects_of_interest: [] as string[], exam_targets: [] as string[] })
  const [uploading, setUploading] = useState(false)

  useEffect(() => {
    if (q.data) setF({
      full_name: q.data.full_name, phone: q.data.phone ?? '', school: q.data.school ?? '', education_level: q.data.education_level ?? '',
      class_name: q.data.class_name ?? '', subjects_of_interest: q.data.subjects_of_interest, exam_targets: q.data.exam_targets,
    })
  }, [q.data])

  if (q.error) return <ErrorState error={q.error} onRetry={() => q.refetch()} />
  if (q.isLoading) return <Skeleton className="h-96" />
  if (settings) return <div className="max-w-3xl"><PageHeader title="Settings" /><SecurityCard /></div>

  const save = (e: FormEvent) => {
    e.preventDefault()
    if (!f.full_name.trim()) { toast.error('Enter your full name.'); return }
    update.mutate({ ...f, full_name: f.full_name.trim(), phone: f.phone || null, school: f.school || null, education_level: f.education_level || null, class_name: f.class_name || null },
      { onSuccess: () => toast.success('Profile saved'), onError: (err) => toast.error(errorMessage(err)) })
  }

  const uploadAvatar = async (file: File) => {
    if (!user) return
    if (file.size > 2 * 1024 * 1024) { toast.error('Choose an image under 2 MB.'); return }
    setUploading(true)
    try {
      const path = `${user.id}/avatar-${Date.now()}.${file.name.split('.').pop() ?? 'jpg'}`
      const { error } = await supabase.storage.from('avatars').upload(path, file, { upsert: false, contentType: file.type })
      if (error) throw error
      const url = supabase.storage.from('avatars').getPublicUrl(path).data.publicUrl
      await update.mutateAsync({ avatar_url: url })
      toast.success('Photo updated')
    } catch (e) { toast.error(errorMessage(e)) } finally { setUploading(false) }
  }

  return (
    <div className="max-w-3xl space-y-6">
      <PageHeader title="My Profile" subtitle="This helps us recommend the right courses and tutors." />
      <Card className="p-6">
        <div className="mb-6 flex items-center gap-5">
          {q.data?.avatar_url
            ? <img src={q.data.avatar_url} alt="" className="h-20 w-20 rounded-full object-cover" />
            : <span className="grid h-20 w-20 place-items-center rounded-full bg-brand font-display text-2xl font-bold text-white">{initials(f.full_name)}</span>}
          <label className={cn('inline-flex h-10 cursor-pointer items-center gap-2 rounded-xl border border-line px-4 text-sm font-semibold hover:border-navy', uploading && 'opacity-60')}>
            <Camera className="h-4 w-4" aria-hidden />{uploading ? 'Uploading…' : 'Change photo'}
            <input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" disabled={uploading}
              onChange={(e) => { const file = e.target.files?.[0]; if (file) void uploadAvatar(file); e.target.value = '' }} />
          </label>
        </div>
        <form onSubmit={save} className="space-y-5">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Full name"><Input value={f.full_name} onChange={(e) => setF({ ...f, full_name: e.target.value })} autoComplete="name" required /></Field>
            {usernameOf(user?.email) ? <Field label="Username"><Input value={usernameOf(user?.email)!} disabled /></Field> : <Field label="Email"><Input value={user?.email ?? ''} disabled /></Field>}
            <Field label="Phone"><Input type="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} autoComplete="tel" /></Field>
            <Field label="School"><Input value={f.school} onChange={(e) => setF({ ...f, school: e.target.value })} placeholder="e.g. Government Secondary School, Jos" /></Field>
            <Field label="Education level">
              <Select value={f.education_level} onChange={(e) => setF({ ...f, education_level: e.target.value })}><option value="">Choose…</option>{LEVELS.map((l) => <option key={l}>{l}</option>)}</Select>
            </Field>
            <Field label="Class"><Input value={f.class_name} onChange={(e) => setF({ ...f, class_name: e.target.value })} placeholder="e.g. SS2 or 200 Level" /></Field>
          </div>
          <Chips label="Subjects of interest" options={SUBJECTS} value={f.subjects_of_interest} onChange={(v) => setF({ ...f, subjects_of_interest: v })} />
          <Chips label="Examination targets" options={EXAMS} value={f.exam_targets} onChange={(v) => setF({ ...f, exam_targets: v })} />
          <Button type="submit" loading={update.isPending}>Save profile</Button>
        </form>
      </Card>
    </div>
  )
}
