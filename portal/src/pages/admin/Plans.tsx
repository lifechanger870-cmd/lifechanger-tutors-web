import { useState, type FormEvent } from 'react'
import { Pencil, Plus, Wallet } from 'lucide-react'
import { toast } from 'sonner'
import { useAdminWrite, useLookups, type Lookup } from '@/hooks/adminQueries'
import { Card } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Field, Input } from '@/components/ui/input'
import { Dialog } from '@/components/ui/dialog'
import { Skeleton } from '@/components/ui/skeleton'
import { EmptyState, ErrorState, PageHeader } from '@/components/States'
import { errorMessage, naira } from '@/lib/utils'

type Plan = Lookup['plans'][number]
type Draft = { id?: string; code: string; name: string; price: string; duration_days: string; is_active: boolean }

export default function Plans() {
  const q = useLookups()
  const write = useAdminWrite()
  const [d, setD] = useState<Draft | null>(null)
  const plans = q.data?.plans ?? []

  const save = (e: FormEvent) => {
    e.preventDefault()
    if (!d) return
    const values = { code: d.code.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '-'), name: d.name.trim(), price_kobo: Math.round(Number(d.price) * 100), duration_days: Number(d.duration_days), is_active: d.is_active }
    write.mutate(d.id ? { table: 'subscription_plans', action: 'update', values, match: { id: d.id } } : { table: 'subscription_plans', action: 'insert', values }, {
      onSuccess: () => { toast.success('Plan saved'); setD(null) },
      onError: (err) => toast.error(/duplicate key/.test(errorMessage(err)) ? 'Another plan already uses that code.' : errorMessage(err)),
    })
  }
  const edit = (p: Plan) => setD({ id: p.id, code: p.code, name: p.name, price: String(p.price_kobo / 100), duration_days: String(p.duration_days), is_active: p.is_active })

  return (
    <div>
      <PageHeader title="Plans & Pricing" subtitle="Subscription plans unlock every published course for their length. Changing a price doesn’t affect people who already paid."
        action={<Button onClick={() => setD({ code: '', name: '', price: '', duration_days: '30', is_active: true })}><Plus className="h-4 w-4" />New plan</Button>} />
      {q.error ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : q.isLoading ? <Skeleton className="h-60" /> : plans.length === 0 ? (
        <EmptyState icon={Wallet} title="No plans yet" body="Add a monthly, termly or yearly plan." />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {plans.map((p) => (
            <Card key={p.id} className="p-5">
              <div className="flex items-start justify-between gap-2">
                <div><h2 className="font-display text-lg font-bold">{p.name}</h2><p className="font-mono text-xs text-ink-muted">{p.code}</p></div>
                <Badge tone={p.is_active ? 'green' : 'grey'}>{p.is_active ? 'On sale' : 'Hidden'}</Badge>
              </div>
              <p className="mt-4 font-display text-3xl font-extrabold text-navy">{naira(p.price_kobo)}</p>
              <p className="text-sm text-ink-muted">{p.duration_days} days of access</p>
              <Button variant="outline" size="sm" className="mt-4" onClick={() => edit(p)}><Pencil className="h-4 w-4" />Edit</Button>
            </Card>
          ))}
        </div>
      )}
      <Dialog open={!!d} onClose={() => setD(null)} title={d?.id ? 'Edit plan' : 'New plan'}>
        {d && (
          <form onSubmit={save} className="space-y-4">
            <Field label="Name"><Input required value={d.name} onChange={(e) => setD({ ...d, name: e.target.value })} placeholder="e.g. Termly (3 months)" /></Field>
            <Field label="Code" hint="Short ID, e.g. termly. Used in payment links."><Input required value={d.code} onChange={(e) => setD({ ...d, code: e.target.value })} /></Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Price (₦)"><Input type="number" min={0} step="0.01" required value={d.price} onChange={(e) => setD({ ...d, price: e.target.value })} /></Field>
              <Field label="Days of access"><Input type="number" min={1} required value={d.duration_days} onChange={(e) => setD({ ...d, duration_days: e.target.value })} /></Field>
            </div>
            <label className="flex items-center gap-2 text-sm font-medium"><input type="checkbox" checked={d.is_active} onChange={(e) => setD({ ...d, is_active: e.target.checked })} className="h-4 w-4 accent-brand" />On sale (shown to students)</label>
            <div className="flex justify-end gap-3"><Button type="button" variant="outline" onClick={() => setD(null)}>Cancel</Button><Button type="submit" loading={write.isPending}>Save plan</Button></div>
          </form>
        )}
      </Dialog>
    </div>
  )
}
