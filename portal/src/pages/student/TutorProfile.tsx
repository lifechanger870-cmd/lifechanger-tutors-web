import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft, GraduationCap, MapPin, Video } from 'lucide-react'
import { toast } from 'sonner'
import { WEEKDAYS, clock, useFreeSlots, useRequestBooking, useTutorPublic } from '@/hooks/marketQueries'
import { useProfile } from '@/hooks/queries'
import { useAuth } from '@/hooks/useAuth'
import { useMyCredit } from '@/hooks/payments'
import { Card, CardBody, CardHeader } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Field, Input, Select } from '@/components/ui/input'
import { Textarea } from '@/components/ui/dialog'
import { Skeleton } from '@/components/ui/skeleton'
import { ErrorState } from '@/components/States'
import { cn, errorMessage, formatDate, formatTime, initials, naira } from '@/lib/utils'
import { Stars } from './FindTutor'

const TZ = 'Africa/Lagos'
/** The next 14 days as YYYY-MM-DD in Lagos. */
function nextDays() {
  const out: string[] = []
  for (let i = 0; i < 14; i++) out.push(new Date(Date.now() + i * 86_400_000).toLocaleDateString('en-CA', { timeZone: TZ }))
  return out
}

const DRAFT = (id: string) => `lct-booking-draft:${id}`

