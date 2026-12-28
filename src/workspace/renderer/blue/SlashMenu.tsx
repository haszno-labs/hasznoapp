// The list of commands over a message box, as in Claude Code's own: it only puts "/name " into the box, sending is the owner's.
import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type TextareaHTMLAttributes, type ReactNode } from 'react'
import type { BlueCommand } from '../../types'
import { cx } from '../shell/ui'
import { askedFor, commandsFor, FROM, markedAt } from './slash-menu'

/** load: asked each time the list opens; without it there is no list. onPick gets the new text of the box. */
export function useSlashMenu({ value, load, onPick }: { value: string; load?: () => Promise<BlueCommand[]>; onPick: (text: string) => void }): {
  /** For the text box. */ box: Pick<TextareaHTMLAttributes<HTMLTextAreaElement>, 'role' | 'aria-expanded' | 'aria-autocomplete' | 'aria-haspopup' | 'aria-controls' | 'aria-activedescendant' | 'onFocus' | 'onBlur'>
  /** True: the key was for the list. */ onKey: (e: KeyboardEvent<HTMLTextAreaElement>) => boolean
  open: boolean; menu: ReactNode
} {
  const id = useId(), list = useRef<HTMLDivElement>(null)
  const [all, setAll] = useState<BlueCommand[] | null>(null)
  /** The marked one by its name: the list may come anew in between, with others before it. */
  const [at, setAt] = useState({ asked: '', name: '' })
  const [here, setHere] = useState(false)
  /** Escape closes it for this slash; the next one opens it again. */
  const [closed, setClosed] = useState(false)
  const asked = load ? askedFor(value) : null, begun = asked !== null
  const loader = useRef(load)
  loader.current = load
  useEffect(() => {
    if (!begun) { setClosed(false); return }
    let still = true
    // What could not be asked is no list: the box works without it.
    loader.current?.().catch(() => []).then((found) => { if (still) setAll(found) })
    return () => { still = false }
  }, [begun])

  const items = begun && all ? commandsFor(all, asked) : []
  const open = begun && here && !closed && !!all?.length
  // Another word, or the marked one is gone, and the first one is marked again.
  const index = markedAt(items, at.asked === asked ? at.name : null)
  const shown = open && items.length > 0
  const marked = shown ? items[index]!.name : ''
  useLayoutEffect(() => { if (marked && (at.asked !== asked || at.name !== marked)) setAt({ asked: asked!, name: marked }) }, [marked, asked, at])
  useLayoutEffect(() => { if (open) list.current?.showPopover() }, [open])
  useLayoutEffect(() => { if (shown) document.getElementById(`${id}-${index}`)?.scrollIntoView({ block: 'nearest' }) }, [shown, index, asked, id])

  const pick = (c: BlueCommand): void => onPick(`/${c.name} `)
  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>): boolean => {
    if (!open || e.nativeEvent.isComposing || e.ctrlKey || e.altKey || e.metaKey) return false
    if (e.key === 'Escape') { setClosed(true); e.stopPropagation() }
    else if (!shown || e.shiftKey) return false
    else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') setAt({ asked: asked!, name: items[(index + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length]!.name })
    else if (e.key === 'Enter' || e.key === 'Tab') pick(items[index]!)
    else return false
    e.preventDefault()
    return true
  }
  return {
    open, onKey,
    box: load ? { onFocus: () => setHere(true), onBlur: () => setHere(false), ...(open ? { role: 'combobox', 'aria-expanded': true, 'aria-autocomplete': 'list', 'aria-haspopup': 'listbox', 'aria-controls': id, 'aria-activedescendant': shown ? `${id}-${index}` : undefined } as const : {}) } : {},
    menu: load && <>
      <p role="status" className="sr-only">{open ? items.length ? `${items.length} parancs` : 'Nincs ilyen parancs.' : ''}</p>
      {open && <div ref={list} popover="manual" className="my-2 max-h-[min(24rem,calc(100%-1rem))] w-full overflow-y-auto overscroll-contain rounded-3xl border-0 bg-popover p-2 text-foreground shadow-floating [inset:auto] [position-anchor:--slash] [position-area:top_center] [position-try:most-height_flip-block] motion-safe:animate-rise">
        <div id={id} role="listbox" aria-label="Parancsok">
          {items.map((c, i) => <div key={c.name} id={`${id}-${i}`} role="option" aria-selected={i === index} title={c.what}
            // The box keeps the focus.
            onMouseDown={(e) => e.preventDefault()} onMouseMove={() => { if (i !== index) setAt({ asked: asked!, name: c.name }) }} onClick={() => pick(c)}
            className={cx('flex min-h-11 cursor-pointer flex-col justify-center rounded-xl px-3 py-2', i === index && 'bg-secondary')}>
            <span className="flex min-w-0 items-baseline gap-2">
              <span className="flex min-w-0 flex-1 items-baseline gap-2"><span className="min-w-0 truncate font-mono text-read">/{c.name}</span>{c.hint && <span className="max-w-[60%] min-w-0 shrink-0 truncate text-xs text-muted-foreground">{c.hint}</span>}</span>
              <span className="shrink-0 text-xs text-muted-foreground">{FROM[c.from]}</span>
            </span>
            {c.what && <span dir="auto" className="block truncate text-sm text-muted-foreground">{c.what}</span>}
          </div>)}
        </div>
        {!items.length && <p className="px-3 py-2.5 text-sm text-muted-foreground">Nincs ilyen parancs a listán.</p>}
      </div>}
    </>
  }
}
