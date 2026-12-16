import type { ReactNode } from 'react'
import { HomeButton } from '@/components/HomeButton'
import { Link, NavLink } from 'react-router-dom'
import { useAuth } from '@/hooks/useAuth'
import { cn } from '@/lib/utils'

/** Header and footer for public portal pages (no login needed). */
export function PublicShell({ children }: { children: ReactNode }) {
  const { user } = useAuth()
  const link = ({ isActive }: { isActive: boolean }) => cn('hidden text-sm font-semibold sm:inline', isActive ? 'text-brand' : 'text-ink-muted hover:text-navy')
  return (
    <div className="flex min-h-screen flex-col bg-surface">
      <header className="sticky top-0 z-30 border-b border-line bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center gap-4 px-4 py-3 sm:px-6">
          <a href="/" className="flex items-center gap-2"><img src="/logo.png" alt="LifeChanger Tutors" className="h-11 w-auto" /></a>
          <div className="flex-1" />
          <HomeButton className="h-10" />
          <NavLink to="/tutors" className={link}>Find a tutor</NavLink>
          <NavLink to="/apply-tutor" className={link}>Teach with us</NavLink>
          {user ? (
            <Link to="/" className="rounded-xl bg-navy px-4 py-2 text-sm font-semibold text-white">My dashboard</Link>
          ) : (
            <>
              <Link to="/login" className="rounded-xl border border-line px-4 py-2 text-sm font-semibold hover:bg-surface">Log in</Link>
              <Link to="/register" className="hidden rounded-xl bg-leaf px-4 py-2 text-sm font-semibold text-white sm:inline-block">Sign up</Link>
            </>
          )}
        </div>
      </header>
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6">{children}</main>
      <footer className="border-t border-line bg-white py-6 text-center text-sm text-ink-muted">
        A product of LifeChanger College of Advanced Studies · 32 Rwangpam Street, Jos · 08061285313 · admin@lifechangertutors.com
      </footer>
    </div>
  )
}
