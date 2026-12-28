// BLUE's answer as formatted text. Only React elements are made of it; nothing of the text becomes HTML.
import { memo, useMemo, useState, type CSSProperties, type ReactNode } from 'react'
import { ArrowRight, Check, Copy, TriangleAlert } from 'lucide-react'
import { cx } from '../shell/ui'
import codexLogo from '../assets/codex.png'
import { parse, textOf, tokens, withNotes, withPrograms, type Block, type Inline } from './markdownTree'
import { IconBtn } from './parts'
import { languageName } from './talk'

const COLOUR = { '': undefined, str: 'text-code-str', com: 'text-muted-foreground italic', kw: 'text-code-kw' }

/** Before the program's name in a sentence, so only decoration: neither read aloud nor copied. The drawings are the ones haszno.com
 *  uses (web/src/components/BrandLogos.tsx: Claude Code from simple-icons, CC0; Codex its app icon, made small). */
function ProgramLogo({ kind }: { kind: 'claude' | 'codex' }) {
  const look = 'mr-1 inline-block size-[1.125em] align-[-0.2em] select-none'
  return kind === 'codex' ? <img src={codexLogo} alt="" aria-hidden draggable={false} className={look} />
    : <svg viewBox="0 0 24 24" aria-hidden className={look}><path fill="#D97757" d="M21 10.5h3v3h-3v3h-1.5v3H18v-3h-1.5v3H15v-3H9v3H7.5v-3H6v3H4.5v-3H3v-3H0v-3h3v-6h18Zm-15 0h1.5v-3H6Zm10.5 0H18v-3h-1.5z" /></svg>
}

/** A link always says where it leads. It opens outside: the main process lets only web addresses through. */
function anchor(href: string | null, url: string): ReactNode {
  return href ? <a href={href} target="_blank" rel="noreferrer" dir="ltr" className="text-identity-fg underline underline-offset-2">{url}</a> : <span dir="ltr">{url}</span>
}

function spans(nodes: Inline[], inLink?: boolean): ReactNode[] {
  return nodes.map((n, i) => {
    if (n.t === 'text') return n.v
    if (n.t === 'code') return <code key={i} className="rounded-md bg-secondary box-decoration-clone px-1.5 py-0.5 font-mono text-[0.875em]">{n.v}</code>
    // One piece: the mark never stands at the end of a line without its word.
    if (n.t === 'program') return <span key={i} className="whitespace-nowrap"><ProgramLogo kind={n.kind} />{n.v}</span>
    if (n.t === 'link') {
      if (inLink) return <span key={i}>{spans(n.c)} ({n.url})</span>
      const label = textOf(n.c)
      return !label || label === n.url ? <span key={i}>{anchor(n.href, n.url)}</span> : <span key={i}>{spans(n.c, true)} ({anchor(n.href, n.url)})</span>
    }
    if (n.t === 'strong') return <strong key={i} className="font-semibold">{spans(n.c, inLink)}</strong>
    if (n.t === 'em') return <em key={i}>{spans(n.c, inLink)}</em>
    return <del key={i}>{spans(n.c, inLink)}</del>
  })
}

function CodeBlock({ lang, code }: { lang: string; code: string }) {
  const [done, setDone] = useState(false)
  const parts = useMemo(() => tokens(code, lang), [code, lang])
  return <div className="overflow-hidden rounded-2xl bg-card ring-1 ring-border">
    <div className="flex items-center justify-between gap-2 pl-4">
      <span title={lang || undefined} className="min-w-0 truncate text-xs text-muted-foreground">{languageName(lang)}</span>
      <span role="status" className="sr-only">{done ? 'Kód kimásolva' : ''}</span>
      <IconBtn label={done ? 'Kimásolva' : 'Kód másolása'} onClick={() => void navigator.clipboard.writeText(code).then(() => { setDone(true); setTimeout(() => setDone(false), 1500) }, () => undefined)}>{done ? <Check /> : <Copy />}</IconBtn>
    </div>
    <pre tabIndex={0} dir="ltr" className="m-0 overflow-x-auto px-4 pt-0.5 pb-3.5 font-mono text-[calc(13px*var(--text-scale))] leading-[1.6]"><code>{parts.map((t, i) => t.k ? <span key={i} className={COLOUR[t.k]}>{t.v}</span> : t.v)}</code></pre>
  </div>
}

/** The tinted boxes of the phone; the words themselves say what it is, so the sign is decoration. */
const NOTE = { important: 'bg-busy/10 ring-busy/25', warning: 'bg-busy/10 ring-busy/25', next: 'bg-pill-ok ring-ok/30' }
const ALIGN = { left: 'text-left', center: 'text-center', right: 'text-right' }