export default function TutorProfile({ publicView = false }: { publicView?: boolean }) {
  const { id } = useParams()
  const navigate = useNavigate()
  const { user } = useAuth()
  const credit = useMyCredit(!!user)
  const q = useTutorPublic(id)
  const me = useProfile().data
  const book = useRequestBooking()
  const t = q.data?.profile
  const modes = t ? (t.teaching_method === 'both' ? ['online', 'physical'] : [t.teaching_method]) as ('online' | 'physical')[] : []
  const [mode, setMode] = useState<'online' | 'physical'>('online')
  const [date, setDate] = useState(nextDays()[1])
  const [start, setStart] = useState('')
  const [hours, setHours] = useState(1)
  const [subject, setSubject] = useState('')
  const [level, setLevel] = useState('')
  const [notes, setNotes] = useState('')
  const [location, setLocation] = useState('')
  useEffect(() => { if (t) { setMode(modes[0]); setSubject(t.subjects[0] ?? '') } }, [t?.user_id]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (me?.class_name && !level) setLevel(me.class_name) }, [me?.class_name]) // eslint-disable-line react-hooks/exhaustive-deps
  const slots = useFreeSlots(id, date, mode)
  const [restored, setRestored] = useState(false)
  useEffect(() => { if (restored) { setRestored(false); return } setStart(''); setHours(1) }, [date, mode]) // eslint-disable-line react-hooks/exhaustive-deps
  // a visitor who picked a time before logging in gets it back afterwards
  useEffect(() => {
    if (!id || !user || !t) return
    try {
      const raw = sessionStorage.getItem(DRAFT(id))
      if (!raw) return
      sessionStorage.removeItem(DRAFT(id))
      const d = JSON.parse(raw)
      setRestored(true)
      if (d.mode) setMode(d.mode); if (d.date) setDate(d.date); if (d.subject) setSubject(d.subject)
      if (d.level) setLevel(d.level); if (d.notes) setNotes(d.notes); if (d.location) setLocation(d.location)
      setTimeout(() => { if (d.start) setStart(d.start); if (d.hours) setHours(d.hours); setRestored(false) }, 0)
      toast.info('Your chosen time is filled in — check it and request the booking.')
    } catch { /* storage unavailable */ }
  }, [id, user, t?.user_id]) // eslint-disable-line react-hooks/exhaustive-deps

  const free = useMemo(() => new Set((slots.data ?? []).map((s) => new Date(s.starts_at).getTime())), [slots.data])
  const maxHours = useMemo(() => {
    if (!start) return 1
    let n = 0
    const s = new Date(start).getTime()
    while (n < 4 && free.has(s + n * 3_600_000)) n++
    return Math.max(1, n)
  }, [start, free])
  const rate = mode === 'online' ? t?.rate_online_kobo : t?.rate_physical_kobo
  const availableDays = new Set((q.data?.availability ?? []).filter((a) => a.mode === 'both' || a.mode === mode).map((a) => a.weekday))

  if (q.error) return <ErrorState error={q.error} onRetry={() => q.refetch()} />
  if (q.isLoading) return <Skeleton className="h-96" />
  if (!t) return <ErrorState error={new Error('This tutor isn’t available for booking.')} />

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!user) {
      try { sessionStorage.setItem(DRAFT(t.user_id), JSON.stringify({ mode, date, start, hours, subject, level, notes, location })) } catch { /* ignore */ }
      navigate(`/login?next=${encodeURIComponent(`/student/tutors/${t.user_id}`)}`)
      return
    }
    if (!start) { toast.error('Choose a start time.'); return }
    book.mutate({ tutor: t.user_id, subject, level, mode, startsAt: start, hours, notes, location }, {
      onSuccess: () => { toast.success('Booking requested — pay to confirm it'); navigate('/student/bookings') },
      onError: (err) => toast.error(errorMessage(err)),
    })
  }

  return (
    <div className="space-y-6">
      <Link to={publicView ? '/tutors' : '/student/find-tutor'} className="inline-flex items-center gap-2 text-sm font-semibold text-brand hover:underline"><ArrowLeft className="h-4 w-4" />All tutors</Link>
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_400px]">
        <div className="space-y-6">
          <Card className="flex flex-wrap gap-5 p-6">
            {t.photo_url ? <img src={t.photo_url} alt="" className="h-24 w-24 rounded-full object-cover" /> : <span className="grid h-24 w-24 place-items-center rounded-full bg-brand text-2xl font-bold text-white">{initials(t.full_name)}</span>}
            <div className="min-w-0 flex-1 space-y-1">
              <h1 className="font-display text-2xl font-extrabold">{t.full_name}</h1>
              <p className="flex items-center gap-2 text-ink-muted"><GraduationCap className="h-4 w-4" aria-hidden />{t.qualification}, {t.institution}</p>
              <Stars avg={t.rating_avg} count={t.rating_count} />
              <p className="text-sm text-ink-muted">{t.experience_years} year{t.experience_years === 1 ? '' : 's'} teaching · {[t.area, t.city, t.state].filter(Boolean).join(', ')}</p>
              <div className="flex flex-wrap gap-3 pt-1 text-sm">
                {t.rate_online_kobo && <span className="flex items-center gap-1"><Video className="h-4 w-4 text-brand" aria-hidden />Online <b>{naira(t.rate_online_kobo)}</b>/hr</span>}
                {t.rate_physical_kobo && <span className="flex items-center gap-1"><MapPin className="h-4 w-4 text-brand" aria-hidden />Physical <b>{naira(t.rate_physical_kobo)}</b>/hr</span>}
              </div>
            </div>
          </Card>
          <Card><CardHeader title="About" /><CardBody className="space-y-4">
            <p className="whitespace-pre-line text-ink-muted">{t.bio || 'No introduction yet.'}</p>
            <div><h3 className="mb-2 text-sm font-semibold">Subjects</h3><div className="flex flex-wrap gap-1.5">{t.subjects.map((s) => <Badge key={s} tone="blue">{s}</Badge>)}</div></div>
            <div><h3 className="mb-2 text-sm font-semibold">Levels</h3><div className="flex flex-wrap gap-1.5">{t.levels.map((s) => <Badge key={s} tone="grey">{s}</Badge>)}</div></div>
          </CardBody></Card>
          <Card><CardHeader title="Weekly hours (Nigeria time)" /><CardBody>
            {(q.data?.availability ?? []).length === 0 ? <p className="text-sm text-ink-muted">This tutor hasn’t set their hours yet.</p> : (
              <ul className="grid gap-1.5 text-sm sm:grid-cols-2">{(q.data?.availability ?? []).map((a, i) => (
                <li key={i}><b>{WEEKDAYS[a.weekday]}</b> {clock(a.start_time)} – {clock(a.end_time)}{a.mode !== 'both' && <span className="text-ink-muted"> · {a.mode} only</span>}</li>))}</ul>
            )}
          </CardBody></Card>
          <Card><CardHeader title={`Reviews (${t.rating_count})`} /><CardBody>
            {(q.data?.reviews ?? []).length === 0 ? <p className="text-sm text-ink-muted">No reviews yet.</p> : (
              <ul className="space-y-4">{(q.data?.reviews ?? []).map((r, i) => (
                <li key={i}><p className="text-amber-500">{'★'.repeat(r.rating)}<span className="text-line">{'★'.repeat(5 - r.rating)}</span></p>{r.comment && <p className="text-sm">{r.comment}</p>}<p className="text-xs text-ink-muted">{r.student} · {formatDate(r.created_at)}</p></li>))}</ul>
            )}
          </CardBody></Card>
        </div>

        <Card className="h-fit lg:sticky lg:top-24">
          <CardHeader title="Book a lesson" />
          <CardBody>
            <form onSubmit={submit} className="space-y-4">
              {modes.length > 1 && (
                <div className="grid grid-cols-2 gap-2">{modes.map((m) => (
                  <button key={m} type="button" aria-pressed={mode === m} onClick={() => setMode(m)} className={cn('rounded-xl border-2 px-3 py-2 text-sm font-semibold capitalize', mode === m ? 'border-brand bg-brand-50' : 'border-line')}>{m}</button>
                ))}</div>
              )}
              <Field label="Subject"><Select value={subject} onChange={(e) => setSubject(e.target.value)}>{t.subjects.map((s) => <option key={s}>{s}</option>)}</Select></Field>
              <Field label="Class or level"><Input value={level} onChange={(e) => setLevel(e.target.value)} placeholder="e.g. SS2" /></Field>
              <fieldset>
                <legend className="mb-2 text-sm font-semibold">Day</legend>
                <div className="flex gap-1.5 overflow-x-auto pb-1">
                  {nextDays().map((d) => {
                    const dt = new Date(d + 'T12:00:00+01:00')
                    const open = availableDays.has(dt.getUTCDay())
                    return (
                      <button key={d} type="button" disabled={!open} aria-pressed={date === d} onClick={() => setDate(d)}
                        className={cn('w-14 shrink-0 rounded-xl border px-1 py-2 text-center text-xs', date === d ? 'border-brand bg-brand text-white' : open ? 'border-line hover:border-brand' : 'border-line text-ink-muted/40')}>
                        <span className="block font-semibold">{dt.toLocaleDateString('en-NG', { weekday: 'short', timeZone: TZ })}</span>
                        <span className="block text-base font-bold">{dt.toLocaleDateString('en-NG', { day: 'numeric', timeZone: TZ })}</span>
                      </button>
                    )
                  })}
                </div>
              </fieldset>
              <fieldset>
                <legend className="mb-2 text-sm font-semibold">Start time</legend>
                {slots.isLoading ? <Skeleton className="h-10" /> : (slots.data ?? []).length === 0 ? <p className="text-sm text-ink-muted">No free times that day. Try another day.</p> : (
                  <div className="grid grid-cols-3 gap-1.5">{(slots.data ?? []).map((s) => (
                    <button key={s.starts_at} type="button" aria-pressed={start === s.starts_at} onClick={() => { setStart(s.starts_at); setHours(1) }}
                      className={cn('rounded-lg border py-2 text-sm font-medium', start === s.starts_at ? 'border-brand bg-brand text-white' : 'border-line hover:border-brand')}>{formatTime(s.starts_at)}</button>
                  ))}</div>
                )}
              </fieldset>
              <Field label="Length"><Select value={hours} onChange={(e) => setHours(Number(e.target.value))} disabled={!start}>{Array.from({ length: maxHours }, (_, i) => <option key={i + 1} value={i + 1}>{i + 1} hour{i ? 's' : ''}</option>)}</Select></Field>
              {mode === 'physical' && <Field label="Lesson address" hint="Shared with the tutor once your lesson is paid"><Textarea required rows={2} value={location} onChange={(e) => setLocation(e.target.value)} /></Field>}
              <Field label="What do you want help with? (optional)"><Textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
              {rate && <div className="flex items-baseline justify-between rounded-xl bg-surface p-3"><span className="text-sm text-ink-muted">{hours} hr × {naira(rate)}</span><b className="font-display text-xl text-navy">{naira(rate * hours)}</b></div>}
              {!!user && (credit.data ?? 0) > 0 && <p className="text-xs text-leaf-700">Your {naira(credit.data!)} lesson credit is applied when you pay.</p>}
              <Button type="submit" size="lg" className="w-full" loading={book.isPending} disabled={!!user && !start}>{user ? 'Request booking' : 'Log in to book'}</Button>
              <p className="text-xs text-ink-muted">{user ? 'Your time is held for 24 hours while you pay. The tutor confirms after payment.'
                : <>You’ll log in or <Link to={`/register?next=${encodeURIComponent(`/student/tutors/${t.user_id}`)}`} onClick={() => { try { sessionStorage.setItem(DRAFT(t.user_id), JSON.stringify({ mode, date, start, hours, subject, level, notes, location })) } catch { /* ignore */ } }} className="font-semibold text-brand hover:underline">create a free account</Link> first — your chosen time is kept.</>}</p>
            </form>
          </CardBody>
        </Card>
      </div>
    </div>
  )
}
