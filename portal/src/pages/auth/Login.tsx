import { useState, type FormEvent } from 'react'
import { Link, Navigate, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { safeNext } from '@/lib/next'
import { toast } from 'sonner'
import { authErrorMessage, supabase } from '@/lib/supabase'
import { useAuth } from '@/hooks/useAuth'
import { Button } from '@/components/ui/button'
import { Field, Input, PasswordInput } from '@/components/ui/input'
import { AuthShell } from './AuthShell'

export default function Login() {
  const { user } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const [params] = useSearchParams()
  const from = (location.state as { from?: string } | null)?.from ?? safeNext(params.get('next')) ?? '/'
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [mode, setMode] = useState<'login' | 'reset'>('login')

  if (user) return <Navigate to={from} replace />

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    setBusy(true); setError(null)
    if (mode === 'reset') {
      const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: `${window.location.origin}/student/settings` })
      setBusy(false)
      if (error) setError(authErrorMessage(error.message))
      else { toast.success('Check your email for a link to reset your password.'); setMode('login') }
      return
    }
    const { error } = await supabase.auth.signInWithPassword({ email, password })
    setBusy(false)
    if (error) setError(error.message === 'Invalid login credentials' ? 'That email and password don’t match an account.' : authErrorMessage(error.message))
    else navigate(from, { replace: true })
  }

  return (
    <AuthShell>
      <h1 className="font-display text-3xl font-extrabold text-navy">{mode === 'login' ? 'Welcome back' : 'Reset your password'}</h1>
      <p className="mt-2 text-ink-muted">{mode === 'login' ? 'Log in to continue learning.' : 'We’ll email you a link to choose a new password.'}</p>
      <form onSubmit={onSubmit} className="mt-8 space-y-4" noValidate>
        <Field label="Email"><Input type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
        {mode === 'login' && (
          <Field label="Password"><PasswordInput autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
        )}
        {error && <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm font-medium text-red-700">{error}</p>}
        <Button type="submit" size="lg" className="w-full" loading={busy}>{mode === 'login' ? 'Log in' : 'Send reset link'}</Button>
      </form>
      <div className="mt-6 flex flex-wrap justify-between gap-3 text-sm">
        <button type="button" className="font-semibold text-brand hover:underline" onClick={() => { setMode(mode === 'login' ? 'reset' : 'login'); setError(null) }}>
          {mode === 'login' ? 'Forgot password?' : 'Back to log in'}
        </button>
        <span className="text-ink-muted">New here? <Link to={params.get('next') ? `/register?next=${encodeURIComponent(params.get('next')!)}` : '/register'} className="font-semibold text-brand hover:underline">Create an account</Link></span>
      </div>
    </AuthShell>
  )
}
