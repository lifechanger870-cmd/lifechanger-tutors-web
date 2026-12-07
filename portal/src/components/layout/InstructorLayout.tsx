import { Bell, BookOpen, LayoutDashboard, MonitorPlay, Users } from 'lucide-react'
import { StaffLayout, type StaffNavItem } from './StaffLayout'

const NAV: StaffNavItem[] = [
  { to: '/instructor', label: 'Overview', icon: LayoutDashboard, end: true },
  { to: '/instructor/courses', label: 'My Courses', icon: BookOpen },
  { to: '/instructor/cbt', label: 'CBT Tests', icon: MonitorPlay },
  { to: '/instructor/students', label: 'My Students', icon: Users },
  { to: '/instructor/notifications', label: 'Notifications', icon: Bell },
]

export function InstructorLayout() {
  return <StaffLayout portal={{ base: '/instructor', isAdmin: false }} title="Instructor" badge="Instructor" nav={NAV} />
}
