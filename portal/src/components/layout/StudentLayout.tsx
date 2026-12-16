import { useEffect, useState } from 'react'
import { HomeButton } from '@/components/HomeButton'
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import {
  Award, Bell, BookOpen, CalendarClock, ClipboardList, CreditCard, FileText, LayoutDashboard, LogOut,
  Menu, MonitorPlay, Search, Settings, ShieldCheck, Presentation, BookUser, Trophy, User, UserSearch, Wallet, X,
} from 'lucide-react'
import { useAuth } from '@/hooks/useAuth'
import { useNotifications, useProfile } from '@/hooks/queries'
import { cn, initials } from '@/lib/utils'

const NAV = [
  { to: '/student', label: 'Overview', icon: LayoutDashboard, end: true },
  { to: '/student/courses', label: 'My Courses', icon: BookOpen },
  { to: '/student/browse', label: 'Browse Courses', icon: Search },
  { to: '/student/subscriptions', label: 'My Subscriptions', icon: Wallet },
  { to: '/student/materials', label: 'Learning Materials', icon: FileText },
  { to: '/student/cbt', label: 'CBT Practice', icon: MonitorPlay },
  { to: '/student/assignments', label: 'Assignments', icon: ClipboardList },
  { to: '/student/results', label: 'My Results', icon: Trophy },
  { to: '/student/find-tutor', label: 'Find a Tutor', icon: UserSearch },
  { to: '/student/bookings', label: 'My Tutor Bookings', icon: CalendarClock },
  { to: '/student/certificates', label: 'Certificates', icon: Award },
  { to: '/student/payments', label: 'Payments', icon: CreditCard },
  { to: '/student/notifications', label: 'Notifications', icon: Bell },
  { to: '/student/profile', label: 'My Profile', icon: User },
  { to: '/student/settings', label: 'Settings', icon: Settings },
]

function Sidebar({ onNavigate }: { onNavigate?: () => void }) {
  const { signOut, roles } = useAuth()
  const navigate = useNavigate()
  const unread = useNotifications().data?.filter((n) => !n.read_at).length ?? 0
  return (
    <nav aria-label="Student portal" className="flex h-full flex-col gap-1 overflow-y-auto bg-navy px-3 py-5">
      <Link to="/student" onClick={onNavigate} className="mb-5 flex items-center gap-3 px-2">
        <span className="rounded-xl bg-white p-1"><img src="/logo.png" alt="LifeChanger Tutors" className="h-9 w-auto" /></span>
        <span className="font-display text-[15px] font-extrabold leading-tight text-white">LifeChanger<br />Tutors</span>
      </Link>
      {NAV.map(({ to, label, icon: Icon, end }) => (
        <NavLink
          key={to}
          to={to}
          end={end}
          onClick={onNavigate}
          className={({ isActive }) => cn(
            'flex min-h-[42px] items-center gap-3 rounded-xl px-3 text-sm font-medium transition-colors',
            isActive ? 'bg-leaf/15 text-white shadow-[inset_3px_0_0_#60C000]' : 'text-[#C3D2EA] hover:bg-white/5 hover:text-white',
          )}
        >
          <Icon className="h-[18px] w-[18px] shrink-0" aria-hidden />
          <span className="flex-1">{label}</span>
          {label === 'Notifications' && unread > 0 && (
            <span className="rounded-full bg-leaf px-2 text-[11px] font-bold text-navy">{unread}</span>
          )}
        </NavLink>
      ))}
      {roles.includes('admin') && (
        <Link to="/admin" onClick={onNavigate} className="mt-2 flex min-h-[42px] items-center gap-3 rounded-xl px-3 text-sm font-semibold text-[#9BE04A] hover:bg-white/5">
          <ShieldCheck className="h-[18px] w-[18px]" aria-hidden /> Admin dashboard
        </Link>
      )}
      {roles.includes('tutor') && (
        <Link to="/tutor" onClick={onNavigate} className="mt-2 flex min-h-[42px] items-center gap-3 rounded-xl px-3 text-sm font-semibold text-[#9BE04A] hover:bg-white/5">
          <BookUser className="h-[18px] w-[18px]" aria-hidden /> Tutor dashboard
        </Link>
      )}
      {roles.includes('instructor') && (
        <Link to="/instructor" onClick={onNavigate} className="flex min-h-[42px] items-center gap-3 rounded-xl px-3 text-sm font-semibold text-[#9BE04A] hover:bg-white/5">
          <Presentation className="h-[18px] w-[18px]" aria-hidden /> Instructor dashboard
        </Link>
      )}
      <button
        type="button"
        onClick={async () => { await signOut(); navigate('/login') }}
        className="mt-2 flex min-h-[42px] items-center gap-3 rounded-xl px-3 text-sm font-medium text-[#C3D2EA] hover:bg-white/5 hover:text-white"
      >
        <LogOut className="h-[18px] w-[18px]" aria-hidden /> Logout
      </button>
    </nav>
  )
}

export function StudentLayout() {
  const [open, setOpen] = useState(false)
  const { pathname } = useLocation()
  const profile = useProfile().data
  const unread = useNotifications().data?.filter((n) => !n.read_at).length ?? 0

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
          <button type="button" className="grid h-11 w-11 place-items-center rounded-xl border border-line lg:hidden" aria-label="Open menu" onClick={() => setOpen(true)}>
            {open ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
          <HomeButton />
          <div className="flex-1" />
          <Link to="/student/notifications" className="relative grid h-11 w-11 place-items-center rounded-xl border border-line text-navy hover:bg-surface"
            aria-label={unread ? `Notifications, ${unread} unread` : 'Notifications'}>
            <Bell className="h-5 w-5" aria-hidden />
            {unread > 0 && <span className="absolute right-2.5 top-2.5 h-2.5 w-2.5 rounded-full border-2 border-white bg-leaf" />}
          </Link>
          <Link to="/student/profile" className="flex items-center gap-3 rounded-xl px-2 py-1 hover:bg-surface">
            {profile?.avatar_url
              ? <img src={profile.avatar_url} alt="" className="h-10 w-10 rounded-full object-cover" />
              : <span className="grid h-10 w-10 place-items-center rounded-full bg-brand text-sm font-bold text-white">{initials(profile?.full_name ?? '')}</span>}
            <span className="hidden text-left text-sm leading-tight sm:block">
              <span className="block font-semibold text-navy">{profile?.full_name || 'Student'}</span>
              <span className="text-ink-muted">{profile?.class_name || profile?.education_level || 'Set your class'}</span>
            </span>
          </Link>
        </header>
        <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6 lg:py-8">
          <Outlet />
        </main>
      </div>
    </div>
  )
}
