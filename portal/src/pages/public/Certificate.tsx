import { useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Award, BadgeCheck, Download, ShieldAlert, Search } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { PublicShell } from '@/components/PublicShell'
import { Button } from '@/components/ui/button'
import { Field, Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'

type Cert = { certificate_code: string; student_name: string; course_title: string; class_name: string | null; issued_at: string; revoked: boolean }

const longDate = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Africa/Lagos' })
const cleanCode = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, '')

function useCertificate(code: string) {
  return useQuery({
    queryKey: ['verify-certificate', code], enabled: code.length >= 6, staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('verify_certificate', { _code: code })
      if (error) throw new Error(error.message)
      return ((data ?? []) as Cert[])[0] ?? null
    },
  })
}

/** The certificate itself: A4 landscape. Sizes are in container units so it looks the same on a phone, a laptop and paper. */
function CertificateSheet({ c }: { c: Cert }) {
  const site = typeof window !== 'undefined' ? window.location.host : 'lifechangertutors.com'
  return (
    <div className="cert-sheet relative mx-auto w-full overflow-hidden bg-white text-navy shadow-[0_30px_60px_-30px_rgba(0,29,87,.45)]"
      style={{ aspectRatio: '297 / 210', containerType: 'inline-size' }}>
      {/* frame and corner accents */}
      <div className="absolute" style={{ inset: '2.2cqw', border: '0.35cqw solid #001D57', borderRadius: '1cqw' }} />
      <div className="absolute" style={{ inset: '3cqw', border: '0.12cqw solid #0875D1', borderRadius: '0.7cqw' }} />
      <div className="absolute -left-[8cqw] -top-[8cqw] rounded-full" style={{ width: '22cqw', height: '22cqw', background: 'radial-gradient(circle, rgba(96,192,0,.35), transparent 65%)' }} />
      <div className="absolute -bottom-[10cqw] -right-[8cqw] rounded-full" style={{ width: '28cqw', height: '28cqw', background: 'radial-gradient(circle, rgba(8,117,209,.30), transparent 65%)' }} />
      <div className="absolute left-0 right-0 top-0" style={{ height: '1.1cqw', background: 'linear-gradient(90deg,#0875D1,#60C000)' }} />
      <div className="absolute bottom-0 left-0 right-0" style={{ height: '1.1cqw', background: 'linear-gradient(90deg,#60C000,#0875D1)' }} />

      <div className="relative flex h-full flex-col items-center text-center" style={{ padding: '5.5cqw 9cqw 4.6cqw' }}>
        <img src="/logo.png" alt="LifeChanger Tutors" style={{ height: '7.2cqw', width: 'auto' }} />
        <p className="font-semibold uppercase" style={{ marginTop: '1.6cqw', fontSize: '1.25cqw', letterSpacing: '0.45cqw', color: '#3A7D00' }}>LifeChanger Online Academy</p>
        <h1 className="font-display font-extrabold" style={{ marginTop: '0.8cqw', fontSize: '4.4cqw', lineHeight: 1.05, letterSpacing: '-0.08cqw' }}>Certificate of Completion</h1>
        <p style={{ marginTop: '2cqw', fontSize: '1.6cqw', color: '#4A5B7A' }}>This is to certify that</p>
        <p className="font-display font-extrabold" style={{ marginTop: '0.8cqw', fontSize: '4.6cqw', lineHeight: 1.1, color: '#0875D1' }}>{c.student_name}</p>
        <div style={{ width: '34cqw', height: '0.18cqw', background: 'linear-gradient(90deg,transparent,#60C000,transparent)', marginTop: '0.8cqw' }} />
        <p style={{ marginTop: '1.6cqw', fontSize: '1.6cqw', color: '#4A5B7A' }}>has successfully completed the course</p>
        <p className="font-display font-bold" style={{ marginTop: '0.6cqw', fontSize: '2.8cqw', lineHeight: 1.15 }}>{c.course_title}</p>
        {c.class_name && <p style={{ marginTop: '0.5cqw', fontSize: '1.4cqw', color: '#4A5B7A' }}>{c.class_name}</p>}

        <div className="mt-auto grid w-full grid-cols-3 items-end" style={{ gap: '3cqw', fontSize: '1.2cqw' }}>
          <div className="text-left">
            <p className="font-bold" style={{ fontSize: '1.45cqw' }}>{longDate(c.issued_at)}</p>
            <div style={{ height: '0.12cqw', background: '#001D57', margin: '0.5cqw 0' }} />
            <p style={{ color: '#4A5B7A' }}>Date issued</p>
          </div>
          <div className="flex flex-col items-center">
            <div className="grid place-items-center rounded-full" style={{ width: '8.5cqw', height: '8.5cqw', background: 'radial-gradient(circle at 35% 30%, #8BE03A, #60C000 45%, #3A7D00)', boxShadow: '0 0 0 0.5cqw #fff, 0 0 0 0.75cqw #60C000' }}>
              <Award style={{ width: '4.4cqw', height: '4.4cqw', color: '#fff' }} />
            </div>
          </div>
          <div className="text-right">
            <p className="font-bold" style={{ fontSize: '1.45cqw' }}>The Director</p>
            <div style={{ height: '0.12cqw', background: '#001D57', margin: '0.5cqw 0' }} />
            <p style={{ color: '#4A5B7A' }}>LifeChanger Online Academy, Jos</p>
          </div>
        </div>
        <p style={{ marginTop: '2cqw', fontSize: '1.05cqw', color: '#4A5B7A' }}>
          Certificate ID <b className="font-mono" style={{ color: '#001D57' }}>{c.certificate_code}</b> · Check it at <b style={{ color: '#001D57' }}>{site}/verify</b>
        </p>
        <p style={{ marginTop: '0.4cqw', fontSize: '0.9cqw', color: '#7A889E' }}>Confirms completion of a LifeChanger Tutors course. It is not a WAEC, NECO, JAMB or other examination-body certificate.</p>
      </div>
      {c.revoked && (
        <div className="absolute inset-0 grid place-items-center" style={{ background: 'rgba(255,255,255,.55)' }}>
          <span className="font-display font-extrabold uppercase text-red-600" style={{ fontSize: '9cqw', transform: 'rotate(-18deg)', border: '0.6cqw solid currentColor', padding: '0 3cqw', borderRadius: '1.5cqw' }}>Revoked</span>
        </div>
      )}
    </div>
  )
}

