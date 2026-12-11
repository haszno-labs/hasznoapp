// RAM saver: while the window is hidden in the tray, throttle the page and, after a while, unload it (about:blank).
import type { AppContext } from './context'
import { BLANK_URL, UNLOAD_CHOICES, createUnloadController } from './memory-logic'

export function installMemorySaver(ctx: AppContext): { dispose: () => void } {
  const win = ctx.getWindow()
  if (!win || win.isDestroyed()) return { dispose: () => undefined }
  const wc = win.webContents

  const controller = createUnloadController(
    {
      currentUrl: () => (wc.isDestroyed() ? '' : wc.getURL()),
      unload: (url) => {
        if (wc.isDestroyed()) return
        ctx.log(`memory: unloading page (${url})`)
        void wc.loadURL(BLANK_URL).catch(() => undefined)
      },
      restore: (url) => {
        if (wc.isDestroyed()) return
        ctx.log('memory: reloading page')
        void wc.loadURL(url).catch(() => undefined)
      },
      setThrottling: (on) => {
        if (!wc.isDestroyed()) wc.setBackgroundThrottling(on)
      },
    },
    ctx.appUrl,
  )

  const minutes = (): number => ctx.settings.get().unloadWhenHiddenMinutes
  const onHide = (): void => controller.onHide(minutes())
  const onShow = (): void => controller.onShow()
  win.on('hide', onHide)
  win.on('show', onShow)
  if (!win.isVisible()) onHide()

  const off = ctx.settings.onChange(() => controller.onMinutesChanged(minutes()))
  const offNav = ctx.onNavigate(() => controller.forget())

  ctx.registerSettingsItems(() => [
    {
      label: 'Memóriakímélés a háttérben',
      submenu: UNLOAD_CHOICES.map((c) => ({
        label: c.label,
        type: 'radio' as const,
        checked: minutes() === c.minutes,
        click: () => {
          ctx.settings.set({ unloadWhenHiddenMinutes: c.minutes })
          ctx.refreshMenus()
        },
      })),
    },
  ])

  const dispose = (): void => {
    off()
    offNav()
    controller.dispose()
    if (!win.isDestroyed()) {
      win.removeListener('hide', onHide)
      win.removeListener('show', onShow)
    }
  }
  win.once('closed', dispose)
  return { dispose }
}
