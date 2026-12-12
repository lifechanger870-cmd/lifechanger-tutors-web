import { useState, type FormEvent } from 'react'
import { Link, useParams } from 'react-router-dom'
import { ArrowLeft, Award, ExternalLink, Plus } from 'lucide-react'
import { toast } from 'sonner'
import { useAdminCourses, useGrantAccess, useIsSuperAdmin, useIssueCertificate, useLookups, useRevokeCertificate, useSetRole, useStudentCertificates, useUpdateAccess, useUserDetail, type AdminCertificate } from '@/hooks/adminQueries'
import { useAuth } from '@/hooks/useAuth'
import { Card, CardBody, CardHeader } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Field, Input, Select } from '@/components/ui/input'
import { Dialog } from '@/components/ui/dialog'
import { Skeleton } from '@/components/ui/skeleton'
import { ErrorState } from '@/components/States'
import { daysLeft, errorMessage, formatDate, formatDateTime, naira } from '@/lib/utils'
import type { AppRole } from '@/lib/types'

type Ent = NonNullable<ReturnType<typeof useUserDetail>['data']>['entitlements'][number]

function entState(e: Ent) {
  if (e.status === 'revoked') return { label: 'Revoked', tone: 'red' as const }
  if (e.status === 'suspended') return { label: 'Suspended', tone: 'amber' as const }
  if (e.expires_at && new Date(e.expires_at) <= new Date()) return { label: 'Expired', tone: 'grey' as const }
  const d = daysLeft(e.expires_at)
  return { label: d === null ? 'Active · lifetime' : `Active · ${d} day${d === 1 ? '' : 's'} left`, tone: d !== null && d <= 7 ? 'amber' as const : 'green' as const }
}

function GrantDialog({ userId, open, onClose }: { userId: string; open: boolean; onClose: () => void }) {
  const lookups = useLookups()
  const courses = useAdminCourses()
  const grant = useGrantAccess()
  const [kind, setKind] = useState<'plan' | 'course'>('plan')
  const [plan, setPlan] = useState('')
  const [course, setCourse] = useState('')
  const [days, setDays] = useState('')
  const [lifetime, setLifetime] = useState(false)
  const [note, setNote] = useState('')
  const plans = lookups.data?.plans ?? []
  const chosenPlan = plans.find((p) => p.id === plan)
  const chosenCourse = (courses.data ?? []).find((c) => c.id === course)
  const defaultDays = kind === 'plan' ? chosenPlan?.duration_days : chosenCourse?.access_days ?? null

  const submit = (e: FormEvent) => {
    e.preventDefault()
    const d = lifetime ? null : Number(days || defaultDays || 0)
    if (!lifetime && (!d || d <= 0)) { toast.error('Enter how many days, or tick lifetime.'); return }
    grant.mutate({
      user: userId, scope: kind === 'plan' ? 'all_courses' : 'course', course: kind === 'course' ? course : null, plan: kind === 'plan' ? plan : null,
      days: d, label: kind === 'plan' ? `${chosenPlan?.name ?? 'Plan'} — ${lifetime ? 'lifetime' : `${d} days`}` : '', note,
    }, { onSuccess: () => { toast.success('Access granted'); onClose() }, onError: (err) => toast.error(errorMessage(err)) })
  }

  return (
    <Dialog open={open} onClose={onClose} title="Grant access">
      <form onSubmit={submit} className="space-y-4">
        <p className="text-sm text-ink-muted">For a payment made through a Paystack link, use <Link to="/admin/payments?record=1" className="font-semibold text-brand">Record a payment</Link> instead, so the money is logged too.</p>
        <div className="grid grid-cols-2 gap-2">
          {(['plan', 'course'] as const).map((k) => (
            <button key={k} type="button" aria-pressed={kind === k} onClick={() => setKind(k)}
              className={`rounded-xl border-2 px-3 py-2.5 text-left text-sm font-semibold ${kind === k ? 'border-brand bg-brand-50' : 'border-line'}`}>{k === 'plan' ? 'A plan (all courses)' : 'One course'}</button>
          ))}
        </div>
        {kind === 'plan' ? (
          <Field label="Plan"><Select required value={plan} onChange={(e) => setPlan(e.target.value)}><option value="">Choose a plan…</option>{plans.map((p) => <option key={p.id} value={p.id}>{p.name} · {naira(p.price_kobo)} · {p.duration_days} days</option>)}</Select></Field>
        ) : (
          <Field label="Course"><Select required value={course} onChange={(e) => setCourse(e.target.value)}><option value="">Choose a course…</option>{(courses.data ?? []).map((c) => <option key={c.id} value={c.id}>{c.title}{c.is_published ? '' : ' (draft)'}</option>)}</Select></Field>
        )}
        <div className="grid grid-cols-2 items-end gap-3">
          <Field label="Days of access" hint={defaultDays ? `Default ${defaultDays}` : undefined}><Input type="number" min={1} disabled={lifetime} value={days} placeholder={defaultDays ? String(defaultDays) : ''} onChange={(e) => setDays(e.target.value)} /></Field>
          <label className="flex h-11 items-center gap-2 text-sm font-medium"><input type="checkbox" checked={lifetime} onChange={(e) => setLifetime(e.target.checked)} className="h-4 w-4 accent-brand" />Lifetime</label>
        </div>
        <Field label="Note for the activity log (optional)"><Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Scholarship, paid in cash at the office" /></Field>
        <div className="flex justify-end gap-3"><Button type="button" variant="outline" onClick={onClose}>Cancel</Button><Button type="submit" loading={grant.isPending}>Grant access</Button></div>
      </form>
    </Dialog>
  )
}

