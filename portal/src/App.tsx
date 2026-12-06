import { Navigate, Route, Routes, useLocation } from 'react-router-dom'
import type { ReactNode } from 'react'
import { Loader2 } from 'lucide-react'
import { useAuth } from '@/hooks/useAuth'
import { configProblems, supabaseConfigured } from '@/lib/supabase'
import { StudentLayout } from '@/components/layout/StudentLayout'
import Login from '@/pages/auth/Login'
import Register from '@/pages/auth/Register'
import Overview from '@/pages/student/Overview'
import MyCourses from '@/pages/student/MyCourses'
import BrowseCourses from '@/pages/student/BrowseCourses'
import CoursePlayer from '@/pages/student/CoursePlayer'
import Subscriptions from '@/pages/student/Subscriptions'
import Materials from '@/pages/student/Materials'
import CbtList from '@/pages/student/CbtList'
import CbtExam from '@/pages/student/CbtExam'
import CbtResult from '@/pages/student/CbtResult'
import Results from '@/pages/student/Results'
import Bookings from '@/pages/student/Bookings'
import Payments from '@/pages/student/Payments'
import Notifications from '@/pages/student/Notifications'
import Certificates from '@/pages/student/Certificates'
import Profile from '@/pages/student/Profile'
import ComingSoon from '@/pages/student/ComingSoon'

function FullScreenLoader() {
  return <div className="grid min-h-screen place-items-center bg-surface"><Loader2 className="h-8 w-8 animate-spin text-brand" aria-label="Loading" /></div>
}

function RequireStudent({ children }: { children: ReactNode }) {
  const { user, roles, loading } = useAuth()
  const location = useLocation()
  if (loading) return <FullScreenLoader />
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname }} />
  if (roles.length && !roles.includes('student')) {
    return (
      <div className="grid min-h-screen place-items-center bg-surface p-6 text-center">
        <div className="max-w-md space-y-2">
          <h1 className="font-display text-2xl font-bold text-navy">This area is for students</h1>
          <p className="text-ink-muted">Your account is registered as {roles.join(', ')}. That portal arrives in a later phase.</p>
        </div>
      </div>
    )
  }
  return <>{children}</>
}

function SetupNotice() {
  return (
    <div className="grid min-h-screen place-items-center bg-surface p-6">
      <div className="max-w-lg rounded-2xl border border-line bg-white p-8 shadow-card">
        <h1 className="font-display text-2xl font-bold text-navy">Connect Supabase</h1>
        <p className="mt-2 text-ink-muted">This build was made without its Supabase settings:</p>
        <ul className="mt-3 list-disc space-y-1 pl-5 text-sm font-medium text-red-700">
          {configProblems.map((p) => <li key={p}>{p}</li>)}
        </ul>
        <p className="mt-4 text-sm text-ink-muted">
          In Vercel open this project → Settings → Environment Variables, add both values for Production,
          then Deployments → ⋯ → <b>Redeploy</b>. The values are read when the site is built, so a redeploy is required after any change.
          Locally, put them in <code>.env</code> and restart <code>npm run dev</code>.
        </p>
      </div>
    </div>
  )
}

export default function App() {
  if (!supabaseConfigured) return <SetupNotice />
  return (
    <Routes>
      <Route path="/" element={<Navigate to="/student" replace />} />
      <Route path="/login" element={<Login />} />
      <Route path="/register" element={<Register />} />
      <Route path="/student/cbt/exam/:attemptId" element={<RequireStudent><CbtExam /></RequireStudent>} />
      <Route path="/student" element={<RequireStudent><StudentLayout /></RequireStudent>}>
        <Route index element={<Overview />} />
        <Route path="courses" element={<MyCourses />} />
        <Route path="browse" element={<BrowseCourses />} />
        <Route path="learn/:slug" element={<CoursePlayer />} />
        <Route path="learn/:slug/:lessonId" element={<CoursePlayer />} />
        <Route path="subscriptions" element={<Subscriptions />} />
        <Route path="materials" element={<Materials />} />
        <Route path="cbt" element={<CbtList />} />
        <Route path="cbt/result/:attemptId" element={<CbtResult />} />
        <Route path="assignments" element={<ComingSoon title="Assignments" phase="Phase 5 — Academic assessment" body="Assignment submissions, grades and instructor feedback arrive with the assessment phase." />} />
        <Route path="results" element={<Results />} />
        <Route path="find-tutor" element={<ComingSoon title="Find a Tutor" phase="Phase 3 — Tutor marketplace" body="Search verified tutors, check availability and book hourly sessions from here once the marketplace launches. Until then, book through the website or WhatsApp." showSiteLink />} />
        <Route path="bookings" element={<Bookings />} />
        <Route path="certificates" element={<Certificates />} />
        <Route path="payments" element={<Payments />} />
        <Route path="notifications" element={<Notifications />} />
        <Route path="profile" element={<Profile />} />
        <Route path="settings" element={<Profile settings />} />
      </Route>
      <Route path="*" element={<Navigate to="/student" replace />} />
    </Routes>
  )
}
