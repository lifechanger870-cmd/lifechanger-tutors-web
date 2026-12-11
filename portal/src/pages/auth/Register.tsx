import { useState, type FormEvent } from 'react'
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom'
import { safeNext } from '@/lib/next'
import { MailCheck } from 'lucide-react'
import { authErrorMessage, supabase } from '@/lib/supabase'
import { useAuth } from '@/hooks/useAuth'
import { Button } from '@/components/ui/button'
import { Field, Input, Select, PasswordInput } from '@/components/ui/input'
import { cn } from '@/lib/utils'
import { AuthShell } from './AuthShell'

const LEVELS: Record<string, string[]> = {
  'Primary School': ['Primary 1', 'Primary 2', 'Primary 3', 'Primary 4', 'Primary 5', 'Primary 6'],
  'Junior Secondary': ['JSS 1', 'JSS 2', 'JSS 3'],
  'Senior Secondary': ['SS1', 'SS2', 'SS3'],
  'University': ['100 Level', '200 Level', '300 Level', '400 Level'],
  'Exam candidate': ['WAEC', 'NECO', 'JAMB / UTME', 'BECE', 'Common Entrance', 'IJMB'],
}

export default function Register() {
  const { user } = useAuth()
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const [role, setRole] = useState<'student' | 'parent'>('student')
  const [form, setForm] = useState({ full_name: '', email: '', phone: '', password: '', level: 'Senior Secondary', class_name: 'SS1' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [sentTo, setSentTo] = useState<string | null>(null)

  if (params.get('as') === 'tutor') return <Navigate to="/apply-tutor" replace />
  const next = safeNext(params.get('next'))
  if (user) return <Navigate to={next ?? '/'} replace />
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value }))

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    if (form.password.length < 8) { setError('Use at least 8 characters for your password.'); return }
    setBusy(true); setError(null)
    const { data, error } = await supabase.auth.signUp({
      email: form.email,
      password: form.password,
      options: {
        emailRedirectTo: `${window.location.origin}${next ?? '/student'}`,
        data: {
          role, full_name: form.full_name.trim(), phone: form.phone.trim(),
          education_level: role === 'student' ? form.level : null,
          class_name: role === 'student' ? form.class_name : null,
        },
      },
    })
    setBusy(false)
    if (error) { setError(authErrorMessage(error.message)); return }
    if (data.session) navigate(next ?? '/student', { replace: true })
    else setSentTo(form.email)
  }

  if (sentTo) {
    return (
      <AuthShell>
        <div className="space-y-4 text-center">
          <span className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-leaf-50 text-leaf-700"><MailCheck className="h-7 w-7" /></span>
          <h1 className="font-display text-2xl font-extrabold text-navy">Confirm your email</h1>
          <p className="text-ink-muted">We sent a link to <b className="text-navy">{sentTo}</b>. Open it to activate your account, then log in.</p>
          <Link to="/login" className="inline-block font-semibold text-brand hover:underline">Go to log in</Link>
        </div>
      </AuthShell>
    )
  }

  return (
    <AuthShell>
      <h1 className="font-display text-3xl font-extrabold text-navy">Create your account</h1>
      <p className="mt-2 text-ink-muted">Free to join. Pay only when you enrol or book a tutor.</p>
      <form onSubmit={onSubmit} className="mt-8 space-y-4">
        <fieldset>
          <legend className="mb-2 text-sm font-semibold text-ink-muted">I am joining as</legend>
          <div className="grid grid-cols-2 gap-2">
            {(['student', 'parent'] as const).map((r) => (
              <button key={r} type="button" aria-pressed={role === r} onClick={() => setRole(r)}
                className={cn('rounded-xl border-2 px-3 py-3 text-left transition-colors', role === r ? 'border-brand bg-brand-50' : 'border-line hover:border-ink-muted')}>
                <span className="block font-semibold capitalize text-navy">{r}</span>
                <span className="text-xs text-ink-muted">{r === 'student' ? 'Learn and book tutors' : 'Follow your child'}</span>
              </button>
            ))}
          </div>
          <p className="mt-2 text-xs text-ink-muted">Want to teach? <Link to="/apply-tutor" className="font-semibold text-brand hover:underline">Apply as a tutor</Link> — no account needed.</p>
        </fieldset>
        <Field label="Full name"><Input required autoComplete="name" value={form.full_name} onChange={set('full_name')} /></Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Email"><Input type="email" required autoComplete="email" value={form.email} onChange={set('email')} /></Field>
          <Field label="Phone"><Input type="tel" autoComplete="tel" placeholder="080…" value={form.phone} onChange={set('phone')} /></Field>
        </div>
        {role === 'student' && (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Education level">
              <Select value={form.level} onChange={(e) => setForm((f) => ({ ...f, level: e.target.value, class_name: LEVELS[e.target.value]![0]! }))}>
                {Object.keys(LEVELS).map((l) => <option key={l}>{l}</option>)}
              </Select>
            </Field>
            <Field label={form.level === 'Exam candidate' ? 'Exam' : 'Class'}>
              <Select value={form.class_name} onChange={set('class_name')}>
                {LEVELS[form.level]!.map((c) => <option key={c}>{c}</option>)}
              </Select>
            </Field>
          </div>
        )}
        <Field label="Password" hint="At least 8 characters."><PasswordInput required minLength={8} autoComplete="new-password" value={form.password} onChange={set('password')} /></Field>
        {error && <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm font-medium text-red-700">{error}</p>}
        <Button type="submit" size="lg" className="w-full" loading={busy}>Create {role} account</Button>
        <p className="text-center text-sm text-ink-muted">Already registered? <Link to={next ? `/login?next=${encodeURIComponent(next)}` : '/login'} className="font-semibold text-brand hover:underline">Log in</Link></p>
      </form>
    </AuthShell>
  )
}
