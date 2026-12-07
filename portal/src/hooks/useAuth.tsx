import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import type { Session, User } from '@supabase/supabase-js'
import { supabase } from '@/lib/supabase'
import type { AppRole } from '@/lib/types'

interface AuthState {
  session: Session | null
  user: User | null
  roles: AppRole[]
  loading: boolean
  signOut: () => Promise<void>
}

const AuthContext = createContext<AuthState | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null)
  const [roles, setRoles] = useState<AppRole[]>([])
  const [loading, setLoading] = useState(true)
  // whose roles are loaded, so a fresh sign-in counts as loading until its roles arrive
  const [rolesFor, setRolesFor] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    const loadRoles = async (s: Session | null) => {
      if (!s) { setRoles([]); setRolesFor(null); return }
      const { data } = await supabase.from('user_roles').select('role').eq('user_id', s.user.id)
      if (active) { setRoles((data ?? []).map((r) => r.role as AppRole)); setRolesFor(s.user.id) }
    }
    supabase.auth.getSession().then(async ({ data }) => {
      if (!active) return
      setSession(data.session)
      await loadRoles(data.session)
      if (active) setLoading(false)
    })
    const { data: sub } = supabase.auth.onAuthStateChange((_event, s) => {
      setSession(s)
      // defer the query so it never runs inside the auth callback
      setTimeout(() => { void loadRoles(s) }, 0)
    })
    return () => { active = false; sub.subscription.unsubscribe() }
  }, [])

  const value: AuthState = {
    session,
    user: session?.user ?? null,
    roles,
    loading: loading || (!!session && rolesFor !== session.user.id),
    signOut: async () => { await supabase.auth.signOut() },
  }
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>')
  return ctx
}
