// Adapted from Orca (MIT): components/terminal-pane.
import { useEffect, useRef } from 'react'
import { FitAddon } from '@xterm/addon-fit'
import { WebLinksAddon } from '@xterm/addon-web-links'
import { Terminal } from '@xterm/xterm'
import { api } from '../api'

const THEME = {
  background: '#282c34', foreground: '#dcdfe4', cursor: '#ffffff', cursorAccent: '#282c34', selectionBackground: '#4d5566',
  black: '#282c34', red: '#e06c75', green: '#98c379', yellow: '#e5c07b', blue: '#61afef', magenta: '#c678dd', cyan: '#56b6c2', white: '#dcdfe4',
  brightBlack: '#7f848e', brightRed: '#e06c75', brightGreen: '#98c379', brightYellow: '#e5c07b', brightBlue: '#61afef', brightMagenta: '#c678dd', brightCyan: '#56b6c2', brightWhite: '#ffffff'
}

/** One live terminal. Mounting repaints it from history; unmounting leaves the process running. */
export function TerminalView({ terminalId, active, title, onFocus }: { terminalId: string; active: boolean; title: string; onFocus?: () => void }) {
  const box = useRef<HTMLDivElement>(null)
  const term = useRef<Terminal | null>(null)

  useEffect(() => {
    const el = box.current!
    const t = new Terminal({ fontSize: 13, fontFamily: 'ui-monospace, "JetBrains Mono", "DejaVu Sans Mono", monospace', lineHeight: 1.15, cursorBlink: true, scrollback: 10_000, theme: THEME, screenReaderMode: false })
    const fit = new FitAddon()
    t.loadAddon(fit)
    // window.open is denied by the main process, which opens web addresses in the system browser.
    t.loadAddon(new WebLinksAddon((_e, uri) => void window.open(uri)))
    t.open(el)
    term.current = t
    t.attachCustomKeyEventHandler((e) => {
      const mod = e.ctrlKey || e.metaKey
      if (mod && e.shiftKey && e.code === 'KeyC') {
        if (e.type === 'keydown' && t.hasSelection()) void navigator.clipboard.writeText(t.getSelection())
        e.preventDefault()
        return false
      }
      // Ctrl+K belongs to the palette, Ctrl+Shift+V to the browser's own paste; the rest goes to the program.
      return !(mod && ((!e.shiftKey && e.code === 'KeyK') || (e.shiftKey && e.code === 'KeyV')))
    })

    let alive = true
    let painted = false
    const refit = (): void => {
      if (!alive || !el.clientWidth || !el.clientHeight) return
      fit.fit()
      api.terminals.resize(terminalId, t.cols, t.rows)
    }
    const offData = api.terminals.onData((id, data) => { if (id === terminalId && painted) t.write(data) })
    const offExit = api.terminals.onExit((id, code) => { if (id === terminalId) t.write(`\r\n\x1b[90mA folyamat véget ért (kód: ${code}).\x1b[0m\r\n`) })
    const input = t.onData((data) => { if (painted) api.terminals.write(terminalId, data) })
    refit()
    api.terminals.history(terminalId).then((history) => {
      if (!alive) return
      painted = true
      t.write(history)
    }, () => undefined)
    let frame = 0
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(refit)
    })
    observer.observe(el)
    return () => {
      alive = false
      cancelAnimationFrame(frame)
      observer.disconnect()
      offData(); offExit(); input.dispose()
      t.dispose()
      term.current = null
    }
  }, [terminalId])

  useEffect(() => { if (active) term.current?.focus() }, [active, terminalId])

  return <div role="group" aria-label={title} onFocus={onFocus} className="size-full overflow-hidden bg-terminal py-1.5 pl-2.5"><div ref={box} className="size-full" /></div>
}
