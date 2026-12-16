import type { ReactNode } from 'react'
import { HomeButton } from '@/components/HomeButton'
import { CheckCircle2 } from 'lucide-react'

export function AuthShell({ children }: { children: ReactNode }) {
  return (
    <div className="grid min-h-screen lg:grid-cols-2">
      <aside className="relative hidden flex-col justify-between overflow-hidden bg-[linear-gradient(150deg,#001D57,#0A4FA3_60%,#0875D1)] p-12 text-white lg:flex">
        <a href="/" className="flex items-center gap-3">
          <span className="rounded-xl bg-white p-1.5"><img src="/logo.png" alt="LifeChanger Tutors" className="h-10 w-auto" /></span>
          <span className="font-display text-lg font-extrabold">LifeChanger Tutors</span>
        </a>
        <div className="max-w-md space-y-5">
          <h1 className="font-display text-4xl font-extrabold leading-tight">Quality Education Without Boundaries.</h1>
          <p className="text-lg text-[#D6E4F5]">One account for your courses, subscriptions, CBT practice, tutor bookings and results.</p>
          <ul className="space-y-3 text-[15px]">
            {['Primary 1 to University', 'WAEC, NECO and JAMB CBT practice', 'Verified online and in-person tutors'].map((t) => (
              <li key={t} className="flex items-center gap-3"><CheckCircle2 className="h-5 w-5 text-leaf" aria-hidden />{t}</li>
            ))}
          </ul>
        </div>
        <p className="text-sm text-[#A9BEDF]">Need help? 08061285313 · admin@lifechangertutors.com</p>
      </aside>
      <main className="flex items-center justify-center bg-white px-5 py-12">
        <div className="w-full max-w-md">
          <HomeButton label="Back to home" className="mb-6" />
          <a href="/" className="mb-8 flex items-center gap-3 lg:hidden">
            <img src="/logo.png" alt="LifeChanger Tutors" className="h-10 w-auto" />
            <span className="font-display text-lg font-extrabold text-navy">LifeChanger Tutors</span>
          </a>
          {children}
        </div>
      </main>
    </div>
  )
}
