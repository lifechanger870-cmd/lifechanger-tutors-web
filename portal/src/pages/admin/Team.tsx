import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { Crown, ShieldCheck, UserPlus } from 'lucide-react'
import { toast } from 'sonner'
import { useAddAdmin, useAdminTeam, useIsSuperAdmin, useSetRole } from '@/hooks/adminQueries'
import { Card, CardBody, CardHeader } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Field, Input } from '@/components/ui/input'
import { Dialog } from '@/components/ui/dialog'
import { Skeleton } from '@/components/ui/skeleton'
import { ErrorState, PageHeader } from '@/components/States'
import { errorMessage, formatDate } from '@/lib/utils'

export default function Team() {
  const team = useAdminTeam()
  const isSuper = useIsSuperAdmin().data === true
  const add = useAddAdmin()
  const setRole = useSetRole()
  const [email, setEmail] = useState('')
  const [removing, setRemoving] = useState<{ id: string; name: string } | null>(null)

  const submit = (e: FormEvent) => {
    e.preventDefault()
    add.mutate(email.trim(), { onSuccess: () => { toast.success(`${email.trim()} is now an admin`); setEmail('') }, onError: (err) => toast.error(errorMessage(err)) })
  }

  return (
    <div className="space-y-6">
      <PageHeader title="Admins" subtitle={isSuper
        ? 'You are the super admin: you can add admins and remove them at any time.'
        : 'People who can manage the academy. Only the super admin can add or remove admins.'} />

      {isSuper && (
        <Card>
          <CardHeader title="Add an admin" />
          <CardBody>
            <form onSubmit={submit} className="flex flex-wrap items-end gap-3">
              <div className="min-w-[260px] flex-1"><Field label="Their email" hint="They must register on the portal first, with this email."><Input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="off" placeholder="staff@example.com" /></Field></div>
              <Button type="submit" loading={add.isPending}><UserPlus className="h-4 w-4" />Make admin</Button>
            </form>
            <p className="mt-3 text-sm text-ink-muted">Admins can see every student, record payments, unlock access and edit courses and tests. They can’t add or remove other admins.</p>
          </CardBody>
        </Card>
      )}

      <Card>
        <CardHeader title={`Admin team${team.data ? ` (${team.data.length})` : ''}`} />
        {team.error ? <CardBody><ErrorState error={team.error} onRetry={() => team.refetch()} /></CardBody> : team.isLoading ? <CardBody><Skeleton className="h-40" /></CardBody> : (
          <ul className="divide-y divide-line">
            {(team.data ?? []).map((a) => (
              <li key={a.id} className="flex flex-wrap items-center gap-3 px-6 py-4">
                <span className={`grid h-10 w-10 place-items-center rounded-full ${a.is_super ? 'bg-leaf/15 text-leaf-700' : 'bg-brand-50 text-brand'}`}>
                  {a.is_super ? <Crown className="h-5 w-5" aria-hidden /> : <ShieldCheck className="h-5 w-5" aria-hidden />}
                </span>
                <div className="min-w-0 flex-1">
                  <Link to={`/admin/students/${a.id}`} className="font-semibold hover:text-brand">{a.full_name || a.email}</Link>
                  <p className="truncate text-sm text-ink-muted">{a.email} · admin since {formatDate(a.admin_since)}</p>
                </div>
                <Badge tone={a.is_super ? 'green' : 'navy'}>{a.is_super ? 'Super admin' : 'Admin'}</Badge>
                {isSuper && !a.is_super && (
                  <Button size="sm" variant="ghost" className="text-red-700" onClick={() => setRemoving({ id: a.id, name: a.full_name || a.email })}>Remove</Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Dialog open={!!removing} onClose={() => setRemoving(null)} title="Remove this admin?">
        <p className="text-ink-muted">{removing?.name} loses access to the admin dashboard straight away. Their own student or parent account stays as it is, and you can make them an admin again later.</p>
        <div className="mt-6 flex justify-end gap-3"><Button variant="outline" onClick={() => setRemoving(null)}>Cancel</Button>
          <Button variant="danger" loading={setRole.isPending} onClick={() => removing && setRole.mutate({ user: removing.id, role: 'admin', on: false }, {
            onSuccess: () => { toast.success('Admin removed'); setRemoving(null) },
            onError: (e) => toast.error(errorMessage(e)),
          })}>Remove admin</Button></div>
      </Dialog>
    </div>
  )
}
