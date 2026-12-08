import type { ReactNode } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Clock, LogOut, XCircle } from 'lucide-react'
import { useAuth } from '@/hooks/useAuth'
import { TUTOR_STATUS, useMyTutorProfile } from '@/hooks/marketQueries'
import { Badge } from '@/components/ui/badge'
import { Card } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { ErrorState } from '@/components/States'
import { ApplicationForm } from './ApplicationForm'

/** Approved tutors get the dashboard; everyone else sees their application and its status. */
export function TutorGate({ children }: { children: ReactNode }) {
  const { roles, signOut } = useAuth()
  const navigate = useNavigate()
  const me = useMyTutorProfile()
  if (me.error) return <div className="p-6"><ErrorState error={me.error} onRetry={() => me.refetch()} /></div>
  if (me.isLoading) return <div className="mx-auto max-w-4xl p-6"><Skeleton className="h-96" /></div>
  const p = me.data?.profile
  if (p?.status === 'approved' && roles.includes('tutor')) return <>{children}</>

  const s = p ? TUTOR_STATUS[p.status] : null
  return (
    <div className="min-h-screen bg-surface">
      <header className="flex items-center gap-3 border-b border-line bg-white px-4 py-3 sm:px-6">
        <a href="/" className="flex items-center gap-2"><img src="/logo.png" alt="LifeChanger Tutors" className="h-10 w-auto" /></a>
        <span className="flex-1 font-display font-bold text-navy">Tutor application</span>
        {roles.includes('student') && <Link to="/student" className="text-sm font-semibold text-brand hover:underline">Student dashboard</Link>}
        <button type="button" onClick={async () => { await signOut(); navigate('/login') }} className="inline-flex items-center gap-1 text-sm font-semibold text-ink-muted hover:text-navy"><LogOut className="h-4 w-4" />Logout</button>
      </header>
      <main className="mx-auto max-w-4xl space-y-6 px-4 py-8 sm:px-6">
        {!p ? (
          <div>
            <h1 className="font-display text-3xl font-extrabold text-navy">Teach with LifeChanger Tutors</h1>
            <p className="mt-2 max-w-2xl text-ink-muted">Tell us about yourself and what you teach, and upload your CV. The academy checks every application and your documents before you appear to students. You set your own hourly rates and hours.</p>
          </div>
        ) : p.status === 'suspended' ? (
          <Card className="flex gap-4 border-red-200 bg-red-50 p-6"><XCircle className="h-6 w-6 shrink-0 text-red-700" /><div><h1 className="font-display text-xl font-bold text-red-800">Your tutor account is suspended</h1><p className="mt-1 text-red-800">{p.review_note || 'Contact the academy on 08061285313 for details.'}</p></div></Card>
        ) : (
          <Card className="flex flex-wrap items-start gap-4 p-6">
            {p.status === 'rejected' ? <XCircle className="h-6 w-6 shrink-0 text-red-600" /> : <Clock className="h-6 w-6 shrink-0 text-amber-600" />}
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2"><h1 className="font-display text-xl font-bold">Application status</h1>{s && <Badge tone={s.tone}>{s.label}</Badge>}</div>
              <p className="mt-1 text-ink-muted">{p.status === 'rejected'
                ? 'The academy asked for changes. Update your details below and save — your application goes back for review.'
                : p.status === 'approved' ? 'You’re approved! Open your tutor dashboard to set your availability.'
                : 'Thanks — the academy is reviewing your application. Make sure your CV, certificates and ID are uploaded below — you can update them while you wait. We’ll notify you when it’s approved.'}</p>
              {p.status === 'approved' && <button type="button" onClick={() => window.location.reload()} className="mt-3 rounded-xl bg-brand px-4 py-2 text-sm font-semibold text-white">Open my tutor dashboard</button>}
              {p.review_note && <p className="mt-3 rounded-xl bg-surface p-3 text-sm"><b>Note from the academy:</b> {p.review_note}</p>}
            </div>
          </Card>
        )}
        {p && p.status !== 'suspended' && <ApplicationForm submitLabel={p ? 'Save changes' : 'Submit application'} />}
      </main>
    </div>
  )
}
