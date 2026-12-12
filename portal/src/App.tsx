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
import { AdminLayout } from '@/components/layout/AdminLayout'
import AdminOverview from '@/pages/admin/Overview'
import AdminStudents from '@/pages/admin/Students'
import AdminStudentDetail from '@/pages/admin/StudentDetail'
import AdminPayments from '@/pages/admin/Payments'
import AdminCourses from '@/pages/admin/Courses'
import AdminCourseEditor from '@/pages/admin/CourseEditor'
import { CbtEditor as AdminCbtEditor, CbtList as AdminCbtList } from '@/pages/admin/Cbt'
import AdminPlans from '@/pages/admin/Plans'
import AdminActivity from '@/pages/admin/Activity'
import AdminTeam from '@/pages/admin/Team'
import Soon from '@/pages/admin/Soon'
import { InstructorLayout } from '@/components/layout/InstructorLayout'
import InstructorOverview from '@/pages/instructor/Overview'
import InstructorCourses from '@/pages/instructor/Courses'
import CourseWorkspace from '@/pages/instructor/CourseWorkspace'
import InstructorStudents from '@/pages/instructor/Students'
import FindTutor from '@/pages/student/FindTutor'
import PaymentResult from '@/pages/student/PaymentResult'
import TutorPublicProfile from '@/pages/student/TutorProfile'
import { TutorDetail as AdminTutorDetail, TutorsList as AdminTutors } from '@/pages/admin/Tutors'
import { ApplicationDetail as AdminApplicationDetail, ApplicationsList as AdminApplications } from '@/pages/admin/Applications'
import ApplyTutor from '@/pages/public/ApplyTutor'
import CertificatePage, { VerifyPage } from '@/pages/public/Certificate'
import { PublicShell } from '@/components/PublicShell'
import { ChangePasswordGate } from '@/components/ChangePasswordGate'
import AdminTutorBookings from '@/pages/admin/TutorBookings'
import AdminPayouts from '@/pages/admin/Payouts'
import AdminSettings from '@/pages/admin/Settings'
import { TutorLayout } from '@/components/layout/TutorLayout'
import { TutorGate } from '@/pages/tutor/Gate'
import TutorOverview from '@/pages/tutor/Overview'
import { Requests as TutorRequests, Reviews as TutorReviews, Sessions as TutorSessions } from '@/pages/tutor/Sessions'
import TutorAvailability from '@/pages/tutor/Availability'
import { Earnings as TutorEarnings, TutorProfile as TutorOwnProfile } from '@/pages/tutor/Profile'

function FullScreenLoader() {
  return <div className="grid min-h-screen place-items-center bg-surface"><Loader2 className="h-8 w-8 animate-spin text-brand" aria-label="Loading" /></div>
}

function RequireStudent({ children }: { children: ReactNode }) {
  const { user, roles, loading } = useAuth()
  const location = useLocation()
  if (loading) return <FullScreenLoader />
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname }} />
  if (!roles.includes('student')) {
    if (roles.includes('admin')) return <Navigate to="/admin" replace />
    if (roles.includes('instructor')) return <Navigate to="/instructor" replace />
    if (roles.includes('tutor') || wantsToTeach(user)) return <Navigate to="/tutor" replace />
  }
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

const wantsToTeach = (user: { user_metadata?: Record<string, unknown> } | null) => user?.user_metadata?.role === 'tutor'

function HomeRedirect() {
  const { user, roles, loading } = useAuth()
  if (loading) return <FullScreenLoader />
  return <Navigate replace to={roles.includes('admin') ? '/admin' : roles.includes('instructor') ? '/instructor'
    : roles.includes('tutor') || (wantsToTeach(user) && !roles.includes('student')) ? '/tutor' : '/student'} />
}

function RequireAdmin({ children }: { children: ReactNode }) {
  const { user, roles, loading, signOut } = useAuth()
  const location = useLocation()
  if (loading) return <FullScreenLoader />
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname }} />
  if (!roles.includes('admin')) {
    return (
      <div className="grid min-h-screen place-items-center bg-surface p-6 text-center">
        <div className="max-w-md space-y-3">
          <h1 className="font-display text-2xl font-bold text-navy">Administrators only</h1>
          <p className="text-ink-muted">You’re signed in as <b className="text-navy">{user.email}</b>, which doesn’t have admin access. Ask the academy’s super admin to make this account an admin, or sign in with the admin account.</p>
          <div className="flex justify-center gap-5">
            <button type="button" className="font-semibold text-brand hover:underline" onClick={async () => { await signOut(); window.location.assign('/login') }}>Sign in with another account</button>
            <a href="/student" className="font-semibold text-brand hover:underline">Student dashboard</a>
          </div>
        </div>
      </div>
    )
  }
  return <>{children}</>
}

