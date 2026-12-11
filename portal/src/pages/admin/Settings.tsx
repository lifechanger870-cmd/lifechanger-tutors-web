import { useEffect, useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import { useCommission, useSetCommission } from '@/hooks/marketQueries'
import { Card, CardBody, CardHeader } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Field, Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { PageHeader } from '@/components/States'
import { errorMessage, naira } from '@/lib/utils'

export default function Settings() {
  const q = useCommission()
  const save = useSetCommission()
  const [pct, setPct] = useState('')
  useEffect(() => { if (q.data !== undefined) setPct(String(q.data)) }, [q.data])
  const n = Number(pct)
  const submit = (e: FormEvent) => {
    e.preventDefault()
    save.mutate(n, { onSuccess: () => toast.success('Commission saved'), onError: (err) => toast.error(errorMessage(err)) })
  }
  return (
    <div className="space-y-6">
      <PageHeader title="Settings" subtitle="Academy-wide settings." />
      <Card>
        <CardHeader title="Tutor lesson commission" />
        <CardBody>
          {q.isLoading ? <Skeleton className="h-24" /> : (
            <form onSubmit={submit} className="flex flex-wrap items-end gap-4">
              <div className="w-40"><Field label="Academy keeps (%)"><Input type="number" min={0} max={90} step="0.5" required value={pct} onChange={(e) => setPct(e.target.value)} /></Field></div>
              <Button type="submit" loading={save.isPending}>Save</Button>
              {n >= 0 && n <= 90 && <p className="w-full text-sm text-ink-muted">Example: on a {naira(500000)} lesson the academy keeps {naira(500000 * n / 100)} and the tutor earns {naira(500000 * (100 - n) / 100)}. A change applies to lessons completed from now on; past earnings don’t change.</p>}
            </form>
          )}
        </CardBody>
      </Card>
    </div>
  )
}
