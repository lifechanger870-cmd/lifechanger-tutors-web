import { useEffect, useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft, FileText, Search, UserCheck } from 'lucide-react'
import { toast } from 'sonner'
import { DOC_KINDS, TUTOR_STATUS, WEEKDAYS, clock, documentUrl, useAdminTutor, useAdminTutors, useHideReview, useRemovalCheck, useRemoveTutor, useSetTutorStatus, useVerifyBank, type TutorStatus } from '@/hooks/marketQueries'
import { Card, CardBody, CardHeader } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Field, Input, Select } from '@/components/ui/input'
import { Dialog, Textarea } from '@/components/ui/dialog'
import { Skeleton } from '@/components/ui/skeleton'
import { EmptyState, ErrorState, PageHeader } from '@/components/States'
import { errorMessage, formatDate, initials, naira } from '@/lib/utils'
import { TutorTabs } from './Applications'

export function TutorsList() {
  const [status, setStatus] = useState<TutorStatus | ''>('')
  const [text, setText] = useState('')
  const [search, setSearch] = useState('')
  useEffect(() => { const t = setTimeout(() => setSearch(text.trim()), 300); return () => clearTimeout(t) }, [text])
  const q = useAdminTutors(status, search)
  const rows = q.data ?? []
  return (
    <div>
      <PageHeader title="Tutors" subtitle="Approved tutors and anyone who applied with an account. Suspend a tutor to hide them from students." />
      <TutorTabs active="tutors" />
      <Card className="mb-5 flex flex-wrap gap-3 p-4">
        <label className="relative min-w-[240px] flex-1">
          <span className="sr-only">Search tutors</span>
          <Search className="pointer-events-none absolute left-3 top-3.5 h-4 w-4 text-ink-muted" aria-hidden />
          <Input className="pl-9" placeholder="Search by name, email or phone" value={text} onChange={(e) => setText(e.target.value)} />
        </label>
        <Select aria-label="Status" className="w-48" value={status} onChange={(e) => setStatus(e.target.value as TutorStatus | '')}>
          <option value="">All statuses</option>{(Object.keys(TUTOR_STATUS) as TutorStatus[]).map((s) => <option key={s} value={s}>{TUTOR_STATUS[s].label}</option>)}
        </Select>
      </Card>
      {q.error ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : q.isLoading ? <Skeleton className="h-80" /> : rows.length === 0 ? (
        <EmptyState icon={UserCheck} title="No tutors here" body="Approved applications appear here. New applications are under the Applications tab." />
      ) : (
        <Card className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-left text-sm">
            <thead className="bg-surface text-xs uppercase tracking-wide text-ink-muted"><tr><th className="px-5 py-3">Tutor</th><th className="px-3">Subjects</th><th className="px-3">Teaches</th><th className="px-3">CV</th><th className="px-3">Documents</th><th className="px-3">Status</th><th className="px-5">Applied</th></tr></thead>
            <tbody className="divide-y divide-line">
              {rows.map((t) => (
                <tr key={t.user_id} className="hover:bg-surface/60">
                  <td className="px-5 py-3"><Link to={`/admin/tutors/${t.user_id}`} className="font-semibold text-navy hover:text-brand">{t.full_name}</Link><div className="text-xs text-ink-muted">{t.email} · {t.city}</div></td>
                  <td className="max-w-[220px] truncate px-3">{t.subjects.join(', ')}</td>
                  <td className="px-3 capitalize">{t.teaching_method === 'both' ? 'Online & physical' : t.teaching_method}</td>
                  <td className="px-3">{t.has_cv ? <Badge tone="green">Uploaded</Badge> : <Badge tone="amber">Missing</Badge>}</td>
                  <td className="px-3">{t.documents ? `${t.documents} file${t.documents > 1 ? 's' : ''}` : <span className="text-amber-700">None</span>}</td>
                  <td className="px-3"><Badge tone={TUTOR_STATUS[t.status].tone}>{TUTOR_STATUS[t.status].label}</Badge></td>
                  <td className="whitespace-nowrap px-5 text-ink-muted">{formatDate(t.created_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
    </div>
  )
}

const ACTIONS: { status: TutorStatus; label: string; variant: 'primary' | 'outline' | 'danger' | 'navy'; needsNote?: boolean; help: string }[] = [
  { status: 'approved', label: 'Approve', variant: 'primary', help: 'They appear in Find a Tutor and get the tutor dashboard.' },
  { status: 'under_review', label: 'Mark under review', variant: 'outline', help: 'Lets them know you’re checking their documents.' },
  { status: 'rejected', label: 'Ask for changes', variant: 'outline', needsNote: true, help: 'They can update the application and resubmit. Say what needs fixing.' },
  { status: 'suspended', label: 'Suspend', variant: 'danger', needsNote: true, help: 'Hidden from students and locked out of the tutor dashboard. Existing bookings stay — cancel them in Bookings if needed.' },
]

export function TutorDetail() {
  const { id } = useParams()
  const q = useAdminTutor(id)
  const setStatus = useSetTutorStatus()
  const verify = useVerifyBank()
  const hide = useHideReview()
  const [action, setAction] = useState<(typeof ACTIONS)[number] | null>(null)
  const [note, setNote] = useState('')
  const navigate = useNavigate()
  const remove = useRemoveTutor()
  const [removing, setRemoving] = useState(false)
  const [reason, setReason] = useState('')
  const [settled, setSettled] = useState(false)
  const check = useRemovalCheck(id, removing)
  if (q.error) return <ErrorState error={q.error} onRetry={() => q.refetch()} />
  if (q.isLoading || !q.data) return <Skeleton className="h-96" />
  const { profile: p, bank, docs, availability, reviews } = q.data
  const s = TUTOR_STATUS[p.status]

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!action) return
    setStatus.mutate({ id: p.user_id, status: action.status, note }, { onSuccess: () => { toast.success(`Tutor ${s.label === action.label ? 'updated' : 'status changed'}`); setAction(null); setNote('') }, onError: (err) => toast.error(errorMessage(err)) })
  }

  return (
    <div className="space-y-6">
      <Link to="/admin/tutors" className="inline-flex items-center gap-2 text-sm font-semibold text-brand hover:underline"><ArrowLeft className="h-4 w-4" />All tutors</Link>
      <Card className="flex flex-wrap items-start gap-5 p-6">
        {p.photo_url ? <img src={p.photo_url} alt="" className="h-20 w-20 rounded-full object-cover" /> : <span className="grid h-20 w-20 place-items-center rounded-full bg-brand text-xl font-bold text-white">{initials(p.full_name)}</span>}
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-2"><h1 className="font-display text-2xl font-extrabold">{p.full_name}</h1><Badge tone={s.tone}>{s.label}</Badge></div>
          <p className="text-ink-muted">{p.phone} · {[p.area, p.city, p.state].filter(Boolean).join(', ')}</p>
          <p className="text-sm">{p.qualification}, {p.institution} · {p.experience_years} years’ experience</p>
          {(p.missed_requests ?? 0) > 0 && <p className="text-sm font-semibold text-amber-700">{p.missed_requests} missed lesson request{p.missed_requests === 1 ? '' : 's'} (not accepted in time)</p>}
          {p.review_note && <p className="rounded-xl bg-surface p-2 text-sm"><b>Last note to tutor:</b> {p.review_note}</p>}
        </div>
        <div className="flex flex-wrap gap-2">
          {ACTIONS.filter((a) => a.status !== p.status).map((a) => <Button key={a.status} variant={a.variant} onClick={() => { setAction(a); setNote('') }}>{a.label}</Button>)}
          <Button variant="ghost" className="text-red-700" onClick={() => { setRemoving(true); setReason(''); setSettled(false) }}>Remove tutor</Button>
        </div>
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card><CardHeader title="Teaching" /><CardBody className="space-y-3 text-sm">
          <p><b>Subjects:</b> {p.subjects.join(', ')}</p>
          <p><b>Levels:</b> {p.levels.join(', ')}</p>
          <p><b>Method:</b> {p.teaching_method === 'both' ? 'Online and physical' : p.teaching_method}</p>
          <p><b>Rates:</b> {[p.rate_online_kobo && `Online ${naira(p.rate_online_kobo)}/hr`, p.rate_physical_kobo && `Physical ${naira(p.rate_physical_kobo)}/hr`].filter(Boolean).join(' · ')}</p>
          <p><b>Prefers:</b> {[p.working_days, p.working_hours].filter(Boolean).join(', ') || '—'}</p>
          {p.bio && <p className="whitespace-pre-line text-ink-muted">{p.bio}</p>}
        </CardBody></Card>
        <Card><CardHeader title="CV and documents" /><CardBody>
          {!docs.some((d) => d.kind === 'cv') && docs.length > 0 && <p className="mb-2 text-sm text-amber-700">No CV uploaded yet.</p>}
          {docs.length === 0 ? <p className="text-sm text-amber-700">No CV or documents uploaded yet. Ask the tutor to upload their CV, certificates and ID before approving.</p> : (
            <ul className="divide-y divide-line">{docs.map((d) => (
              <li key={d.id} className="flex items-center gap-3 py-2 text-sm"><FileText className="h-4 w-4 text-brand" aria-hidden />
                <button type="button" className="flex-1 text-left font-medium hover:text-brand" onClick={async () => { try { window.open(await documentUrl(d.storage_path), '_blank', 'noopener') } catch (err) { toast.error(errorMessage(err)) } }}>{d.title}</button>
                <Badge tone={d.kind === 'cv' ? 'blue' : 'grey'}>{DOC_KINDS[d.kind]}</Badge>
                <span className="text-xs text-ink-muted">{formatDate(d.created_at)}</span></li>))}</ul>
          )}
        </CardBody></Card>
        <Card><CardHeader title="Bank account" /><CardBody className="text-sm">
          {!bank ? <p className="text-ink-muted">Not provided yet.</p> : (
            <div className="flex flex-wrap items-center gap-3">
              <div className="flex-1"><p><b>{bank.account_name}</b></p><p className="text-ink-muted">{bank.bank_name} · {bank.account_number}</p></div>
              <Badge tone={bank.verified ? 'green' : 'amber'}>{bank.verified ? 'Verified' : 'Not verified'}</Badge>
              <Button size="sm" variant="outline" loading={verify.isPending} onClick={() => verify.mutate({ id: p.user_id, verified: !bank.verified }, { onSuccess: () => toast.success(bank.verified ? 'Marked unverified' : 'Bank account verified'), onError: (e) => toast.error(errorMessage(e)) })}>{bank.verified ? 'Unverify' : 'Mark verified'}</Button>
            </div>
          )}
        </CardBody></Card>
        <Card><CardHeader title="Weekly availability" /><CardBody className="text-sm">
          {availability.length === 0 ? <p className="text-ink-muted">Not set yet.</p> : <ul className="space-y-1">{availability.map((a, i) => <li key={i}><b>{WEEKDAYS[a.weekday]}</b> {clock(a.start_time)} – {clock(a.end_time)} <span className="text-ink-muted">({a.mode})</span></li>)}</ul>}
        </CardBody></Card>
      </div>

      <Card><CardHeader title={`Reviews (${reviews.length})`} /><CardBody>
        {reviews.length === 0 ? <p className="text-sm text-ink-muted">No reviews yet.</p> : (
          <ul className="divide-y divide-line">{reviews.map((r) => (
            <li key={r.id} className="flex flex-wrap items-start gap-3 py-3">
              <div className="flex-1"><p className="text-amber-500">{'★'.repeat(r.rating)}<span className="text-line">{'★'.repeat(5 - r.rating)}</span>{r.is_hidden && <Badge tone="grey" className="ml-2">Hidden</Badge>}</p>{r.comment && <p className="text-sm">{r.comment}</p>}<p className="text-xs text-ink-muted">{formatDate(r.created_at)}</p></div>
              <Button size="sm" variant="ghost" onClick={() => hide.mutate({ id: r.id, hidden: !r.is_hidden }, { onSuccess: () => toast.success(r.is_hidden ? 'Review shown' : 'Review hidden'), onError: (e) => toast.error(errorMessage(e)) })}>{r.is_hidden ? 'Show' : 'Hide'}</Button>
            </li>))}</ul>
        )}
      </CardBody></Card>

      <Dialog open={!!action} onClose={() => setAction(null)} title={`${action?.label ?? ''}: ${p.full_name}`}>
        <form onSubmit={submit} className="space-y-4">
          <p className="text-ink-muted">{action?.help}</p>
          <Field label={action?.needsNote ? 'Message to the tutor' : 'Message to the tutor (optional)'}><Textarea required={action?.needsNote} rows={3} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
          <div className="flex justify-end gap-3"><Button type="button" variant="outline" onClick={() => setAction(null)}>Cancel</Button><Button type="submit" variant={action?.variant ?? 'primary'} loading={setStatus.isPending}>{action?.label}</Button></div>
        </form>
      </Dialog>

      <Dialog open={removing} onClose={() => setRemoving(false)} title={`Remove ${p.full_name}?`}>
        {check.isLoading || !check.data ? <Skeleton className="h-32" /> : (() => {
          const c = check.data
          const blocked = c.upcoming_lessons > 0 || c.open_payouts > 0
          return (
            <form onSubmit={(e) => {
              e.preventDefault()
              remove.mutate({ id: p.user_id, reason, settled }, {
                onSuccess: () => { toast.success(`${p.full_name} has been removed`); setRemoving(false); navigate('/admin/tutors', { replace: true }) },
                onError: (err) => toast.error(errorMessage(err)),
              })
            }} className="space-y-4">
              <p className="text-ink-muted">They disappear from Find a Tutor and can no longer open the tutor dashboard. Their profile, hours, documents and bank details are deleted. Lessons, payments, payouts and reviews stay in your records. This can’t be undone — they would need to apply again.</p>
              {c.upcoming_lessons > 0 && <p className="rounded-xl bg-red-50 p-3 text-sm text-red-800"><b>{c.upcoming_lessons} paid lesson{c.upcoming_lessons > 1 ? 's' : ''} still to teach.</b> Cancel or complete {c.upcoming_lessons > 1 ? 'them' : 'it'} in <Link to="/admin/bookings" className="font-semibold underline">Tutor Bookings</Link> first.</p>}
              {c.open_payouts > 0 && <p className="rounded-xl bg-red-50 p-3 text-sm text-red-800"><b>A payout request is being processed.</b> Mark it paid or decline it in <Link to="/admin/payouts" className="font-semibold underline">Tutor Payouts</Link> first.</p>}
              {c.unpaid_requests > 0 && <p className="text-sm text-ink-muted">{c.unpaid_requests} unpaid booking request{c.unpaid_requests > 1 ? 's' : ''} will be cancelled.</p>}
              {!blocked && c.available_kobo > 0 && (
                <label className="flex items-start gap-3 rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
                  <input type="checkbox" checked={settled} onChange={(e) => setSettled(e.target.checked)} className="mt-0.5 h-5 w-5 accent-brand" />
                  <span>They still have <b>{naira(c.available_kobo)}</b> of earnings not paid out. I’ve settled this with them (or will), and want to remove them anyway.</span>
                </label>
              )}
              {!blocked && <Field label="Reason (kept in the activity log)"><Textarea required rows={2} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. No longer teaching with us" /></Field>}
              <div className="flex justify-end gap-3"><Button type="button" variant="outline" onClick={() => setRemoving(false)}>{blocked ? 'Close' : 'Cancel'}</Button>
                {!blocked && <Button type="submit" variant="danger" loading={remove.isPending} disabled={c.available_kobo > 0 && !settled}>Remove tutor</Button>}</div>
            </form>
          )
        })()}
      </Dialog>
    </div>
  )
}
