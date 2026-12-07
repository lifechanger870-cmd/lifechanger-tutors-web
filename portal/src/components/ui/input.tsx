import { forwardRef, useState, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes } from 'react'
import { Eye, EyeOff } from 'lucide-react'
import { cn } from '@/lib/utils'

const base = 'h-11 w-full rounded-xl border border-line bg-white px-3.5 text-[15px] text-navy placeholder:text-ink-muted/70 focus:border-leaf focus:outline-none focus:ring-4 focus:ring-leaf/20 disabled:bg-surface'

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(({ className, ...p }, ref) => (
  <input ref={ref} className={cn(base, className)} {...p} />
))
Input.displayName = 'Input'

/** Password field with a show/hide button, so people can check what they typed. */
export const PasswordInput = forwardRef<HTMLInputElement, Omit<InputHTMLAttributes<HTMLInputElement>, 'type'>>(({ className, ...p }, ref) => {
  const [visible, setVisible] = useState(false)
  return (
    <span className="relative block">
      <input ref={ref} type={visible ? 'text' : 'password'} autoCapitalize="none" autoCorrect="off" spellCheck={false} className={cn(base, 'pr-12', className)} {...p} />
      <button type="button" onClick={() => setVisible((v) => !v)} aria-label={visible ? 'Hide password' : 'Show password'} aria-pressed={visible}
        title={visible ? 'Hide password' : 'Show password'}
        className="absolute inset-y-0 right-0 grid w-11 place-items-center rounded-r-xl text-ink-muted hover:text-navy focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-leaf/20">
        {visible ? <EyeOff className="h-5 w-5" aria-hidden /> : <Eye className="h-5 w-5" aria-hidden />}
      </button>
    </span>
  )
})
PasswordInput.displayName = 'PasswordInput'

export const Select = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement>>(({ className, ...p }, ref) => (
  <select ref={ref} className={cn(base, 'pr-8', className)} {...p} />
))
Select.displayName = 'Select'

export function Field({ label, hint, error, children }: { label: string; hint?: string; error?: string; children: ReactNode }) {
  return (
    <label className="flex flex-col gap-1.5 text-sm font-semibold text-ink-muted">
      {label}
      {children}
      {error ? <span className="text-xs font-medium text-red-600">{error}</span> : hint ? <span className="text-xs font-normal">{hint}</span> : null}
    </label>
  )
}
