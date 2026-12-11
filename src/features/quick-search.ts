// Global shortcut that shows the window and focuses the web app's header search.
import { app, globalShortcut, type MenuItemConstructorOptions } from 'electron'
import type { AppContext } from './context'
import { DEFAULT_SETTINGS } from './settings'
import { FOCUS_SEARCH_SNIPPET, SEARCH_FALLBACK_PATH } from './deeplinks-logic'

export function installQuickSearch(ctx: AppContext): { dispose: () => void } {
  let registered = ''

  const unregister = (): void => {
    if (registered) {
      try {
        globalShortcut.unregister(registered)
      } catch {
        /* ignore */
      }
      registered = ''
    }
  }

  const onPress = async (): Promise<void> => {
    ctx.showWindow()
    const wc = ctx.getWindow()?.webContents
    if (!wc || wc.isDestroyed()) return
    try {
      // Coming back from the tray the page may still be reloading (memory saver): wait for it first.
      if (wc.isLoading() || wc.getURL() === 'about:blank') {
        await new Promise<void>((resolve) => {
          const t = setTimeout(resolve, 15_000)
          wc.once('did-finish-load', () => {
            clearTimeout(t)
            resolve()
          })
        })
      }
      // The SPA may still be mounting its header: retry for ~2 s before falling back.
      let found = false
      for (let i = 0; i < 8 && !found; i++) {
        found = (await wc.executeJavaScript(FOCUS_SEARCH_SNIPPET)) === true
        if (!found) await new Promise((r) => setTimeout(r, 250))
      }
      // Only jump to the catalogue from inside the app, never away from a sign-in or half-filled form page.
      const here = wc.getURL()
      if (!found && here.startsWith(ctx.appOrigin + '/app') && !/\/(uj|szerkeszt|belepes)/.test(here)) {
        ctx.navigate(ctx.appOrigin + SEARCH_FALLBACK_PATH)
      }
    } catch (err) {
      ctx.log('Gyorskeresés: a keresőmező fókuszálása sikertelen', err)
    }
  }

  const apply = (): void => {
    const accel = ctx.settings.get().quickSearchShortcut
    if (accel === registered) return
    unregister()
    if (!accel) return
    try {
      if (globalShortcut.register(accel, () => void onPress())) registered = accel
      else ctx.log('Gyorskeresés: a gyorsbillentyű foglalt: ' + accel)
    } catch (err) {
      ctx.log('Gyorskeresés: érvénytelen gyorsbillentyű: ' + accel, err)
    }
  }

  const off = ctx.settings.onChange(apply)
  apply()
  app.once('will-quit', unregister)

  ctx.registerSettingsItems((): MenuItemConstructorOptions[] => [
    {
      label: 'Gyorskeresés (Ctrl+Shift+H)',
      type: 'checkbox',
      checked: ctx.settings.get().quickSearchShortcut !== '',
      click: (item) => {
        ctx.settings.set({ quickSearchShortcut: item.checked ? DEFAULT_SETTINGS.quickSearchShortcut : '' })
        ctx.refreshMenus()
      },
    },
  ])

  return {
    dispose: () => {
      off()
      unregister()
    },
  }
}
