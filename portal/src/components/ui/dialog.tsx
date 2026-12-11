import { useEffect, useRef, type ReactNode, type TextareaHTMLAttributes } from 'react'
import { X } from 'lucide-react'

/** Accessible modal: focus moves in, Escape and the backdrop close it, focus returns on close. */
export function Dialog({ open, onClose, title, children, wide }: { open: boolean; onClose: () => void; title: string; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDivElement>(null)
  // keep the latest onClose without re-running the focus effect on every render
  // (pages pass a new function each render, which used to steal focus after every key press)
  const closeRef = useRef(onClose)
  closeRef.current = onClose
  useEffect(() => {
    if (!open) return
    const prev = document.activeElement as HTMLElement | null
    const first = ref.current?.querySelector<HTMLElement>('form input:not([type=hidden]), form select, form textarea, input:not([type=hidden]), select, textarea')
      ?? ref.current?.querySelector<HTMLElement>('[data-dialog-body] button')
    first?.focus()
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') closeRef.current() }
    window.addEventListener('keydown', onKey)
    return () => { window.removeEventListener('keydown', onKey); prev?.focus() }
  }, [open])
  if (!open) return null
  return (
    <div className="fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-navy/50 p-4" role="dialog" aria-modal="true" aria-label={title}
      onMouseDown={(e) => { if (e.target === e.currentTarget) closeRef.current() }}>
      <div ref={ref} className={`w-full ${wide ? 'max-w-3xl' : 'max-w-lg'} rounded-3xl bg-white p-6 shadow-2xl`}>
        <div className="mb-4 flex items-start justify-between gap-4">
          <h2 className="font-display text-xl font-bold text-navy">{title}</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="grid h-9 w-9 place-items-center rounded-xl hover:bg-surface"><X className="h-5 w-5" /></button>
        </div>
        <div data-dialog-body>{children}</div>
      </div>
    </div>
  )
}

export function Textarea(props: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea {...props} className={`w-full rounded-xl border border-line bg-white px-3.5 py-2.5 text-[15px] text-navy focus:border-leaf focus:outline-none focus:ring-4 focus:ring-leaf/20 ${props.className ?? ''}`} />
}
