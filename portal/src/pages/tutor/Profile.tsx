import { Wallet } from 'lucide-react'
import { ApplicationForm } from './ApplicationForm'
import { useTutorOverview } from '@/hooks/marketQueries'
import { Card } from '@/components/ui/card'
import { PageHeader } from '@/components/States'
import { naira } from '@/lib/utils'

export function TutorProfile() {
  return (
    <div>
      <PageHeader title="My Profile & Subjects" subtitle="What students see when they find you. Changes show straight away." />
      <ApplicationForm submitLabel="Save profile" />
    </div>
  )
}

export function Earnings() {
  const o = useTutorOverview().data
  return (
    <div>
      <PageHeader title="Earnings & Payouts" subtitle="Your share of completed lessons and payout requests." />
      <Card className="mx-auto max-w-xl p-8 text-center">
        <span className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-brand-50 text-brand"><Wallet className="h-7 w-7" aria-hidden /></span>
        <h2 className="mt-4 font-display text-xl font-bold">Coming with online payments</h2>
        <p className="mt-2 text-ink-muted">Earnings after the academy’s commission, your balance and payout requests arrive with the payments phase. Until then the academy pays you directly.</p>
        {o && <p className="mt-4 text-sm">Completed lessons so far: <b>{naira(o.booked_value_kobo)}</b> in lesson fees (before commission).</p>}
      </Card>
    </div>
  )
}