function RequireInstructor({ children }: { children: ReactNode }) {
  const { user, roles, loading } = useAuth()
  const location = useLocation()
  if (loading) return <FullScreenLoader />
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname }} />
  if (!roles.includes('instructor')) {
    return (
      <div className="grid min-h-screen place-items-center bg-surface p-6 text-center">
        <div className="max-w-md space-y-3">
          <h1 className="font-display text-2xl font-bold text-navy">Instructors only</h1>
          <p className="text-ink-muted">You’re signed in as <b className="text-navy">{user.email}</b>, which isn’t an instructor on any course yet. The academy’s admin adds instructors from a course’s page.</p>
          <a href={roles.includes('admin') ? '/admin' : '/student'} className="inline-block font-semibold text-brand hover:underline">Go to your dashboard</a>
        </div>
      </div>
    )
  }
  return <>{children}</>
}

function RequireSignIn({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth()
  const location = useLocation()
  if (loading) return <FullScreenLoader />
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname }} />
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
    <ChangePasswordGate>
    <Routes>
      <Route path="/apply-tutor" element={<ApplyTutor />} />
      <Route path="/verify" element={<VerifyPage />} />
      <Route path="/verify/:code" element={<CertificatePage />} />
      <Route path="/certificate/:code" element={<CertificatePage />} />
      <Route path="/tutors" element={<PublicShell><FindTutor base="/tutors" /></PublicShell>} />
      <Route path="/tutors/:id" element={<PublicShell><TutorPublicProfile publicView /></PublicShell>} />
      <Route path="/" element={<HomeRedirect />} />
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
        <Route path="find-tutor" element={<FindTutor />} />
        <Route path="payment" element={<PaymentResult />} />
        <Route path="tutors/:id" element={<TutorPublicProfile />} />
        <Route path="bookings" element={<Bookings />} />
        <Route path="certificates" element={<Certificates />} />
        <Route path="payments" element={<Payments />} />
        <Route path="notifications" element={<Notifications />} />
        <Route path="profile" element={<Profile />} />
        <Route path="settings" element={<Profile settings />} />
      </Route>
      <Route path="/admin" element={<RequireAdmin><AdminLayout /></RequireAdmin>}>
        <Route index element={<AdminOverview />} />
        <Route path="students" element={<AdminStudents />} />
        <Route path="students/:id" element={<AdminStudentDetail />} />
        <Route path="payments" element={<AdminPayments />} />
        <Route path="courses" element={<AdminCourses />} />
        <Route path="courses/:id" element={<AdminCourseEditor />} />
        <Route path="cbt" element={<AdminCbtList />} />
        <Route path="cbt/:id" element={<AdminCbtEditor />} />
        <Route path="plans" element={<AdminPlans />} />
        <Route path="team" element={<AdminTeam />} />
        <Route path="activity" element={<AdminActivity />} />
        <Route path="tutors" element={<AdminTutors />} />
        <Route path="tutors/applications" element={<AdminApplications />} />
        <Route path="tutors/applications/:id" element={<AdminApplicationDetail />} />
        <Route path="tutors/:id" element={<AdminTutorDetail />} />
        <Route path="bookings" element={<AdminTutorBookings />} />
        <Route path="payouts" element={<AdminPayouts />} />
        <Route path="website" element={<Soon title="Website Content" body="Editing the homepage text, testimonials and FAQs from here is planned for a later phase. For now, changes are made in the website code." />} />
        <Route path="settings" element={<AdminSettings />} />
        <Route path="*" element={<Navigate to="/admin" replace />} />
      </Route>
      <Route path="/instructor" element={<RequireInstructor><InstructorLayout /></RequireInstructor>}>
        <Route index element={<InstructorOverview />} />
        <Route path="courses" element={<InstructorCourses />} />
        <Route path="courses/:id" element={<CourseWorkspace />} />
        <Route path="cbt" element={<AdminCbtList />} />
        <Route path="cbt/:id" element={<AdminCbtEditor />} />
        <Route path="students" element={<InstructorStudents />} />
        <Route path="notifications" element={<Notifications />} />
        <Route path="*" element={<Navigate to="/instructor" replace />} />
      </Route>
      <Route path="/tutor" element={<RequireSignIn><TutorGate><TutorLayout /></TutorGate></RequireSignIn>}>
        <Route index element={<TutorOverview />} />
        <Route path="requests" element={<TutorRequests />} />
        <Route path="sessions" element={<TutorSessions />} />
        <Route path="availability" element={<TutorAvailability />} />
        <Route path="profile" element={<TutorOwnProfile />} />
        <Route path="reviews" element={<TutorReviews />} />
        <Route path="earnings" element={<TutorEarnings />} />
        <Route path="notifications" element={<Notifications />} />
        <Route path="*" element={<Navigate to="/tutor" replace />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
    </ChangePasswordGate>
  )
}
