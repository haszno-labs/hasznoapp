import type { ReactNode } from 'react'

/** Shown in a sandboxed frame: no scripts, no network. */
export const previewHtml = (html: string): string =>
  `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:">${html}`

export const sizeText = (bytes: number): string => bytes < 1024 ? `${bytes} B` : bytes < 1024 ** 2 ? `${Math.round(bytes / 1024)} KB`
  : `${(bytes / 1024 ** 2).toLocaleString('hu-HU', { maximumFractionDigits: 1 })} MB`

const inline = (text: string): ReactNode[] => text.split(/(`[^`]+`|\*\*[^*]+\*\*)/).map((s, i) =>
  s.length > 2 && s.startsWith('`') ? <code key={i} className="rounded bg-accent px-1 py-0.5 font-mono text-[0.9em]">{s.slice(1, -1)}</code>
    : s.length > 4 && s.startsWith('**') ? <strong key={i}>{s.slice(2, -2)}</strong> : s)

/** A small Markdown subset as React nodes; every line is consumed exactly once. */
export function Markdown({ text }: { text: string }) {
  const out: ReactNode[] = []
  let code: string[] | null = null
  text.split(/\r?\n/).forEach((line, i) => {
    if (/^\s*```/.test(line)) {
      if (code) out.push(<pre key={i} className="my-3 overflow-x-auto rounded-lg bg-card p-3 font-mono text-xs">{code.join('\n')}</pre>)
      code = code ? null : []
      return
    }
    if (code) return void code.push(line)
    const heading = /^(#{1,6})\s+(.*)/.exec(line)
    const item = /^(\s*)([-*+]|\d+[.)])\s+(.*)/.exec(line)
    if (heading) out.push(<p key={i} role="heading" aria-level={heading[1]!.length} className={heading[1]!.length === 1 ? 'mt-5 mb-2 text-xl font-semibold' : 'mt-4 mb-1.5 text-base font-semibold'}>{inline(heading[2]!)}</p>)
    else if (item) out.push(<p key={i} className="my-1 flex gap-2" style={{ paddingLeft: item[1]!.length * 8 + 4 }}><span aria-hidden className="text-muted-foreground">{/\d/.test(item[2]!) ? item[2] : '•'}</span><span>{inline(item[3]!)}</span></p>)
    else if (line.trim()) out.push(<p key={i} className="my-2">{inline(line)}</p>)
  })
  if (code) out.push(<pre key="end" className="my-3 overflow-x-auto rounded-lg bg-card p-3 font-mono text-xs">{(code as string[]).join('\n')}</pre>)
  return <div className="mx-auto max-w-[760px] p-6 text-sm leading-6 select-text">{out}</div>
}
