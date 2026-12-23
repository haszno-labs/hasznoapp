// macOS menu bar: the first menu is always the app menu, and Cmd+C/V/X/A only work with an Edit menu.
// Types only from electron, so it is testable under plain node.
import type { MenuItemConstructorOptions } from 'electron'

const APP_MENU: MenuItemConstructorOptions = {
  label: 'Haszno',
  submenu: [
    { label: 'A Haszno névjegye', role: 'about' },
    { type: 'separator' },
    { label: 'Szolgáltatások', role: 'services' },
    { type: 'separator' },
    { label: 'Haszno elrejtése', role: 'hide' },
    { label: 'Többi elrejtése', role: 'hideOthers' },
    { label: 'Összes megjelenítése', role: 'unhide' },
    { type: 'separator' },
    { label: 'Kilépés a Hasznóból', role: 'quit' }
  ]
}

const EDIT_MENU: MenuItemConstructorOptions = {
  label: 'Szerkesztés',
  submenu: [
    { label: 'Visszavonás', role: 'undo' },
    { label: 'Ismét', role: 'redo' },
    { type: 'separator' },
    { label: 'Kivágás', role: 'cut' },
    { label: 'Másolás', role: 'copy' },
    { label: 'Beillesztés', role: 'paste' },
    { label: 'Beillesztés formázás nélkül', role: 'pasteAndMatchStyle' },
    { label: 'Törlés', role: 'delete' },
    { label: 'Összes kijelölése', role: 'selectAll' }
  ]
}

const WINDOW_MENU: MenuItemConstructorOptions = {
  label: 'Ablak',
  role: 'window',
  submenu: [
    { label: 'Kis méret', role: 'minimize' },
    { label: 'Zoom', role: 'zoom' },
    { label: 'Ablak bezárása', role: 'close' },
    { type: 'separator' },
    { label: 'Összes előtérbe', role: 'front' }
  ]
}

/** Wraps the shared template: app menu first, Edit after „Fájl” (which loses Quit), Window before Help. */
export function macMenuTemplate(shared: MenuItemConstructorOptions[]): MenuItemConstructorOptions[] {
  const [file, ...rest] = shared
  const items = (file.submenu as MenuItemConstructorOptions[]).filter((i) => i.role !== 'quit')
  if (items[items.length - 1]?.type === 'separator') items.pop()
  return [APP_MENU, { ...file, submenu: items }, EDIT_MENU, ...rest.slice(0, -1), WINDOW_MENU, ...rest.slice(-1)]
}
