import { Construction } from 'lucide-react'
import { Card } from '@/components/ui/card'

export default function Soon({ title, body }: { title: string; body: string }) {
  return (
    <Card className="mx-auto mt-6 max-w-xl p-8 text-center">
      <span className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-brand-50 text-brand"><Construction className="h-7 w-7" aria-hidden /></span>
      <h1 className="mt-4 font-display text-2xl font-extrabold">{title}</h1>
      <p className="mt-2 text-ink-muted">{body}</p>
    </Card>
  )
}
