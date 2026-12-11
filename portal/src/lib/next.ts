/** A safe in-app path from ?next= (no other sites, no protocol-relative URLs). */
export function safeNext(v: string | null | undefined) {
  return v && v.startsWith('/') && !v.startsWith('//') && !v.startsWith('/\\') ? v : null
}