export default function StudentDetail() {
  const { id } = useParams()
  const { user } = useAuth()
  const q = useUserDetail(id)
  const update = useUpdateAccess()
  const setRole = useSetRole()
  const isSuper = useIsSuperAdmin().data === true
  const [granting, setGranting] = useState(false)
  const [extend, setExtend] = useState<Ent | null>(null)
  const [extendDays, setExtendDays] = useState('30')
  const [confirm, setConfirm] = useState<{ ent: Ent; action: 'suspend' | 'revoke' } | null>(null)

  if (q.error) return <ErrorState error={q.error} onRetry={() => q.refetch()} />
  if (q.isLoading || !q.data) return <Skeleton className="h-96" />
  const { profile, roles, entitlements, payments, progress, attempts } = q.data
  if (!profile) return <ErrorState error={new Error('This account has no profile.')} />

  const act = (ent: Ent, action: 'extend' | 'suspend' | 'reactivate' | 'revoke', days?: number) =>
    update.mutate({ id: ent.id, action, days }, {
      onSuccess: () => { toast.success({ extend: 'Access extended', suspend: 'Access suspended', reactivate: 'Access restored', revoke: 'Access revoked' }[action]); setExtend(null); setConfirm(null) },
      onError: (e) => toast.error(errorMessage(e)),
    })
  const toggleRole = (r: AppRole, on: boolean) => setRole.mutate({ user: profile.id, role: r, on }, { onSuccess: () => toast.success(on ? `Made ${r}` : `Removed ${r} role`), onError: (e) => toast.error(errorMessage(e)) })

  return (
    <div className="space-y-6">
      <Link to="/admin/students" className="inline-flex items-center gap-2 text-sm font-semibold text-brand hover:underline"><ArrowLeft className="h-4 w-4" />All students</Link>
      <Card className="flex flex-wrap items-start justify-between gap-4 p-6">
        <div>
          <h1 className="font-display text-2xl font-extrabold">{profile.full_name || '(no name)'}</h1>
          <p className="text-ink-muted">{profile.username ? <>Username <b className="text-navy">{profile.username}</b></> : profile.email}{profile.phone ? ` · ${profile.phone}` : ''}</p>
          {profile.parent_email && (
            <p className="mt-1 text-sm text-ink-muted">Registered by {profile.parent_relationship ? profile.parent_relationship.toLowerCase() + ' ' : ''}<b className="text-navy">{profile.parent_name}</b> · {profile.parent_email}{profile.parent_phone ? ` · ${profile.parent_phone}` : ''}</p>
          )}
          <p className="mt-1 text-sm text-ink-muted">{[profile.class_name, profile.education_level, profile.school].filter(Boolean).join(' · ') || 'No class set'} · joined {formatDate(profile.created_at)}</p>
          <div className="mt-3 flex flex-wrap gap-1">{roles.map((r) => <Badge key={r} tone={r === 'admin' ? 'navy' : 'blue'}>{r}</Badge>)}</div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => setGranting(true)}><Plus className="h-4 w-4" />Grant access</Button>
          {isSuper && (roles.includes('admin')
            ? profile.id !== user?.id && <Button variant="outline" loading={setRole.isPending} onClick={() => toggleRole('admin', false)}>Remove admin</Button>
            : <Button variant="outline" loading={setRole.isPending} onClick={() => toggleRole('admin', true)}>Make admin</Button>)}
        </div>
      </Card>

      <Card>
        <CardHeader title="Access" />
        <CardBody>
          {entitlements.length === 0 ? <p className="text-sm text-ink-muted">No access yet. Record their payment or grant access.</p> : (
            <ul className="divide-y divide-line">
              {entitlements.map((e) => {
                const s = entState(e)
                return (
                  <li key={e.id} className="flex flex-wrap items-center gap-3 py-3">
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold">{e.label}</p>
                      <p className="text-sm text-ink-muted">{e.scope === 'all_courses' ? 'All courses' : e.course_title} · {formatDate(e.starts_at)} – {e.expires_at ? formatDate(e.expires_at) : 'lifetime'}{e.granted_by_admin ? ' · by admin' : ''}</p>
                    </div>
                    <Badge tone={s.tone}>{s.label}</Badge>
                    <div className="flex gap-2">
                      {e.expires_at && e.status !== 'revoked' && <Button size="sm" variant="outline" onClick={() => { setExtend(e); setExtendDays('30') }}>Extend</Button>}
                      {e.status === 'active' && <Button size="sm" variant="ghost" onClick={() => setConfirm({ ent: e, action: 'suspend' })}>Suspend</Button>}
                      {e.status === 'suspended' && <Button size="sm" variant="outline" onClick={() => act(e, 'reactivate')}>Restore</Button>}
                      {e.status !== 'revoked' && <Button size="sm" variant="ghost" className="text-red-700" onClick={() => setConfirm({ ent: e, action: 'revoke' })}>Revoke</Button>}
                    </div>
                  </li>
                )
              })}
            </ul>
          )}
        </CardBody>
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card><CardHeader title="Course progress" /><CardBody>
          {progress.length === 0 ? <p className="text-sm text-ink-muted">Hasn’t started a course yet.</p> : (
            <ul className="space-y-3">{progress.map((p) => (
              <li key={p.course_title}><div className="flex justify-between text-sm"><span className="font-medium">{p.course_title}</span><span className="text-ink-muted">{p.completed}/{p.total}</span></div>
                <div className="mt-1 h-2 overflow-hidden rounded-full bg-surface"><div className="h-full rounded-full bg-leaf" style={{ width: `${p.total ? (p.completed / p.total) * 100 : 0}%` }} /></div></li>))}</ul>
          )}
        </CardBody></Card>
        <Card><CardHeader title="CBT results" /><CardBody>
          {attempts.length === 0 ? <p className="text-sm text-ink-muted">No tests taken.</p> : (
            <ul className="divide-y divide-line text-sm">{attempts.map((a) => (
              <li key={a.id} className="flex justify-between gap-3 py-2"><span>{a.title}<span className="block text-xs text-ink-muted">{a.submitted_at ? formatDateTime(a.submitted_at) : 'In progress'}</span></span>
                {a.score_percent !== null && <Badge tone={Number(a.score_percent) >= 50 ? 'green' : 'amber'}>{Math.round(Number(a.score_percent))}%</Badge>}</li>))}</ul>
          )}
        </CardBody></Card>
      </div>

      <CertificatesCard userId={profile.id} />

      <Card><CardHeader title="Payments" /><CardBody>
        {payments.length === 0 ? <p className="text-sm text-ink-muted">No payments recorded.</p> : (
          <ul className="divide-y divide-line text-sm">{payments.map((p) => (
            <li key={p.id} className="flex flex-wrap justify-between gap-3 py-2"><span><b>{naira(p.amount_kobo)}</b> · {p.purpose} · <span className="font-mono text-xs">{p.reference}</span></span><span className="text-ink-muted">{formatDateTime(p.paid_at ?? p.created_at)}</span></li>))}</ul>
        )}
      </CardBody></Card>

      <GrantDialog userId={profile.id} open={granting} onClose={() => setGranting(false)} />
      <Dialog open={!!extend} onClose={() => setExtend(null)} title="Extend access">
        <form onSubmit={(e) => { e.preventDefault(); if (extend) act(extend, 'extend', Number(extendDays)) }} className="space-y-4">
          <p className="text-sm text-ink-muted">{extend?.label}. Days are added to the current end date, or to today if it has already ended.</p>
          <Field label="Days to add"><Input type="number" min={1} required value={extendDays} onChange={(e) => setExtendDays(e.target.value)} /></Field>
          <div className="flex justify-end gap-3"><Button type="button" variant="outline" onClick={() => setExtend(null)}>Cancel</Button><Button type="submit" loading={update.isPending}>Extend</Button></div>
        </form>
      </Dialog>
      <Dialog open={!!confirm} onClose={() => setConfirm(null)} title={confirm?.action === 'revoke' ? 'Revoke access?' : 'Suspend access?'}>
        <p className="text-ink-muted">{confirm?.ent.label} — {confirm?.action === 'revoke' ? 'the student loses this access permanently. You can grant new access later.' : 'the student can’t open these lessons until you restore it.'}</p>
        <div className="mt-6 flex justify-end gap-3"><Button variant="outline" onClick={() => setConfirm(null)}>Cancel</Button>
          <Button variant={confirm?.action === 'revoke' ? 'danger' : 'navy'} loading={update.isPending} onClick={() => confirm && act(confirm.ent, confirm.action)}>{confirm?.action === 'revoke' ? 'Revoke' : 'Suspend'}</Button></div>
      </Dialog>
    </div>
  )
}

