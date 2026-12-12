import { useEffect, useState, type FormEvent } from 'react'
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom'
import { safeNext } from '@/lib/next'
import { CheckCircle2, MailCheck } from 'lucide-react'
import { authErrorMessage, supabase } from '@/lib/supabase'
import { familyCall, isLearnerEmail, loginEmail, suggestUsername, USERNAME_RE } from '@/lib/learners'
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

function LevelFields({ level, cls, onLevel, onClass }: { level: string; cls: string; onLevel: (l: string) => void; onClass: (c: string) => void }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Field label="Education level">
        <Select value={level} onChange={(e) => onLevel(e.target.value)}>{Object.keys(LEVELS).map((l) => <option key={l}>{l}</option>)}</Select>
      </Field>
      <Field label={level === 'Exam candidate' ? 'Exam' : 'Class'}>
        <Select value={cls} onChange={(e) => onClass(e.target.value)}>{LEVELS[level]!.map((c) => <option key={c}>{c}</option>)}</Select>
      </Field>
    </div>
  )
}

const emptyChild = { child_name: '', level: 'Primary School', class_name: 'Primary 1', username: '', password: '' }

export default function Register() {
  const { user } = useAuth()
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const [who, setWho] = useState<'self' | 'child'>(params.get('for') === 'child' ? 'child' : 'self')
  const [form, setForm] = useState({ full_name: '', email: '', phone: '', password: '', level: 'Senior Secondary', class_name: 'SS1' })
  const [parent, setParent] = useState({ parent_name: '', relationship: 'Mother', parent_email: '', parent_phone: '' })
  const [child, setChild] = useState(emptyChild)
  const [userEdited, setUserEdited] = useState(false)
  const [userState, setUserState] = useState<'idle' | 'checking' | 'free' | 'taken' | 'format'>('idle')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [sentTo, setSentTo] = useState<string | null>(null)
  const [done, setDone] = useState<{ name: string; username: string; password: string; email: string } | null>(null)

  // check the username while the parent types (debounced)
  useEffect(() => {
    const u = child.username.trim().toLowerCase()
    if (who !== 'child' || !u) { setUserState('idle'); return }
    if (!USERNAME_RE.test(u)) { setUserState('format'); return }
    setUserState('checking')
    const t = setTimeout(() => {
      familyCall<{ available: boolean }>({ action: 'username_available', username: u })
        .then((r) => setUserState(r.available ? 'free' : 'taken')).catch(() => setUserState('idle'))
    }, 450)
    return () => clearTimeout(t)
  }, [child.username, who])

  if (params.get('as') === 'tutor') return <Navigate to="/apply-tutor" replace />
  const next = safeNext(params.get('next'))
  if (user && !done) return <Navigate to={next ?? '/'} replace />
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value }))
  const setP = (k: keyof typeof parent) => (e: { target: { value: string } }) => setParent((f) => ({ ...f, [k]: e.target.value }))

  function setChildName(v: string) {
    setChild((c) => ({ ...c, child_name: v, username: userEdited ? c.username : suggestUsername(v) }))
  }

  async function onSubmitSelf(e: FormEvent) {
    e.preventDefault()
    if (form.password.length < 8) { setError('Use at least 8 characters for your password.'); return }
    if (isLearnerEmail(form.email)) { setError('Please use your own email address.'); return }
    setBusy(true); setError(null)
    const { data, error } = await supabase.auth.signUp({
      email: form.email,
      password: form.password,
      options: {
        emailRedirectTo: `${window.location.origin}${next ?? '/student'}`,
        data: { role: 'student', full_name: form.full_name.trim(), phone: form.phone.trim(), education_level: form.level, class_name: form.class_name },
      },
    })
    setBusy(false)
    if (error) { setError(authErrorMessage(error.message)); return }
    if (data.session) navigate(next ?? '/student', { replace: true })
    else setSentTo(form.email)
  }

  async function onSubmitChild(e: FormEvent) {
    e.preventDefault()
    const username = child.username.trim().toLowerCase()
    if (!USERNAME_RE.test(username)) { setError('The username must start with a letter and use 3–30 letters, numbers, dots, dashes or underscores (no spaces).'); return }
    if (userState === 'taken') { setError('That username is taken. Try another one, for example add a number.'); return }
    if (child.password.length < 8) { setError('Use at least 8 characters for your child’s password.'); return }
    setBusy(true); setError(null)
    try {
      await familyCall({ action: 'register_child', ...parent, ...child, username, website: '' })
      setDone({ name: child.child_name.trim(), username, password: child.password, email: parent.parent_email.trim() })
    } catch (err) {
      setError((err as Error).message)
    } finally { setBusy(false) }
  }

  async function startLearning() {
    if (!done) return
    setBusy(true); setError(null)
    const { error } = await supabase.auth.signInWithPassword({ email: loginEmail(done.username), password: done.password })
    setBusy(false)
    if (error) { setError(authErrorMessage(error.message)); return }
    navigate(next ?? '/student', { replace: true })
  }

  function anotherChild() {
    setDone(null); setChild(emptyChild); setUserEdited(false); setError(null)
    window.scrollTo(0, 0)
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

  if (done) {
    const first = done.name.split(' ')[0] || done.name
    return (
      <AuthShell>
        <div className="space-y-5">
          <span className="grid h-14 w-14 place-items-center rounded-2xl bg-leaf-50 text-leaf-700"><CheckCircle2 className="h-7 w-7" /></span>
          <h1 className="font-display text-2xl font-extrabold text-navy">{first}’s account is ready</h1>
          <div className="rounded-2xl border border-line bg-surface p-4">
            <p className="text-sm text-ink-muted">To log in, type this <b>username</b> (no email needed) and the password you chose:</p>
            <p className="mt-2 font-display text-2xl font-extrabold tracking-tight text-navy">{done.username}</p>
          </div>
          <p className="text-sm text-ink-muted">We’ve emailed these details to <b className="text-navy">{done.email}</b>. Receipts and password resets for {first} will also go there.</p>
          {error && <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm font-medium text-red-700">{error}</p>}
          <Button size="lg" className="w-full" loading={busy} onClick={startLearning}>Start learning as {first}</Button>
          <Button size="lg" variant="outline" className="w-full" onClick={anotherChild}>Register another child</Button>
        </div>
      </AuthShell>
    )
  }

  const userHint =
    userState === 'checking' ? 'Checking…'
    : userState === 'free' ? '✓ Available. Your child will log in with this.'
    : userState === 'format' ? 'Start with a letter; use letters, numbers, dots, dashes or underscores (no spaces).'
    : 'Your child logs in with this username instead of an email.'

  return (
    <AuthShell>
      <h1 className="font-display text-3xl font-extrabold text-navy">Create an account</h1>
      <p className="mt-2 text-ink-muted">Free to join. Pay only when you enrol or book a tutor.</p>

      <fieldset className="mt-8">
        <legend className="mb-2 text-sm font-semibold text-ink-muted">Who is this account for?</legend>
        <div className="grid grid-cols-2 gap-2">
          {([['self', 'Myself', 'I’m the student'], ['child', 'My child', 'I’m a parent or guardian']] as const).map(([k, t, s]) => (
            <button key={k} type="button" aria-pressed={who === k} onClick={() => { setWho(k); setError(null) }}
              className={cn('rounded-xl border-2 px-3 py-3 text-left transition-colors', who === k ? 'border-brand bg-brand-50' : 'border-line hover:border-ink-muted')}>
              <span className="block font-semibold text-navy">{t}</span>
              <span className="text-xs text-ink-muted">{s}</span>
            </button>
          ))}
        </div>
        <p className="mt-2 text-xs text-ink-muted">Want to teach? <Link to="/apply-tutor" className="font-semibold text-brand hover:underline">Apply as a tutor</Link>. No account needed.</p>
      </fieldset>

      {who === 'self' ? (
        <form onSubmit={onSubmitSelf} className="mt-6 space-y-4">
          <Field label="Full name"><Input required autoComplete="name" value={form.full_name} onChange={set('full_name')} /></Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Email"><Input type="email" required autoComplete="email" value={form.email} onChange={set('email')} /></Field>
            <Field label="Phone"><Input type="tel" autoComplete="tel" placeholder="080…" value={form.phone} onChange={set('phone')} /></Field>
          </div>
          <LevelFields level={form.level} cls={form.class_name} onLevel={(l) => setForm((f) => ({ ...f, level: l, class_name: LEVELS[l]![0]! }))} onClass={(c) => setForm((f) => ({ ...f, class_name: c }))} />
          <Field label="Password" hint="At least 8 characters."><PasswordInput required minLength={8} autoComplete="new-password" value={form.password} onChange={set('password')} /></Field>
          {error && <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm font-medium text-red-700">{error}</p>}
          <Button type="submit" size="lg" className="w-full" loading={busy}>Create my account</Button>
          <p className="text-center text-sm text-ink-muted">Already registered? <Link to={next ? `/login?next=${encodeURIComponent(next)}` : '/login'} className="font-semibold text-brand hover:underline">Log in</Link></p>
        </form>
      ) : (
        <form onSubmit={onSubmitChild} className="mt-6 space-y-6">
          <p className="rounded-xl bg-brand-50 px-3 py-2 text-sm text-navy">Each child gets their own student portal and their own payments. Register one child at a time; you can use the same email for all your children.</p>
          <section className="space-y-4">
            <h2 className="font-display text-lg font-bold text-navy">Your details</h2>
            <div className="grid gap-4 sm:grid-cols-[1fr_150px]">
              <Field label="Your full name"><Input required autoComplete="name" value={parent.parent_name} onChange={setP('parent_name')} /></Field>
              <Field label="You are the child’s">
                <Select value={parent.relationship} onChange={setP('relationship')}>{['Mother', 'Father', 'Guardian', 'Other'].map((r) => <option key={r}>{r}</option>)}</Select>
              </Field>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Your email" hint="Receipts and login details come here."><Input type="email" required autoComplete="email" value={parent.parent_email} onChange={setP('parent_email')} /></Field>
              <Field label="Your phone"><Input type="tel" required autoComplete="tel" placeholder="080…" value={parent.parent_phone} onChange={setP('parent_phone')} /></Field>
            </div>
          </section>
          <section className="space-y-4">
            <h2 className="font-display text-lg font-bold text-navy">Your child</h2>
            <Field label="Child’s full name"><Input required autoComplete="off" value={child.child_name} onChange={(e) => setChildName(e.target.value)} /></Field>
            <LevelFields level={child.level} cls={child.class_name} onLevel={(l) => setChild((c) => ({ ...c, level: l, class_name: LEVELS[l]![0]! }))} onClass={(cl) => setChild((c) => ({ ...c, class_name: cl }))} />
            <Field label="Username for your child" hint={userState === 'taken' ? undefined : userHint} error={userState === 'taken' ? 'That username is taken. Try another, for example add a number.' : undefined}>
              <Input required autoComplete="off" autoCapitalize="none" spellCheck={false} placeholder="e.g. ada.okafor" value={child.username}
                onChange={(e) => { setUserEdited(true); setChild((c) => ({ ...c, username: e.target.value.toLowerCase().replace(/\s+/g, '') })) }} />
            </Field>
            <Field label="Password for your child" hint="At least 8 characters. Keep it somewhere safe."><PasswordInput required minLength={8} autoComplete="new-password" value={child.password} onChange={(e) => setChild((c) => ({ ...c, password: e.target.value }))} /></Field>
          </section>
          {error && <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm font-medium text-red-700">{error}</p>}
          <Button type="submit" size="lg" className="w-full" loading={busy} disabled={userState === 'taken'}>Create my child’s account</Button>
          <p className="text-center text-sm text-ink-muted">Already registered? <Link to="/login" className="font-semibold text-brand hover:underline">Log in</Link></p>
        </form>
      )}
    </AuthShell>
  )
}
