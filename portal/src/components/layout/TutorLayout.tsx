import { Bell, CalendarClock, Clock, Inbox, LayoutDashboard, Star, UserCircle, Wallet } from 'lucide-react'
import { StaffLayout, type StaffNavItem } from './StaffLayout'

const NAV: StaffNavItem[] = [
  { to: '/tutor', label: 'Overview', icon: LayoutDashboard, end: true },
  { to: '/tutor/requests', label: 'Booking Requests', icon: Inbox },
  { to: '/tutor/sessions', label: 'My Sessions', icon: CalendarClock },
  { to: '/tutor/availability', label: 'My Availability', icon: Clock },
  { to: '/tutor/profile', label: 'Profile & Subjects', icon: UserCircle },
  { to: '/tutor/reviews', label: 'Student Reviews', icon: Star },
  { to: '/tutor/earnings', label: 'Earnings & Payouts', icon: Wallet },
  { to: '/tutor/notifications', label: 'Notifications', icon: Bell },
]

export function TutorLayout() {
  return <StaffLayout portal={{ base: '/tutor', isAdmin: false }} title="Tutor" badge="Tutor" nav={NAV} />
}
