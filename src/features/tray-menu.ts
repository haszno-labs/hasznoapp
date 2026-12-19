// Pure tray-menu template builder (types only from electron).
import type { MenuItemConstructorOptions } from 'electron'

export interface TrayMenuDeps {
  showWindow(): void
  quit(): void
  /** Own „Beállítások” items (Futtatás a háttérben, Indítás bejelentkezéskor). */
  ownSettings(): MenuItemConstructorOptions[]
  /** Today's stats text, e.g. "Ma: 3 rendelés · 123 456 Ft". Null/empty = hide the item. */
  todayStats(): string | null
}

export function buildTrayMenu(deps: TrayMenuDeps, extraSettings: MenuItemConstructorOptions[]): MenuItemConstructorOptions[] {
  const items: MenuItemConstructorOptions[] = []
  const stats = deps.todayStats()
  if (stats) {
    items.push({ label: stats, enabled: false })
    items.push({ type: 'separator' })
  }
  items.push(
    { label: 'Haszno megnyitása', click: () => deps.showWindow() },
    { type: 'separator' },
    { label: 'Beállítások', submenu: [...deps.ownSettings(), ...extraSettings] },
    { type: 'separator' },
    { label: 'Kilépés', click: () => deps.quit() },
  )
  return items
}
