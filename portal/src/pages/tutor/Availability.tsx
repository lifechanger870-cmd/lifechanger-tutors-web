import { useEffect, useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { WEEKDAYS, clock, useMyTutorProfile, useSaveAvailability, type AvailabilityWindow, type TeachingMethod } from '@/hooks/marketQueries'
import { Card, CardBody } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Select } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { PageHeader } from '@/components/States'
import { errorMessage } from '@/lib/utils'

const HOURS = Array.from({ length: 17 }, (_, i) => `${String(i + 6).padStart(2, '0')}:00`) // 06:00 – 22:00
const ORDER = [1, 2, 3, 4, 5, 6, 0] // Monday first

export default function Availability() {
  const me = useMyTutorProfile()
  const save = useSaveAvailability()
  const [w, setW] = useState<AvailabilityWindow[]>([])
  const method = me.data?.profile?.teaching_method ?? 'both'
  useEffect(() => { if (me.data) setW(me.data.availability.map((a) => ({ weekday: a.weekday, start_time: a.start_time.slice(0, 5), end_time: a.end_time.slice(0, 5), mode: a.mode }))) }, [me.data])

  const update = (i: number, patch: Partial<AvailabilityWindow>) => setW((x) => x.map((a, j) => (j === i ? { ...a, ...patch } : a)))
  const add = (day: number) => setW((x) => [...x, { weekday: day, start_time: '16:00', end_time: '18:00', mode: method as TeachingMethod }])
  const bad = w.some((a) => a.end_time <= a.start_time)

  if (me.isLoading) return <Skeleton className="h-96" />
  return (
    <div>
      <PageHeader title="My Availability" subtitle="The times students can book you each week (Nigeria time). Lessons are booked in whole hours, at least 3 hours ahead."
        action={<Button disabled={bad} loading={save.isPending} onClick={() => save.mutate(w, { onSuccess: () => toast.success('Availability saved'), onError: (e) => toast.error(errorMessage(e)) })}>Save availability</Button>} />
      {bad && <p role="alert" className="mb-4 rounded-xl bg-red-50 px-3 py-2 text-sm font-medium text-red-700">Each time slot must end after it starts.</p>}
      <Card><CardBody className="divide-y divide-line">
        {ORDER.map((day) => {
          const rows = w.map((a, i) => ({ a, i })).filter(({ a }) => a.weekday === day)
          return (
            <div key={day} className="flex flex-wrap items-start gap-4 py-4 first:pt-0 last:pb-0">
              <div className="w-28 pt-2 font-semibold">{WEEKDAYS[day]}</div>
              <div className="min-w-0 flex-1 space-y-2">
                {rows.length === 0 && <p className="pt-2 text-sm text-ink-muted">Not available</p>}
                {rows.map(({ a, i }) => (
                  <div key={i} className="flex flex-wrap items-center gap-2">
                    <Select aria-label="From" className="w-32" value={a.start_time} onChange={(e) => update(i, { start_time: e.target.value })}>{HOURS.map((h) => <option key={h} value={h}>{clock(h)}</option>)}</Select>
                    <span className="text-ink-muted">to</span>
                    <Select aria-label="Until" className="w-32" value={a.end_time} onChange={(e) => update(i, { end_time: e.target.value })}>{HOURS.map((h) => <option key={h} value={h}>{clock(h)}</option>)}</Select>
                    {method === 'both' && (
                      <Select aria-label="Lesson type" className="w-40" value={a.mode} onChange={(e) => update(i, { mode: e.target.value as TeachingMethod })}>
                        <option value="both">Online or physical</option><option value="online">Online only</option><option value="physical">Physical only</option>
                      </Select>
                    )}
                    <Button size="sm" variant="ghost" className="text-red-700" aria-label="Remove time" onClick={() => setW((x) => x.filter((_, j) => j !== i))}><Trash2 className="h-4 w-4" /></Button>
                  </div>
                ))}
              </div>
              <Button size="sm" variant="outline" onClick={() => add(day)}><Plus className="h-4 w-4" />Add time</Button>
            </div>
          )
        })}
      </CardBody></Card>
    </div>
  )
}
