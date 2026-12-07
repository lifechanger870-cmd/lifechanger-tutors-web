import { clsx, type ClassValue } from 'clsx'
import { twMerge } from 'tailwind-merge'

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

export const naira = (kobo: number | null | undefined) =>
  '₦' + Math.round((kobo ?? 0) / 100).toLocaleString('en-NG')

const TZ = 'Africa/Lagos'

export const formatDate = (iso: string | null | undefined, opts: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short', year: 'numeric' }) =>
  iso ? new Intl.DateTimeFormat('en-NG', { timeZone: TZ, ...opts }).format(new Date(iso)) : '—'

export const formatDateTime = (iso: string | null | undefined, timeZone = TZ) =>
  iso
    ? new Intl.DateTimeFormat('en-NG', { timeZone, weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }).format(new Date(iso))
    : '—'

export const formatTime = (iso: string, timeZone = TZ) =>
  new Intl.DateTimeFormat('en-NG', { timeZone, hour: 'numeric', minute: '2-digit' }).format(new Date(iso))

export const durationLabel = (seconds: number) => {
  const m = Math.round(seconds / 60)
  if (m < 60) return `${m} min`
  const h = Math.floor(m / 60)
  return `${h} hr ${m % 60 ? `${m % 60} min` : ''}`.trim()
}

export const hoursLabel = (seconds: number) => {
  const h = seconds / 3600
  return h < 10 ? h.toFixed(1) : Math.round(h).toString()
}

export const daysLeft = (iso: string | null) => {
  if (!iso) return null
  return Math.ceil((new Date(iso).getTime() - Date.now()) / 86_400_000)
}

export const initials = (name: string) =>
  name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join('') || '?'

export const greeting = () => {
  const h = Number(new Intl.DateTimeFormat('en-NG', { timeZone: TZ, hour: 'numeric', hour12: false }).format(new Date()))
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'
}

export function errorMessage(e: unknown) {
  if (e && typeof e === 'object' && 'message' in e) return String((e as { message: unknown }).message)
  return 'Something went wrong. Please try again.'
}

/** Accepts a YouTube link in any common form (watch, youtu.be, shorts, embed) or a bare ID, and returns the ID. */
export function youtubeId(ref: string) {
  const s = ref.trim()
  const m = s.match(/(?:youtu\.be\/|[?&]v=|\/(?:embed|shorts|live|v)\/)([\w-]{11})/)
  return m ? m[1] : s
}
