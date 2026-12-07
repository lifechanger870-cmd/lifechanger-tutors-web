import {
  BarChart3, BookOpen, CalendarClock, CreditCard, Globe, History, LayoutDashboard, MonitorPlay,
  Settings2, ShieldCheck, UserCheck, Users, Wallet,
} from 'lucide-react'
import { useIsSuperAdmin } from '@/hooks/adminQueries'
import { StaffLayout, type StaffNavItem } from './StaffLayout'

const NAV: StaffNavItem[] = [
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

export function AdminLayout() {
  const isSuper = useIsSuperAdmin().data === true
  return <StaffLayout portal={{ base: '/admin', isAdmin: true }} title="Administration" badge={isSuper ? 'Super admin' : 'Admin'} nav={NAV} />
}
