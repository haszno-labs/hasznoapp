// Pure helpers for the „Diagnosztika” window: report formatting + redaction.
// Idea adapted from stablyai/orca (MIT) diagnostics / environment doctor. No electron import.

export interface DiagRow {
  label: string
  value: string
  /** ok = green, warn = amber, bad = red, undefined = neutral */
  level?: 'ok' | 'warn' | 'bad'
}

export interface DiagSection {
  title: string
  rows: DiagRow[]
}

/** Drop userinfo, query and hash from a URL; non-URLs are returned redacted as-is. */
export function stripUrl(u: string): string {
  try {
    const url = new URL(u)
    return `${url.protocol}//${url.host}${url.pathname}`
  } catch {
    return redact(u)
  }
}

/** Mask anything that looks like a secret: bearer tokens, cookies, key=value secrets, JWTs, long hex/base64 blobs. */
export function redact(text: string): string {
  return String(text)
    .replace(/\b(authorization|cookie|set-cookie)\s*[:=]\s*[^\n]*/gi, '$1: [REDACTED]')
    .replace(/\b(bearer|basic)\s+[A-Za-z0-9._~+/=-]{8,}/gi, '$1 [REDACTED]')
    .replace(/\b(token|access_token|refresh_token|api[_-]?key|secret|password|passwd|session|sid)(["']?\s*[:=]\s*["']?)[^\s"'&,;]+/gi, '$1$2[REDACTED]')
    .replace(/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]*/g, '[REDACTED]')
    .replace(/\bhbc_[\w-]{8,}(?:\.[\da-f]{4,})?/g, '[REDACTED]')
    .replace(/\b[A-Fa-f0-9]{40,}\b/g, '[REDACTED]')
    .replace(/(https?:\/\/[^\s"'<>]+?)\?[^\s"'<>]*/g, '$1?[…]')
}

/** Plain-text report, one section per block. Values are redacted. */
export function formatReport(sections: DiagSection[], generatedAt: Date): string {
  const out: string[] = [`Haszno diagnosztika — ${generatedAt.toISOString()}`, '']
  for (const s of sections) {
    out.push(`== ${s.title} ==`)
    for (const r of s.rows) out.push(`${r.label}: ${redact(r.value)}`)
    out.push('')
  }
  return out.join('\n').trimEnd() + '\n'
}

/** haszno-diagnosztika-YYYY-MM-DD.txt (local date). */
export function reportFileName(d: Date): string {
  const p = (n: number): string => String(n).padStart(2, '0')
  return `haszno-diagnosztika-${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}.txt`
}

export function formatBytesMb(kb: number): string {
  return `${Math.round(kb / 1024)} MB`
}

export interface ProbeResult {
  ok: boolean
  status?: number
  ms: number
  error?: string
}

export function describeProbe(p: ProbeResult): DiagRow['level'] {
  if (!p.ok) return 'bad'
  return p.ms > 1500 ? 'warn' : 'ok'
}

export function probeText(p: ProbeResult): string {
  if (p.error) return `nem érhető el (${p.error})`
  return `${p.ok ? 'elérhető' : 'hiba'} — HTTP ${p.status ?? '?'}, ${p.ms} ms`
}