function CertificatesCard({ userId }: { userId: string }) {
  const certs = useStudentCertificates(userId)
  const courses = useAdminCourses()
  const issue = useIssueCertificate()
  const revoke = useRevokeCertificate()
  const [issuing, setIssuing] = useState(false)
  const [course, setCourse] = useState('')
  const [revoking, setRevoking] = useState<AdminCertificate | null>(null)
  const [reason, setReason] = useState('')
  const list = certs.data ?? []
  const have = new Set(list.filter((c) => !c.revoked_at).map((c) => c.course_id))
  const choices = (courses.data ?? []).filter((c) => !have.has(c.id))
  return (
    <Card>
      <CardHeader title="Certificates" action={<Button size="sm" variant="outline" onClick={() => { setCourse(''); setIssuing(true) }}><Award className="h-4 w-4" />Issue certificate</Button>} />
      <CardBody>
        {certs.isLoading ? <Skeleton className="h-12" /> : list.length === 0 ? (
          <p className="text-sm text-ink-muted">No certificates yet. They are issued automatically when the student completes every lesson of a course and passes its tests.</p>
        ) : (
          <ul className="divide-y divide-line text-sm">{list.map((c) => (
            <li key={c.id} className="flex flex-wrap items-center justify-between gap-3 py-2.5">
              <span><b>{c.course_title}</b><span className="block text-xs text-ink-muted">ID <span className="font-mono">{c.certificate_code}</span> · {formatDate(c.issued_at)}{c.issued_by ? ' · issued by an admin' : ' · earned'}{c.revoked_at && c.revoke_reason ? ` · ${c.revoke_reason}` : ''}</span></span>
              <span className="flex flex-wrap items-center gap-2">
                {c.revoked_at ? <Badge tone="red">Revoked</Badge> : <Badge tone="green">Valid</Badge>}
                <a href={`/certificate/${c.certificate_code}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-semibold text-brand hover:underline">View <ExternalLink className="h-3.5 w-3.5" /></a>
                {c.revoked_at
                  ? <Button size="sm" variant="ghost" loading={revoke.isPending} onClick={() => revoke.mutate({ code: c.certificate_code, revoke: false }, { onSuccess: () => toast.success('Certificate restored'), onError: (e) => toast.error(errorMessage(e)) })}>Restore</Button>
                  : <Button size="sm" variant="ghost" className="text-red-600" onClick={() => { setReason(''); setRevoking(c) }}>Revoke</Button>}
              </span>
            </li>))}</ul>
        )}
      </CardBody>
      <Dialog open={issuing} onClose={() => setIssuing(false)} title="Issue a certificate">
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (!course) return
          issue.mutate({ user: userId, course }, { onSuccess: (code) => { toast.success(`Certificate ${code} issued. The student has been emailed.`); setIssuing(false) }, onError: (err) => toast.error(errorMessage(err)) }) }}>
          <p className="text-sm text-ink-muted">Use this when a student finished a course in another way (for example in class). Certificates for courses completed online are issued automatically.</p>
          <Field label="Course"><Select required value={course} onChange={(e) => setCourse(e.target.value)}>
            <option value="">Choose a course…</option>{choices.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}</Select></Field>
          <div className="flex justify-end gap-3"><Button type="button" variant="outline" onClick={() => setIssuing(false)}>Cancel</Button><Button type="submit" loading={issue.isPending}>Issue certificate</Button></div>
        </form>
      </Dialog>
      <Dialog open={!!revoking} onClose={() => setRevoking(null)} title="Revoke this certificate?">
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (!revoking) return
          revoke.mutate({ code: revoking.certificate_code, revoke: true, reason }, { onSuccess: () => { toast.success('Certificate revoked'); setRevoking(null) }, onError: (err) => toast.error(errorMessage(err)) }) }}>
          <p className="text-sm text-ink-muted">{revoking?.course_title}: anyone who checks ID <b className="font-mono">{revoking?.certificate_code}</b> will see it is no longer valid. You can restore it later.</p>
          <Field label="Reason (optional, for your records)"><Input value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
          <div className="flex justify-end gap-3"><Button type="button" variant="outline" onClick={() => setRevoking(null)}>Cancel</Button><Button type="submit" variant="danger" loading={revoke.isPending}>Revoke</Button></div>
        </form>
      </Dialog>
    </Card>
  )
}
