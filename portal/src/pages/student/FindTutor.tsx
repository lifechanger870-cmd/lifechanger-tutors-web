import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { ChevronLeft, ChevronRight, MapPin, Search, Star, UserSearch, Video } from 'lucide-react'
import { LEVELS, SUBJECTS, useSearchTutors, type TutorCard } from '@/hooks/marketQueries'
import { Card } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input, Select } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { EmptyState, ErrorState, PageHeader } from '@/components/States'
import { initials, naira } from '@/lib/utils'

const PAGE = 12

export function Stars({ avg, count }: { avg: number | null; count: number }) {
  if (!count) return <span className="text-xs font-medium text-ink-muted">New tutor</span>
  return <span className="inline-flex items-center gap-1 text-sm font-semibold"><Star className="h-4 w-4 fill-amber-400 text-amber-400" aria-hidden />{Number(avg).toFixed(1)}<span className="font-normal text-ink-muted">({count})</span></span>
}

export function fromPrice(t: Pick<TutorCard, 'rate_online_kobo' | 'rate_physical_kobo'>) {
  const r = [t.rate_online_kobo, t.rate_physical_kobo].filter((x): x is number => !!x)
  return r.length ? Math.min(...r) : null
}

export default function FindTutor({ base = '/student/tutors' }: { base?: string }) {
  const [f, setF] = useState({ subject: '', level: '', mode: '', city: '', q: '' })
  const [text, setText] = useState('')
  const [page, setPage] = useState(0)
  useEffect(() => { const t = setTimeout(() => { setF((x) => ({ ...x, q: text.trim() })); setPage(0) }, 300); return () => clearTimeout(t) }, [text])
  const set = (k: keyof typeof f, v: string) => { setF((x) => ({ ...x, [k]: v })); setPage(0) }
  const q = useSearchTutors(f, page, PAGE)
  const rows = q.data ?? []
  const total = Number(rows[0]?.total_count ?? 0)

  return (
    <div>
      <PageHeader title="Find a Tutor" subtitle="Verified private tutors for online or home lessons, booked by the hour." />
      <Card className="mb-6 grid gap-3 p-4 md:grid-cols-5">
        <label className="relative md:col-span-2">
          <span className="sr-only">Search tutors</span>
          <Search className="pointer-events-none absolute left-3 top-3.5 h-4 w-4 text-ink-muted" aria-hidden />
          <Input className="pl-9" placeholder="Search by name or subject" value={text} onChange={(e) => setText(e.target.value)} />
        </label>
        <Select aria-label="Subject" value={f.subject} onChange={(e) => set('subject', e.target.value)}><option value="">Any subject</option>{SUBJECTS.map((s) => <option key={s}>{s}</option>)}</Select>
        <Select aria-label="Level" value={f.level} onChange={(e) => set('level', e.target.value)}><option value="">Any level</option>{LEVELS.map((s) => <option key={s}>{s}</option>)}</Select>
        <Select aria-label="Lesson type" value={f.mode} onChange={(e) => set('mode', e.target.value)}><option value="">Online or physical</option><option value="online">Online</option><option value="physical">Physical (home lessons)</option></Select>
        {f.mode === 'physical' && <Input aria-label="City" placeholder="City or state, e.g. Jos" value={f.city} onChange={(e) => set('city', e.target.value)} className="md:col-span-2" />}
      </Card>

      {q.error ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : q.isLoading ? (
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">{Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-64" />)}</div>
      ) : rows.length === 0 ? (
        <EmptyState icon={UserSearch} title="No tutors match yet" body="Try another subject or level, or switch between online and physical. New tutors are being verified all the time." />
      ) : (
        <>
          <div className={`grid gap-5 sm:grid-cols-2 lg:grid-cols-3 ${q.isFetching ? 'opacity-60' : ''}`}>
            {rows.map((t) => {
              const from = fromPrice(t)
              return (
                <Link key={t.user_id} to={`${base}/${t.user_id}`} className="group">
                  <Card className="flex h-full flex-col p-5 transition-shadow group-hover:shadow-lg">
                    <div className="flex items-start gap-4">
                      {t.photo_url ? <img src={t.photo_url} alt="" className="h-16 w-16 rounded-full object-cover" /> : <span className="grid h-16 w-16 place-items-center rounded-full bg-brand text-lg font-bold text-white">{initials(t.full_name)}</span>}
                      <div className="min-w-0 flex-1">
                        <h2 className="font-display text-lg font-bold group-hover:text-brand">{t.full_name}</h2>
                        <p className="truncate text-sm text-ink-muted">{t.qualification}</p>
                        <Stars avg={t.rating_avg} count={t.rating_count} />
                      </div>
                    </div>
                    <div className="mt-3 flex flex-wrap gap-1.5">{t.subjects.slice(0, 4).map((s) => <Badge key={s} tone="blue">{s}</Badge>)}{t.subjects.length > 4 && <Badge tone="grey">+{t.subjects.length - 4}</Badge>}</div>
                    <p className="mt-3 line-clamp-2 flex-1 text-sm text-ink-muted">{t.bio}</p>
                    <div className="mt-4 flex items-end justify-between gap-2 border-t border-line pt-3 text-sm">
                      <span className="space-y-0.5 text-ink-muted">
                        {t.teaching_method !== 'physical' && <span className="flex items-center gap-1"><Video className="h-4 w-4" aria-hidden />Online</span>}
                        {t.teaching_method !== 'online' && <span className="flex items-center gap-1"><MapPin className="h-4 w-4" aria-hidden />{[t.area, t.city].filter(Boolean).join(', ')}</span>}
                      </span>
                      {from && <span className="text-right"><span className="block text-xs text-ink-muted">from</span><b className="font-display text-lg text-navy">{naira(from)}</b><span className="text-xs text-ink-muted">/hr</span></span>}
                    </div>
                  </Card>
                </Link>
              )
            })}
          </div>
          {total > PAGE && (
            <div className="mt-6 flex items-center justify-center gap-3 text-sm">
              <Button variant="outline" size="sm" disabled={page === 0} onClick={() => setPage((p) => p - 1)} aria-label="Previous page"><ChevronLeft className="h-4 w-4" /></Button>
              <span>Page {page + 1} of {Math.ceil(total / PAGE)}</span>
              <Button variant="outline" size="sm" disabled={(page + 1) * PAGE >= total} onClick={() => setPage((p) => p + 1)} aria-label="Next page"><ChevronRight className="h-4 w-4" /></Button>
            </div>
          )}
        </>
      )}
    </div>
  )
}
