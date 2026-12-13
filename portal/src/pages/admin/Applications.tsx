import { useEffect, useState, type FormEvent } from 'react'
import { Link, useParams } from 'react-router-dom'
import { ArrowLeft, CheckCircle2, FileText, Inbox, Mail } from 'lucide-react'
import { toast } from 'sonner'
import { APPLICATION_STATUS, DOC_KINDS, documentUrl, sendApplicationReceived, useApplication, useApplicationStatus, useApplications, useDecideApplication, type DecisionResult, type TutorApplication } from '@/hooks/marketQueries'
import { Card, CardBody, CardHeader } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Field, Select } from '@/components/ui/input'
import { Dialog, Textarea } from '@/components/ui/dialog'
import { Skeleton } from '@/components/ui/skeleton'
import { EmptyState, ErrorState, PageHeader } from '@/components/States'
import { errorMessage, formatDate, formatDateTime, initials, naira } from '@/lib/utils'

export function TutorTabs({ active }: { active: 'applications' | 'tutors' }) {
  const pending = useApplications('pending').data?.length ?? 0
  const cls = (on: boolean) => `h-10 rounded-full border px-4 text-sm font-semibold ${on ? 'border-navy bg-navy text-white' : 'border-line bg-white hover:border-navy'}`
  return (
    <div className="mb-5 flex flex-wrap gap-2">
      <Link to="/admin/tutors/applications" className={`${cls(active === 'applications')} inline-flex items-center gap-2`}>Applications{pending > 0 && <span className="rounded-full bg-leaf px-2 text-xs text-white">{pending} new</span>}</Link>
      <Link to="/admin/tutors" className={`${cls(active === 'tutors')} inline-flex items-center`}>Approved tutors</Link>
    </div>
  )
}

async function openFile(path: string) {
  try { window.open(await documentUrl(path), '_blank', 'noopener') } catch (err) { toast.error(errorMessage(err)) }
}

