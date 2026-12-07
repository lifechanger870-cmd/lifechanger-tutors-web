import { useEffect, useState } from 'react'
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import {
  BarChart3, BookOpen, CalendarClock, CreditCard, Globe, GraduationCap, History, LayoutDashboard, LogOut, Menu, MonitorPlay,
  Settings2, ShieldCheck, UserCheck, Users, Wallet,
} from 'lucide-react'
import { useAuth } from '@/hooks/useAuth'
import { useProfile } from '@/hooks/queries'
import { useIsSuperAdmin } from '@/hooks/adminQueries'
import { cn, initials } from '@/lib/utils'

const NAV: { to: string; label: string; icon: typeof Users; end?: boolean; soon?: boolean }[] = [
  { to: '/admin', label: 'Overview', icon: LayoutDashboard, end: true },
  { to: '/admin/students', label: 'Students & Parents', icon: Users },
  { to: '/admin/payments', label: 'Payments', icon: CreditCard },
  { to: '/admin/courses', label: 'Courses & Lessons', icon: BookOpen },
  { to: '/admin/cbt', label: 'CBT Exams', icon: MonitorPlay },
  { to: '/admin/plans', label: 'Plans & Pricing', icon: Wallet },
  { to: '/admin/tutors', label: 'Tutors', icon: UserCheck, soon: true },
  { to: '/admin/bookings', label: 'Bookings', icon: CalendarClock, soon: true },
  { to: '/admin/payouts', label: 'Tutor Payouts', icon: BarChart3, soon: true },
  { to: '/admin/website', label: 'Website Content', icon: Globe, soon: true },
  { to: '/admin/team', label: 'Admins', icon: ShieldCheck },
  { to: '/admin/activity', label: 'Activity Log', icon: History },
  { to: '/admin/settings', label: 'Settings', icon: Settings2, soon: true },
]

function Sidebar({ onNavigate }: { onNavigate?: () => void }) {
  const { signOut, roles } = useAuth()
  const navigate = useNavigate()
  return (
    <nav aria-label="Admin" className="flex h-full flex-col gap-1 overflow-y-auto bg-navy px-3 py-5">
      <Link to="/admin" onClick={onNavigate} className="mb-2 flex items-center gap-3 px-2">
        <span className="rounded-xl bg-white p-1"><img src="/logo.png" alt="LifeChanger Tutors" className="h-9 w-auto" /></span>
        <span className="font-display text-[15px] font-extrabold leading-tight text-white">LifeChanger<br />Tutors</span>
      </Link>
      <span className="px-3 pb-2 pt-3 text-[11px] font-bold tracking-widest text-[#9BE04A]">ADMINISTRATION</span>
      {NAV.map(({ to, label, icon: Icon, end, soon }) => (
        <NavLink key={to} to={to} end={end} onClick={onNavigate}
          className={({ isActive }) => cn('flex min-h-[42px] items-center gap-3 rounded-xl px-3 text-sm font-medium transition-colors',
            isActive ? 'bg-leaf/15 text-white shadow-[inset_3px_0_0_#60C000]' : 'text-[#C3D2EA] hover:bg-white/5 hover:text-white')}>
          <Icon className="h-[18px] w-[18px] shrink-0" aria-hidden /><span className="flex-1">{label}</span>
          {soon && <span className="rounded-full bg-white/10 px-2 py-0.5 text-[10px] font-semibold text-[#C3D2EA]">Soon</span>}
        </NavLink>
      ))}
      <div className="mt-auto space-y-1 pt-4">
        {roles.includes('student') && (
          <Link to="/student" onClick={onNavigate} className="flex min-h-[42px] items-center gap-3 rounded-xl px-3 text-sm font-medium text-[#C3D2EA] hover:bg-white/5 hover:text-white">
            <GraduationCap className="h-[18px] w-[18px]" aria-hidden />Student view
          </Link>
        )}
        <button type="button" onClick={async () => { await signOut(); navigate('/login') }}
          className="flex min-h-[42px] w-full items-center gap-3 rounded-xl px-3 text-sm font-medium text-[#C3D2EA] hover:bg-white/5 hover:text-white">
          <LogOut className="h-[18px] w-[18px]" aria-hidden />Logout
        </button>
      </div>
    </nav>
  )
}

export function AdminLayout() {
  const [open, setOpen] = useState(false)
  const { pathname } = useLocation()
  const profile = useProfile().data
  const isSuper = useIsSuperAdmin().data === true
  useEffect(() => { setOpen(false) }, [pathname])
  return (
    <div className="flex min-h-screen bg-surface">
      <aside className="sticky top-0 hidden h-screen w-64 shrink-0 lg:block"><Sidebar /></aside>
      {open && (
        <div className="fixed inset-0 z-40 lg:hidden" role="dialog" aria-modal="true" aria-label="Menu">
          <button className="absolute inset-0 bg-navy/50" aria-label="Close menu" onClick={() => setOpen(false)} />
          <div className="absolute inset-y-0 left-0 w-72 max-w-[85vw]"><Sidebar onNavigate={() => setOpen(false)} /></div>
        </div>
      )}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex items-center gap-3 border-b border-line bg-white/90 px-4 py-3 backdrop-blur sm:px-6">
          <button type="button" className="grid h-11 w-11 place-items-center rounded-xl border border-line lg:hidden" aria-label="Open menu" onClick={() => setOpen(true)}><Menu className="h-5 w-5" /></button>
          <span className="rounded-full bg-navy px-3 py-1 text-xs font-bold text-white">{isSuper ? 'Super admin' : 'Admin'}</span>
          <div className="flex-1" />
          <span className="flex items-center gap-3">
            <span className="grid h-10 w-10 place-items-center rounded-full bg-brand text-sm font-bold text-white">{initials(profile?.full_name ?? '')}</span>
            <span className="hidden text-sm leading-tight sm:block"><span className="block font-semibold">{profile?.full_name || 'Administrator'}</span><span className="text-ink-muted">{profile?.email}</span></span>
          </span>
        </header>
        <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6 lg:py-8"><Outlet /></main>
      </div>
    </div>
  )
}