/** delay: set on the outermost blocks of an answer that just arrived. */
function block(b: Block, key: number, delay?: number): ReactNode {
  const enter = delay === undefined ? undefined : 'motion-safe:animate-rise [animation-fill-mode:backwards]'
  const style: CSSProperties | undefined = delay === undefined ? undefined : { animationDelay: `${delay}ms` }
  // A heading belongs to what comes after it, and a list to the words before it: closer to each other than the other parts.
  const wrap = (child: ReactNode): ReactNode => <div key={key} data-b={b.t} className={cx('min-w-0 [[data-b=h]+&]:-mt-2 [[data-b=p]+&[data-b=list]]:-mt-2 [&[data-b=h]:not(:first-child)]:pt-2', enter)} style={style}>{child}</div>
  switch (b.t) {
    case 'p': return wrap(<p dir="auto" className="whitespace-pre-wrap">{spans(b.c)}</p>)
    case 'h': {
      const Tag = b.level < 3 ? 'h3' : 'h4'
      return wrap(<Tag dir="auto" className={cx('font-semibold tracking-tight', b.level === 1 ? 'text-xl' : b.level === 2 ? 'text-lg' : 'text-base')}>{spans(b.c)}</Tag>)
    }
    case 'note': return wrap(<div className={cx('flex gap-3 rounded-2xl px-4 py-3 ring-1 ring-inset', NOTE[b.kind])}>
      <span aria-hidden className={cx('flex h-[1.625em] shrink-0 items-center [&_svg]:size-5', b.kind === 'next' ? 'text-pill-ok-fg' : 'text-busy')}>{b.kind === 'next' ? <ArrowRight /> : <TriangleAlert />}</span>
      <p dir="auto" className="min-w-0 flex-1">{spans(b.c)}</p></div>)
    case 'code': return wrap(<CodeBlock lang={b.lang} code={b.v} />)
    case 'quote': return wrap(<blockquote dir="auto" className="m-0 flex flex-col gap-2 border-l-2 border-input pl-4 text-muted-foreground">{b.c.map((c, i) => block(c, i))}</blockquote>)
    case 'list': {
      const items = b.items.map((item, i) => <li key={i} dir="auto" className="pl-1">
        <div className="flex flex-col gap-2">{item.map((c, j) => block(c, j))}</div></li>)
      return wrap(b.ordered ? <ol start={b.start} className="m-0 flex list-decimal flex-col gap-2 pl-6 marker:font-semibold">{items}</ol> : <ul className="m-0 flex list-disc flex-col gap-2 pl-5">{items}</ul>)
    }
    case 'table': return wrap(<div tabIndex={0} role="region" aria-label="Táblázat" className="overflow-x-auto rounded-2xl bg-card ring-1 ring-border">
      <table className="w-full border-collapse text-sm leading-[1.6] tabular-nums">
        <thead className="text-muted-foreground"><tr>{b.head.map((c, i) => <th key={i} dir="auto" scope="col" className={cx('px-4 py-2.5 align-bottom font-medium', ALIGN[b.align[i] ?? 'left'])}>{spans(c)}</th>)}</tr></thead>
        {/* A column keeps a readable width; a wide table scrolls inside its own frame. */}
        <tbody>{b.rows.map((row, i) => <tr key={i} className="border-t border-border">{row.map((c, j) => <td key={j} dir="auto" className={cx('min-w-24 px-4 py-2.5 align-top [overflow-wrap:break-word]', ALIGN[b.align[j] ?? 'left'])}>{spans(c)}</td>)}</tr>)}</tbody>
      </table>
    </div>)
    case 'hr': return wrap(<hr className="border-border" />)
  }
}

/** answer: an agent's words, with the mark of Codex and Claude Code before their names and the lines not to be missed in boxes. appear: the outermost blocks come in one after the other, all of them within 600 ms. */
export const Markdown = memo(function Markdown({ text, appear, answer }: { text: string; appear?: boolean; answer?: boolean }) {
  const tree = useMemo(() => answer ? withPrograms(withNotes(parse(text))) : parse(text), [text, answer])
  const step = Math.min(90, 400 / Math.max(1, tree.length - 1))
  return <div className="flex min-w-0 flex-col gap-4 text-base leading-[1.625] select-text [overflow-wrap:anywhere]">
    {tree.map((b, i) => block(b, i, appear ? Math.round(i * step) : undefined))}
  </div>
})
