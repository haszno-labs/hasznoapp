// haszno:// deep links: registered as default protocol client, handled from argv and second-instance.
import { app } from 'electron'
import type { AppContext } from './context'
import { PROTOCOL, findDeepLink, toHttpsUrl } from './deeplinks-logic'

export { toHttpsUrl } from './deeplinks-logic'

const earlyUrls: string[] = []
const onEarlyOpenUrl = (e: Electron.Event, url: string): void => {
  e.preventDefault()
  earlyUrls.push(url)
}
/** The same from a second start on Linux and Windows: a link clicked while the app is still starting. */
const onEarlySecond = (_e: unknown, argv: string[]): void => {
  const link = findDeepLink(argv)
  if (link) earlyUrls.push(link)
}
/** Call at module load (before 'ready'): keeps the links that come before installDeepLinks runs. */
export function captureEarlyOpenUrls(): void {
  app.on('open-url', onEarlyOpenUrl)
  app.on('second-instance', onEarlySecond)
}

/** A link the start page already opens (cold start), so installDeepLinks must not open it a second time. */
let coldStartRaw: string | null = null

/**
 * Call once at 'ready', before the first page loads: the haszno:// link the app was started with (argv on
 * Linux/Windows, an open-url queued before 'ready' on macOS) as an allow-listed https URL, or null. The first page
 * then opens it directly (signed in) or keeps it as the sign-in page's next= (signed out).
 */
export function takeColdStartLink(appOrigin: string): string | null {
  const candidates = [findDeepLink(process.argv), ...earlyUrls].filter((l): l is string => !!l)
  for (const raw of candidates) {
    const url = toHttpsUrl(raw, appOrigin)
    if (!url) continue
    const i = earlyUrls.indexOf(raw)
    // A queued link is consumed here and never replayed; only an argv link (which installDeepLinks reads
    // again from process.argv) needs the skip-once marker — otherwise a later click on the same link would be dropped.
    if (i >= 0) earlyUrls.splice(i, 1)
    else coldStartRaw = raw
    return url
  }
  return null
}

/** @param intercept gets every haszno:// link first (e.g. haszno://pair → agent panel); true = handled. */
export function installDeepLinks(ctx: AppContext, intercept?: (url: string) => boolean): { dispose: () => void } {
  if (app.isPackaged) {
    try {
      app.setAsDefaultProtocolClient(PROTOCOL)
    } catch (err) {
      ctx.log('haszno:// protokoll regisztrálása sikertelen', err)
    }
  }

  const open = (argv: readonly string[]): void => {
    const link = findDeepLink(argv)
    if (!link || intercept?.(link)) return
    if (link === coldStartRaw) {
      coldStartRaw = null // the start page opened it already; a later identical click opens it again
      return
    }
    const url = toHttpsUrl(link, ctx.appOrigin)
    if (!url) {
      ctx.log('Elutasított haszno:// hivatkozás: ' + link.slice(0, 200))
      return
    }
    ctx.navigate(url)
  }

  const onSecond = (_e: unknown, argv: string[]): void => open(argv)
  app.removeListener('second-instance', onEarlySecond)
  app.on('second-instance', onSecond)
  // macOS delivers protocol URLs through 'open-url', not argv.
  const onOpenUrl = (e: Electron.Event, url: string): void => {
    e.preventDefault()
    open([url])
  }
  app.removeListener('open-url', onEarlyOpenUrl)
  app.on('open-url', onOpenUrl)
  open(process.argv)
  for (const url of earlyUrls.splice(0)) open([url])

  return {
    dispose: () => {
      app.removeListener('second-instance', onSecond)
      app.removeListener('open-url', onOpenUrl)
    }
  }
}
