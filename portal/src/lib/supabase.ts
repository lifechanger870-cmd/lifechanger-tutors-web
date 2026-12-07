import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined

function urlProblem(u: string): string | null {
  if (/["'\s]/.test(u)) return 'VITE_SUPABASE_URL has quotes or spaces in it'
  if (/supabase\.com\/dashboard/i.test(u)) return 'VITE_SUPABASE_URL is the dashboard link — use the Project URL from Settings → API (https://xxxx.supabase.co)'
  let parsed: URL
  try { parsed = new URL(u) } catch { return 'VITE_SUPABASE_URL is not a valid web address' }
  if (parsed.protocol !== 'https:') return 'VITE_SUPABASE_URL must start with https://'
  if (parsed.pathname !== '/' && parsed.pathname !== '') return `VITE_SUPABASE_URL should end at the domain — remove "${parsed.pathname}"`
  return null
}

/** Required settings that are missing or look wrong, shown on the setup screen. */
export const configProblems: string[] = [
  ...(!url ? ['VITE_SUPABASE_URL is missing'] : urlProblem(url) ? [urlProblem(url)!] : []),
  ...(!anonKey ? ['VITE_SUPABASE_ANON_KEY is missing'] : /["'\s]/.test(anonKey) ? ['VITE_SUPABASE_ANON_KEY has quotes or spaces in it'] : []),
]

/** Turns network failures into a message people can act on. */
export function authErrorMessage(message: string) {
  if (/failed to fetch|networkerror|load failed|fetch failed/i.test(message)) {
    return `Couldn’t reach the server (${supabaseHost}). Check your internet connection. If it keeps happening, the site’s Supabase address may be wrong or the project paused.`
  }
  return message
}

export const supabaseConfigured = configProblems.length === 0
export const supabaseHost = (() => { try { return new URL(url ?? '').host } catch { return 'unknown' } })()

// The anon key is public by design; every table is protected by Row Level Security.
export const supabase = createClient(url ? url.replace(/\/+$/, '') : 'http://localhost:54321', anonKey ?? 'missing-anon-key', {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
})
