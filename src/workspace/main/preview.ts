// The owner's own site next to the agent. A separate sandboxed view without a preload: the page can reach nothing here.
import { WebContentsView, type BrowserWindow } from 'electron'
import type { PickedElement, PreviewBounds, PreviewState, WorkspaceMainContext } from '../types'
import { clip } from './frame'
import { UserError } from './repos'

const WORLD = 1200

/** Only this computer: the preview is a window on the dev server, not a browser. */
export function localUrl(raw: unknown): string | null {
  if (typeof raw !== 'string' || raw.length > 4096) return null
  let url: URL
  try { url = new URL(raw) } catch { return null }
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
  return local && /^https?:$/.test(url.protocol) && !url.username && !url.password ? url.href : null
}

/** Runs in an isolated world of the page: highlights what is under the pointer and returns the clicked element. */
function picker(): Promise<{ selector: string; tag: string; text: string } | null> {
  type Holder = { __hasznoStop?: () => void }
  ;(window as Holder).__hasznoStop?.()
  return new Promise((resolve) => {
    const frame = document.createElement('div')
    frame.style.cssText = 'position:fixed;z-index:2147483647;pointer-events:none;border:2px solid #0d9488;background:rgb(13 148 136 / .15);border-radius:4px;display:none'
    document.documentElement.append(frame)
    const at = (e: MouseEvent): Element | null => e.composedPath()[0] instanceof Element ? e.composedPath()[0] as Element : null
    const selector = (start: Element): string => {
      const parts: string[] = []
      for (let el: Element | null = start; el && parts.length < 6; el = el.parentElement) {
        if (el.id && document.querySelectorAll(`#${CSS.escape(el.id)}`).length === 1) { parts.unshift(`#${CSS.escape(el.id)}`); break }
        const same = el.parentElement ? Array.from(el.parentElement.children).filter((c) => c.tagName === el!.tagName) : []
        parts.unshift(el.tagName.toLowerCase() + (same.length > 1 ? `:nth-of-type(${same.indexOf(el) + 1})` : ''))
      }
      return parts.join(' > ')
    }
    const move = (e: MouseEvent): void => {
      const r = at(e)?.getBoundingClientRect()
      if (r) Object.assign(frame.style, { display: 'block', left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px`, boxSizing: 'border-box' })
    }
    const swallow = (e: Event): void => { e.preventDefault(); e.stopImmediatePropagation() }
    const done = (value: { selector: string; tag: string; text: string } | null): void => {
      frame.remove()
      window.removeEventListener('mousemove', move, true)
      window.removeEventListener('click', click, true)
      window.removeEventListener('keydown', key, true)
      for (const t of ['pointerdown', 'mousedown', 'pointerup', 'mouseup']) window.removeEventListener(t, swallow, true)
      delete (window as Holder).__hasznoStop
      resolve(value)
    }
    const click = (e: MouseEvent): void => {
      swallow(e)
      const el = at(e)
      done(el && { selector: selector(el), tag: el.tagName.toLowerCase(), text: ((el as HTMLElement).innerText || el.getAttribute('aria-label') || el.getAttribute('alt') || '').slice(0, 300) })
    }
    const key = (e: KeyboardEvent): void => { if (e.key === 'Escape') { swallow(e); done(null) } }
    window.addEventListener('mousemove', move, true)
    window.addEventListener('click', click, true)
    window.addEventListener('keydown', key, true)
    for (const t of ['pointerdown', 'mousedown', 'pointerup', 'mouseup']) window.addEventListener(t, swallow, true)
    ;(window as Holder).__hasznoStop = () => done(null)
  })
}

export function installPreview(main: WorkspaceMainContext, openExternal: (url: string) => void) {
  let host: BrowserWindow | null = null
  let area: PreviewBounds | null = null
  let bounds: unknown = null
  let zoom = 1
  let view: WebContentsView | null = null
  let picking = 0
  let error: string | null = null

  const report = (): void => {
    if (!view) return
    const wc = view.webContents
    const state: PreviewState = { url: wc.getURL(), title: wc.getTitle(), loading: wc.isLoading(), error, picking: picking > 0 }
    main.send('preview.state', state)
  }
  const run = (code: string): Promise<unknown> => view!.webContents.executeJavaScriptInIsolatedWorld(WORLD, [{ code }])

  function dispose(): void {
    const old = view
    view = null
    picking = 0
    error = null
    bounds = null
    if (!old) return
    if (host && !host.isDestroyed()) host.contentView.removeChildView(old)
    old.webContents.close()
  }

  function layout(): void {
    if (!view) return
    const b = area && clip(bounds, zoom, area.width, area.height)
    if (!area || !b) return view.setVisible(false)
    view.setBounds({ ...b, x: area.x + b.x, y: area.y + b.y })
    view.setVisible(true)
  }

  function move(next: BrowserWindow | null, rect: PreviewBounds | null, factor: number): void {
    if (host !== next && view) {
      if (host && !host.isDestroyed()) host.contentView.removeChildView(view)
      next?.contentView.addChildView(view)
    }
    host = next
    area = rect
    zoom = factor
    layout()
  }

  function create(): WebContentsView {
    const v = new WebContentsView({ webPreferences: { partition: 'workspace-preview', sandbox: true, contextIsolation: true, nodeIntegration: false, webviewTag: false } })
    const wc = v.webContents
    wc.session.setPermissionRequestHandler((_wc, _permission, cb) => cb(false))
    wc.session.removeAllListeners('will-download')
    wc.session.on('will-download', (e) => e.preventDefault())
    wc.setWindowOpenHandler(({ url }) => {
      // Only after a real click; the app itself decides which addresses may leave it.
      if (wc.isFocused() && /^https?:/.test(url)) openExternal(url)
      return { action: 'deny' }
    })
    const guard = (e: { preventDefault(): void; url: string; isMainFrame: boolean }): void => { if (e.isMainFrame && !localUrl(e.url)) e.preventDefault() }
    wc.on('will-frame-navigate', guard)
    wc.on('will-redirect', guard)
    wc.on('did-start-loading', report)
    wc.on('did-stop-loading', report)
    wc.on('did-navigate', () => { picking = 0; error = null; report() })
    wc.on('did-navigate-in-page', report)
    wc.on('did-fail-load', (_e, code, _text, _url, isMainFrame) => {
      if (!isMainFrame || code === -3) return
      error = code === -102 ? 'Ezen a címen most nem fut semmi. Indítsd el a fejlesztői szervert.' : 'Az oldal nem töltődött be.'
      report()
    })
    v.setVisible(false)
    host?.contentView.addChildView(v)
    return v
  }

  main.handle('preview.open', async (raw) => {
    const url = localUrl(raw)
    if (!url) throw new UserError('Csak a saját gépeden futó oldal nyitható meg.')
    view ??= create()
    layout()
    error = null
    // A failed load is reported through did-fail-load.
    await view.webContents.loadURL(url).catch(() => undefined)
  })
  main.on('preview.place', (raw) => {
    bounds = raw
    layout()
  })
  main.on('preview.reload', () => view?.webContents.reload())
  main.on('preview.close', dispose)
  main.on('preview.pick', (on) => {
    if (!view) return
    if (on !== true) {
      picking = 0
      void run('window.__hasznoStop?.()').catch(() => undefined)
      return report()
    }
    const turn = ++picking
    const url = view.webContents.getURL()
    report()
    run(`(${picker.toString()})()`).then((raw) => {
      if (turn !== picking) return
      picking = 0
      report()
      const el = raw as { selector?: unknown; tag?: unknown; text?: unknown } | null
      if (el) main.send('preview.picked', { url, selector: String(el.selector).slice(0, 500), tag: String(el.tag).slice(0, 40), text: String(el.text).slice(0, 300) } satisfies PickedElement)
    }, () => { if (turn === picking) { picking = 0; report() } })
  })
  return { dispose, move }
}
