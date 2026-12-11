// haszno:// deep links: registered as default protocol client, handled from argv and second-instance.
import { app } from 'electron'
import type { AppContext } from './context'
import { PROTOCOL, findDeepLink, toHttpsUrl } from './deeplinks-logic'

export { toHttpsUrl } from './deeplinks-logic'

export function installDeepLinks(ctx: AppContext): { dispose: () => void } {
  if (app.isPackaged) {
    try {
      app.setAsDefaultProtocolClient(PROTOCOL)
    } catch (err) {
      ctx.log('haszno:// protokoll regisztrálása sikertelen', err)
    }
  }

  const open = (argv: readonly string[]): void => {
    const link = findDeepLink(argv)
    if (!link) return
    const url = toHttpsUrl(link, ctx.appOrigin)
    if (!url) {
      ctx.log('Elutasított haszno:// hivatkozás: ' + link.slice(0, 200))
      return
    }
    ctx.navigate(url)
  }

  const onSecond = (_e: unknown, argv: string[]): void => open(argv)
  app.on('second-instance', onSecond)
  open(process.argv)

  return { dispose: () => void app.removeListener('second-instance', onSecond) }
}