export function ApplicationsList() {
  const [status, setStatus] = useState<TutorApplication['status'] | ''>('')
  const q = useApplications(status)
  const rows = q.data ?? []
  return (
    <div>
      <PageHeader title="Tutors" subtitle="Applications come from the website’s “Apply to teach” form — no account needed. Approving one creates the tutor’s login and emails it to them." />
      <TutorTabs active="applications" />
      <Card className="mb-5 flex flex-wrap items-center gap-3 p-4">
        <Select aria-label="Status" className="w-52" value={status} onChange={(e) => setStatus(e.target.value as TutorApplication['status'] | '')}>
          <option value="">All applications</option>{(Object.keys(APPLICATION_STATUS) as TutorApplication['status'][]).map((s) => <option key={s} value={s}>{APPLICATION_STATUS[s].label}</option>)}
        </Select>
        <span className="text-sm text-ink-muted">Share this link for people to apply: <b>{window.location.origin}/apply-tutor</b></span>
      </Card>
      {q.error ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : q.isLoading ? <Skeleton className="h-80" /> : rows.length === 0 ? (
        <EmptyState icon={Inbox} title="No applications" body="When someone applies from the website, their application appears here and you’ll get a notification." />
      ) : (
        <Card className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-left text-sm">
            <thead className="bg-surface text-xs uppercase tracking-wide text-ink-muted"><tr><th className="px-5 py-3">Applicant</th><th className="px-3">Subjects</th><th className="px-3">Teaches</th><th className="px-3">Documents</th><th className="px-3">Status</th><th className="px-5">Applied</th></tr></thead>
            <tbody className="divide-y divide-line">
              {rows.map((a) => (
                <tr key={a.id} className="hover:bg-surface/60">
                  <td className="px-5 py-3"><Link to={`/admin/tutors/applications/${a.id}`} className="font-semibold text-navy hover:text-brand">{a.full_name}</Link><div className="text-xs text-ink-muted">{a.email} · {a.city}</div></td>
                  <td className="max-w-[220px] truncate px-3">{a.subjects.join(', ')}</td>
                  <td className="px-3">{a.teaching_method === 'both' ? 'Online & physical' : a.teaching_method === 'online' ? 'Online' : 'Physical'}</td>
                  <td className="px-3">CV{a.documents.length ? ` + ${a.documents.length}` : ''}</td>
                  <td className="px-3"><Badge tone={APPLICATION_STATUS[a.status].tone}>{APPLICATION_STATUS[a.status].label}</Badge></td>
                  <td className="whitespace-nowrap px-5 text-ink-muted">{formatDate(a.created_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
    </div>
  )
}

export function ApplicationDetail() {
  const { id } = useParams()
  const q = useApplication(id)
  const setStatus = useApplicationStatus()
  const decide = useDecideApplication()
  const [action, setAction] = useState<'approve' | 'reject' | null>(null)
  const [note, setNote] = useState('')
  const [result, setResult] = useState<DecisionResult | null>(null)
  const [photo, setPhoto] = useState<string | null>(null)
  const [resending, setResending] = useState(false)
  const a = q.data
  useEffect(() => { if (a?.photo_path) documentUrl(a.photo_path).then(setPhoto).catch(() => setPhoto(null)) }, [a?.photo_path])

  if (q.error) return <ErrorState error={q.error} onRetry={() => q.refetch()} />
  if (q.isLoading || !a) return <Skeleton className="h-96" />
  const s = APPLICATION_STATUS[a.status]
  const open = a.status === 'pending' || a.status === 'under_review'

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!action) return
    decide.mutate({ id: a.id, decision: action, note }, {
      onSuccess: (r) => {
        setAction(null); setNote('')
        if (r.emailed) toast.success(action === 'approve' ? 'Approved — login details emailed to the tutor' : 'Application declined — the applicant has been emailed')
        else setResult(r)
      },
      onError: (err) => toast.error(errorMessage(err)),
    })
  }

  return (
    <div className="space-y-6">
      <Link to="/admin/tutors/applications" className="inline-flex items-center gap-2 text-sm font-semibold text-brand hover:underline"><ArrowLeft className="h-4 w-4" />All applications</Link>
      <Card className="flex flex-wrap items-start gap-5 p-6">
        {photo ? <img src={photo} alt="" className="h-20 w-20 rounded-full object-cover" /> : <span className="grid h-20 w-20 place-items-center rounded-full bg-brand text-xl font-bold text-white">{initials(a.full_name)}</span>}
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-2"><h1 className="font-display text-2xl font-extrabold">{a.full_name}</h1><Badge tone={s.tone}>{s.label}</Badge></div>
          <p className="text-ink-muted"><a href={`mailto:${a.email}`} className="hover:text-brand">{a.email}</a> · <a href={`tel:${a.phone}`} className="hover:text-brand">{a.phone}</a> · {[a.area, a.city, a.state].filter(Boolean).join(', ')}</p>
          <p className="text-sm">{a.qualification}, {a.institution} · {a.experience_years} years’ experience</p>
          <p className="text-xs text-ink-muted">Applied {formatDateTime(a.created_at)}{a.received_email_at ? ' · confirmation emailed' : ' · confirmation email not sent'}{a.reviewed_at ? ` · decided ${formatDateTime(a.reviewed_at)}` : ''}
            {!a.received_email_at && (
              <button type="button" disabled={resending} className="ml-2 font-semibold text-brand hover:underline disabled:opacity-50" onClick={async () => {
                setResending(true)
                try { const r = await sendApplicationReceived(a.id); toast.success(r.skipped ? 'Already sent' : 'Confirmation email sent'); q.refetch() }
                catch (err) { toast.error(`Email not sent: ${errorMessage(err)}`) } finally { setResending(false) }
              }}>{resending ? 'Sending…' : 'Send it now'}</button>
            )}
          </p>
          {a.admin_note && <p className="rounded-xl bg-surface p-2 text-sm"><b>Note:</b> {a.admin_note}</p>}
        </div>
        {open ? (
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => { setAction('approve'); setNote('') }}>Approve</Button>
            {a.status === 'pending' && <Button variant="outline" loading={setStatus.isPending} onClick={() => setStatus.mutate({ id: a.id, status: 'under_review' }, { onSuccess: () => toast.success('Marked under review'), onError: (e) => toast.error(errorMessage(e)) })}>Mark under review</Button>}
            <Button variant="ghost" className="text-red-700" onClick={() => { setAction('reject'); setNote('') }}>Decline</Button>
          </div>
        ) : a.status === 'approved' && a.user_id ? <Link to={`/admin/tutors/${a.user_id}`} className="rounded-xl border border-line px-4 py-2 text-sm font-semibold hover:bg-surface">Open tutor profile</Link> : null}
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card><CardHeader title="CV and documents" /><CardBody>
          <ul className="divide-y divide-line">
            <li className="flex items-center gap-3 py-2 text-sm"><FileText className="h-4 w-4 text-brand" aria-hidden /><button type="button" className="flex-1 text-left font-semibold hover:text-brand" onClick={() => openFile(a.cv_path)}>CV</button><Badge tone="blue">CV</Badge></li>
            {a.documents.map((d) => (
              <li key={d.path} className="flex items-center gap-3 py-2 text-sm"><FileText className="h-4 w-4 text-brand" aria-hidden /><button type="button" className="flex-1 text-left font-medium hover:text-brand" onClick={() => openFile(d.path)}>{d.title}</button><Badge tone="grey">{DOC_KINDS[d.kind] ?? 'Other'}</Badge></li>
            ))}
          </ul>
        </CardBody></Card>
        <Card><CardHeader title="Teaching" /><CardBody className="space-y-2 text-sm">
          <p><b>Subjects:</b> {a.subjects.join(', ')}</p>
          <p><b>Levels:</b> {a.levels.join(', ')}</p>
          <p><b>Method:</b> {a.teaching_method === 'both' ? 'Online and physical' : a.teaching_method}</p>
          <p><b>Rates:</b> {[a.rate_online_kobo && `Online ${naira(a.rate_online_kobo)}/hr`, a.rate_physical_kobo && `Physical ${naira(a.rate_physical_kobo)}/hr`].filter(Boolean).join(' · ')}</p>
          <p><b>Prefers:</b> {[a.working_days, a.working_hours].filter(Boolean).join(', ') || '—'}</p>
          <p><b>Bank:</b> {a.account_number ? `${a.account_name ?? ''} · ${a.bank_name ?? ''} · ${a.account_number}` : 'Not given'}</p>
        </CardBody></Card>
      </div>
      {a.bio && <Card><CardHeader title="About them" /><CardBody><p className="whitespace-pre-line text-ink-muted">{a.bio}</p></CardBody></Card>}

      <Dialog open={!!action} onClose={() => setAction(null)} title={action === 'approve' ? `Approve ${a.full_name}?` : `Decline ${a.full_name}?`}>
        <form onSubmit={submit} className="space-y-4">
          {action === 'approve' ? (
            <p className="text-ink-muted">This creates their tutor login with <b>{a.email}</b> and a temporary password (they appear in Find a Tutor once you switch on “Show on website” on their tutor page), and emails them “Congratulations” with the login details. They’ll choose their own password the first time they log in.</p>
          ) : (
            <p className="text-ink-muted">They’ll get an email saying the application wasn’t accepted, with your note. They can apply again later.</p>
          )}
          <Field label={action === 'approve' ? 'Note for your records (optional)' : 'Reason — included in the email'}><Textarea required={action === 'reject'} rows={3} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
          <div className="flex justify-end gap-3"><Button type="button" variant="outline" onClick={() => setAction(null)}>Cancel</Button>
            <Button type="submit" variant={action === 'approve' ? 'primary' : 'danger'} loading={decide.isPending}>{action === 'approve' ? 'Approve and send login' : 'Decline and email'}</Button></div>
        </form>
      </Dialog>

      <Dialog open={!!result} onClose={() => setResult(null)} title="Done — but the email didn’t send">
        <div className="space-y-4">
          <p className="flex gap-2 text-ink-muted"><CheckCircle2 className="h-5 w-5 shrink-0 text-leaf-700" aria-hidden />The decision is saved.</p>
          <p className="flex gap-2 rounded-xl bg-amber-50 p-3 text-sm text-amber-900"><Mail className="h-5 w-5 shrink-0" aria-hidden />{result?.emailError ?? 'The email service didn’t respond.'}</p>
          {result?.temporary_password && (
            <div className="rounded-xl border border-line p-4 text-sm">
              <p className="mb-2 font-semibold">Send these login details to the tutor yourself (phone call or SMS):</p>
              <p>Email: <b>{result.login_email}</b></p>
              <p>Temporary password: <b className="font-mono text-base">{result.temporary_password}</b></p>
              <p className="mt-2 text-xs text-ink-muted">This password is shown only once. They’ll be asked to change it when they log in.</p>
            </div>
          )}
          <div className="flex justify-end"><Button onClick={() => setResult(null)}>Close</Button></div>
        </div>
      </Dialog>
    </div>
  )
}
