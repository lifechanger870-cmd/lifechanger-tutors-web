import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined

/** Names of required settings that are missing or look wrong, shown on the setup screen. */
export const configProblems: string[] = [
  ...(!url ? ['VITE_SUPABASE_URL is missing'] : !/^https:\/\/[^\s"']+$/.test(url) ? ['VITE_SUPABASE_URL should look like https://xxxx.supabase.co (no quotes or spaces)'] : []),
  ...(!anonKey ? ['VITE_SUPABASE_ANON_KEY is missing'] : /["'\s]/.test(anonKey) ? ['VITE_SUPABASE_ANON_KEY has quotes or spaces in it'] : []),
]

export const supabaseConfigured = configProblems.length === 0

// The anon key is public by design; every table is protected by Row Level Security.
export const supabase = createClient(url ?? 'http://localhost:54321', anonKey ?? 'missing-anon-key', {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
})
