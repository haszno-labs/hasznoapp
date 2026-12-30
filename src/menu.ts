import { app, shell, dialog, Menu, type BaseWindow, type MenuItemConstructorOptions } from 'electron'
import { macMenuTemplate } from './features/mac-menu'
import { historyItems, type HistoryStep } from './features/page-history'

export interface MenuActions {
  checkForUpdates(): void
  /** Items of the shared „Beállítások” menu (tray, notifications, printing, quick search, memory). */
  settingsItems(): MenuItemConstructorOptions[]
  openWhatsNew(): void
  openDiagnostics(): void
  openIntro(): void
  /** What BLUE needs on this computer. */
  openNeeds(): void
  reportProblem(): void
  /** Undefined where Haszno is not released from: no menu item. */
  openRelease?: () => void
  toggleAgent(): void
  openWorkspace(): void
  /** The workspace on BLUE's page. */
  openBlueTeam(): void
  /** The current page in the system browser, signed in to the same account (features/session-sync.ts). */
  openInBrowser(): void
  /** Back, forward or home, when asked for in the main window. */
  stepHistory(step: HistoryStep, from?: BaseWindow): void
}

export function buildMenu(actions: MenuActions): Menu {
  const template: MenuItemConstructorOptions[] = [
    {
      label: 'Fájl',
      submenu: [
        { label: 'Újratöltés', accelerator: 'CmdOrCtrl+R', role: 'reload' },
        { label: 'Megnyitás a böngészőben', accelerator: 'CmdOrCtrl+Shift+B', click: () => actions.openInBrowser() },
        { type: 'separator' },
        { label: 'Kilépés', accelerator: 'CmdOrCtrl+Q', role: 'quit' }
      ]
    },
    {
      label: 'Nézet',
      submenu: [
        ...historyItems(actions.stepHistory, process.platform),
        { type: 'separator' },
        { label: 'Munkaterület', accelerator: 'CmdOrCtrl+Shift+M', click: () => actions.openWorkspace() },
        { label: 'BLUE csapata', click: () => actions.openBlueTeam() },
        { type: 'separator' },
        { label: 'Nagyítás', accelerator: 'CmdOrCtrl+Plus', role: 'zoomIn' },
        { label: 'Kicsinyítés', accelerator: 'CmdOrCtrl+-', role: 'zoomOut' },
        { label: 'Eredeti méret', accelerator: 'CmdOrCtrl+0', role: 'resetZoom' },
        { type: 'separator' },
        { label: 'Teljes képernyő', accelerator: 'F11', role: 'togglefullscreen' },
        ...(!app.isPackaged
          ? ([
              { type: 'separator' },
              { label: 'Fejlesztői eszközök', accelerator: 'CmdOrCtrl+Shift+I', role: 'toggleDevTools' }
            ] as MenuItemConstructorOptions[])
          : [])
      ]
    },
    { label: 'Beállítások', submenu: actions.settingsItems() },
    {
      label: 'Súgó',
      submenu: [
        { label: 'Frissítések keresése…', click: () => actions.checkForUpdates() },
        { label: 'BLUE', accelerator: 'CmdOrCtrl+Shift+A', click: () => actions.toggleAgent() },
        { label: 'Újdonságok', click: () => actions.openWhatsNew() },
        { label: 'Bemutató', click: () => actions.openIntro() },
        { label: 'Mi hiányzik BLUE-hoz?', click: () => actions.openNeeds() },
        { label: 'Hiba jelentése…', click: () => actions.reportProblem() },
        { label: 'Diagnosztika', click: () => actions.openDiagnostics() },
        ...(actions.openRelease ? [{ label: 'Kiadás…', click: actions.openRelease }] : []),
        {
          label: 'Névjegy',
          click: () => {
            void dialog.showMessageBox({
              type: 'info',
              title: 'Névjegy',
              message: 'Haszno',
              detail: `Verzió: ${app.getVersion()}`,
              buttons: ['Rendben']
            })
          }
        },
        { type: 'separator' },
        { label: 'haszno.com megnyitása', click: () => void shell.openExternal('https://haszno.com') }
      ]
    }
  ]
  return Menu.buildFromTemplate(process.platform === 'darwin' ? macMenuTemplate(template) : template)
}
