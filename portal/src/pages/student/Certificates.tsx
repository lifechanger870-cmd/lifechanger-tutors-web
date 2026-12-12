import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Award, Copy, Download } from 'lucide-react'
import { buttonClass } from '@/components/ui/button'
import { toast } from 'sonner'
import { useCertificates } from '@/hooks/queries'
import { Card } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { EmptyState, ErrorState, PageHeader } from '@/components/States'
import { formatDate } from '@/lib/utils'

export default function Certificates() {
  const q = useCertificates()
  const [copied, setCopied] = useState<string | null>(null)
  if (q.error) return <ErrorState error={q.error} onRetry={() => q.refetch()} />
  const copy = async (code: string) => {
    try { await navigator.clipboard.writeText(code); setCopied(code); toast.success('Certificate ID copied') } catch { toast.error('Copy failed — select the ID and copy it manually.') }
  }
  return (
    <div>
      <PageHeader title="Certificates" subtitle="Course-completion certificates from LifeChanger Online Academy." />
      {q.isLoading ? <Skeleton className="h-48" /> : (q.data ?? []).length === 0 ? (
        <EmptyState icon={Award} title="No certificates yet" body="Finish every lesson and required assessment in a course to earn its certificate." />
      ) : (
        <div className="grid gap-5 md:grid-cols-2">
          {q.data!.map((c) => (
            <Card key={c.id} className="relative overflow-hidden p-6">
              <div className="absolute inset-x-0 top-0 h-1.5 bg-[linear-gradient(90deg,#0875D1,#60C000)]" />
              <div className="flex items-start gap-4">
                <img src="/logo.png" alt="" className="h-14 w-auto" />
                <div className="flex-1">
                  <p className="text-xs font-semibold uppercase tracking-wide text-leaf-700">Certificate of completion</p>
                  <h2 className="mt-1 font-display text-xl font-bold">{c.course_title}</h2>
                  <p className="text-sm text-ink-muted">Awarded to {c.student_name} · {formatDate(c.issued_at)}</p>
                </div>
              </div>
              <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-surface px-4 py-3">
                <span className="text-sm">Certificate ID <b className="font-mono">{c.certificate_code}</b></span>
                <div className="flex flex-wrap gap-2">
                  <Button variant="outline" size="sm" onClick={() => copy(c.certificate_code)}><Copy className="h-4 w-4" />{copied === c.certificate_code ? 'Copied' : 'Copy ID'}</Button>
                  <Link to={`/certificate/${c.certificate_code}`} className={buttonClass('primary', 'sm')}><Download className="h-4 w-4" />View &amp; download</Link>
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}
      <p className="mt-6 text-sm text-ink-muted">These confirm completion of a LifeChanger Tutors course. They are not WAEC, NECO, JAMB or other examination-body certificates. Anyone can check a certificate is genuine by entering its ID at <Link to="/verify" className="font-semibold text-brand hover:underline">/verify</Link>.</p>
    </div>
  )
}
