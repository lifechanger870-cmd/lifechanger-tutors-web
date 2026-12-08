import { useState, type FormEvent, type ReactNode } from 'react'
import { KeyRound } from 'lucide-react'
import { toast } from 'sonner'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@/hooks/useAuth'
import { Button } from '@/components/ui/button'
import { Field, PasswordInput } from '@/components/ui/input'
import { errorMessage } from '@/lib/utils'

/** Accounts created by the academy (with an emailed temporary password) must choose their own password first. */
export function ChangePasswordGate({ children }: { children: ReactNode }) {
  const { user, signOut } = useAuth()
  const [pw, setPw] = useState('')
  const [pw2, setPw2] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  if (!user?.user_metadata?.must_change_password) return <>{children}</>

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setError(null)
    if (pw.length < 8) { setError('Use at least 8 characters.'); return }
    if (pw !== pw2) { setError('The two passwords don’t match.'); return }
    setBusy(true)
    const { error } = await supabase.auth.updateUser({ password: pw, data: { must_change_password: false } })
    setBusy(false)
    if (error) { setError(errorMessage(error)); return }
    toast.success('Password saved. Welcome!')
  }

  return (
    <div className="grid min-h-screen place-items-center bg-surface p-4">
      <form onSubmit={submit} className="w-full max-w-md space-y-5 rounded-3xl bg-white p-8 shadow-xl">
        <img src="/logo.png" alt="LifeChanger Tutors" className="h-12 w-auto" />
        <div>
          <span className="grid h-12 w-12 place-items-center rounded-2xl bg-brand-50 text-brand"><KeyRound className="h-6 w-6" aria-hidden /></span>
          <h1 className="mt-4 font-display text-2xl font-extrabold text-navy">Choose your own password</h1>
          <p className="mt-1 text-ink-muted">You signed in with a temporary password. Set a new one that only you know to continue.</p>
        </div>
        <Field label="New password" hint="At least 8 characters"><PasswordInput required minLength={8} autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} /></Field>
        <Field label="Type it again"><PasswordInput required autoComplete="new-password" value={pw2} onChange={(e) => setPw2(e.target.value)} /></Field>
        {error && <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm font-medium text-red-700">{error}</p>}
        <Button type="submit" size="lg" className="w-full" loading={busy}>Save password and continue</Button>
        <button type="button" onClick={() => signOut()} className="w-full text-sm font-semibold text-ink-muted hover:text-navy">Log out</button>
      </form>
    </div>
  )
}
