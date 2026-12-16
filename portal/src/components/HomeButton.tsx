import { Home } from 'lucide-react'
import { cn } from '@/lib/utils'

/** Goes back to the public website's home page from anywhere in the portal (a full page load: the website is not part of the app). */
export function HomeButton({ className, label = 'Home' }: { className?: string; label?: string }) {
  return (
    <a href="/" className={cn('inline-flex h-11 items-center gap-2 rounded-xl border border-line bg-white px-3 text-sm font-semibold text-navy hover:bg-surface', className)}>
      <Home className="h-[18px] w-[18px]" aria-hidden />
      <span>{label}</span>
    </a>
  )
}
