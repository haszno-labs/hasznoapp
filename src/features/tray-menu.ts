// Pure tray-menu template builder (types only from electron).
import type { MenuItemConstructorOptions } from 'electron'

export interface TrayMenuDeps {
  showWindow(): void
  quit(): void
  /** Own „Beállítások” items (Futtatás a háttérben, Indítás bejelentkezéskor). */
  ownSettings(): MenuItemConstructorOptions[]
}

export function buildTrayMenu(deps: TrayMenuDeps, extraSettings: MenuItemConstructorOptions[]): MenuItemConstructorOptions[] {
  return [
    { label: 'Haszno megnyitása', click: () => deps.showWindow() },
    { type: 'separator' },
    { label: 'Beállítások', submenu: [...deps.ownSettings(), ...extraSettings] },
    { type: 'separator' },
    { label: 'Kilépés', click: () => deps.quit() },
  ]
}