const printCss = `@media print{
  @page{size:A4 landscape;margin:0}
  html,body{background:#fff!important}
  body *{visibility:hidden}
  .cert-print,.cert-print *{visibility:visible}
  .cert-print{position:fixed;inset:0;width:297mm;height:210mm}
  .cert-print .cert-sheet{width:297mm!important;box-shadow:none!important}
  *{-webkit-print-color-adjust:exact;print-color-adjust:exact}
}`

export default function CertificatePage() {
  const { code = '' } = useParams()
  const c = cleanCode(code)
  const q = useCertificate(c)
  return (
    <PublicShell>
      <style>{printCss}</style>
      {q.isLoading ? <Skeleton className="mx-auto aspect-[297/210] w-full max-w-5xl" /> : !q.data ? (
        <NotFound code={c} />
      ) : (
        <div className="mx-auto max-w-5xl">
          <div className={`mb-5 flex flex-wrap items-center gap-3 rounded-2xl px-4 py-3 ${q.data.revoked ? 'bg-red-50 text-red-800' : 'bg-leaf-50 text-leaf-800'}`}>
            {q.data.revoked ? <ShieldAlert className="h-6 w-6 shrink-0" /> : <BadgeCheck className="h-6 w-6 shrink-0" />}
            <p className="flex-1 text-sm">
              {q.data.revoked
                ? <>This certificate has been <b>revoked</b> by LifeChanger Online Academy and is no longer valid.</>
                : <><b>Genuine certificate.</b> Issued by LifeChanger Online Academy to {q.data.student_name} on {longDate(q.data.issued_at)}.</>}
            </p>
            {!q.data.revoked && <Button onClick={() => window.print()}><Download className="h-4 w-4" />Download PDF</Button>}
          </div>
          <div className="cert-print"><CertificateSheet c={q.data} /></div>
          {!q.data.revoked && <p className="mt-4 text-center text-sm text-ink-muted">Tap <b>Download PDF</b>, then choose <b>Save as PDF</b> as the printer. On an iPhone, use Share → Print, then Share again to save.</p>}
        </div>
      )}
    </PublicShell>
  )
}

function NotFound({ code }: { code: string }) {
  return (
    <div className="mx-auto max-w-lg text-center">
      <span className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-red-50 text-red-600"><ShieldAlert className="h-7 w-7" /></span>
      <h1 className="mt-4 font-display text-2xl font-extrabold text-navy">No certificate found</h1>
      <p className="mt-2 text-ink-muted">There is no LifeChanger Tutors certificate with the ID <b className="font-mono text-navy">{code || '—'}</b>. Check the ID and try again.</p>
      <Link to="/verify" className="mt-5 inline-block font-semibold text-brand hover:underline">Check another certificate</Link>
    </div>
  )
}

export function VerifyPage() {
  const navigate = useNavigate()
  const [code, setCode] = useState('')
  const submit = (e: FormEvent) => { e.preventDefault(); const c = cleanCode(code); if (c) navigate(`/certificate/${c}`) }
  return (
    <PublicShell>
      <div className="mx-auto max-w-lg rounded-3xl border border-line bg-white p-6 shadow-sm sm:p-8">
        <span className="grid h-14 w-14 place-items-center rounded-2xl bg-brand-50 text-brand"><BadgeCheck className="h-7 w-7" /></span>
        <h1 className="mt-4 font-display text-2xl font-extrabold text-navy">Check a certificate</h1>
        <p className="mt-2 text-ink-muted">Enter the certificate ID printed at the bottom of a LifeChanger Tutors certificate to confirm it is genuine.</p>
        <form onSubmit={submit} className="mt-6 space-y-4">
          <Field label="Certificate ID"><Input required autoCapitalize="characters" spellCheck={false} placeholder="e.g. 3299DE95F2" className="font-mono uppercase" value={code} onChange={(e) => setCode(e.target.value)} /></Field>
          <Button type="submit" size="lg" className="w-full"><Search className="h-4 w-4" />Check certificate</Button>
        </form>
      </div>
    </PublicShell>
  )
}
