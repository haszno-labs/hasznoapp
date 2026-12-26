// Direct label printing: shipping-label PDFs go straight to the chosen printer, no save dialog.
// Linux and macOS: CUPS (`lp`). Windows has no such command: label-print/ draws the pages and prints them.
// Evidence (arfutar): labels are opened via <a target="_blank"> to the label URL
// (web/src/components/FulfilmentSettings.tsx:414); the routes answer with
// `Content-Disposition: attachment; filename="cimke-<id>.pdf"` (api/src/fulfilment/routes.ts:475, 535),
// so the new tab turns into a download -> session 'will-download'.
import { execFile } from 'node:child_process'
import * as fs from 'node:fs'
import * as path from 'node:path'
import { app, Notification, session, shell } from 'electron'
import type { MenuItemConstructorOptions } from 'electron'
import type { AppContext } from './context'
import { PartlyPrinted, printLabelPdf } from './label-print/print'
import { createPrintJobs, isKnownPrinter, isLabelDownload, isLabelError, lpArgs, notPrinted, safeLabelFilename } from './printing-logic'

const LP = '/usr/bin/lp'

/** Resolves once the printer's queue has the label. */
const printWithLp = (file: string, printer: string): Promise<void> => new Promise((done, fail) => {
  execFile(LP, lpArgs(printer, file), (err) => { if (err) fail(err); else done() })
})

/** What the computer can print on now: the system's name, and what to call it. */
export async function listPrinters(ctx: AppContext): Promise<{ name: string; label: string }[]> {
  const list = await ctx.getWindow()?.webContents.getPrintersAsync().catch(() => []) ?? []
  return list.map((p) => ({ name: p.name, label: process.platform === 'darwin' ? p.displayName || p.name : p.name }))
}

export function installLabelPrinting(ctx: AppContext, { platform = process.platform, printPdf = printLabelPdf } = {}): { /** A label is on its way to the printer. */ busy: () => boolean; dispose: () => void } {
  if (platform !== 'linux' && platform !== 'darwin' && platform !== 'win32') return { busy: () => false, dispose() {} }
  const print = platform === 'win32' ? printPdf : printWithLp

  const jobs = createPrintJobs()
  let printers: string[] = []
  // macOS: `name` is the CUPS queue (for lp), `displayName` is what System Settings shows.
  const labels = new Map<string, string>()
  let defaultPrinter: string | null = null

  const notify = (body: string): void => {
    try {
      new Notification({ title: 'Haszno', body }).show()
    } catch (err) {
      ctx.log('printing: notification failed', err)
    }
  }

  const refreshPrinters = async (): Promise<void> => {
    try {
      const list = (await ctx.getWindow()?.webContents.getPrintersAsync()) ?? []
      const names = list.map((p) => p.name)
      if (platform === 'darwin') for (const p of list) labels.set(p.name, p.displayName || p.name)
      const def = list.find((p) => (p as { isDefault?: boolean }).isDefault)?.name ?? null
      if (names.join('\n') !== printers.join('\n') || def !== defaultPrinter) {
        printers = names
        defaultPrinter = def
        ctx.refreshMenus()
      }
    } catch (err) {
      ctx.log('printing: printer list failed', err)
    }
  }

  const hookWindow = (): boolean => {
    const win = ctx.getWindow()
    if (!win) return false
    win.on('focus', () => void refreshPrinters())
    void refreshPrinters()
    return true
  }
  if (!hookWindow()) setTimeout(hookWindow, 2000)

  ctx.registerSettingsItems(
    (): MenuItemConstructorOptions[] => {
      const s = ctx.settings.get()
      const printerItems: MenuItemConstructorOptions[] = printers.length
        ? printers.map((name) => ({
            label: name === defaultPrinter ? `${name} (alapértelmezett)` : (labels.get(name) ?? name),
            type: 'radio' as const,
            checked: s.labelPrinter === name,
            click: () => {
              ctx.settings.set({ labelPrinter: name })
              ctx.refreshMenus()
            },
          }))
        : [{ label: 'Nem található nyomtató', enabled: false }]
      return [
        {
          label: 'Címkék közvetlen nyomtatása',
          type: 'checkbox',
          checked: s.directLabelPrint,
          click: (item) => {
            ctx.settings.set({ directLabelPrint: item.checked })
            ctx.refreshMenus()
            if (item.checked && !ctx.settings.get().labelPrinter) {
              notify('Válassz címkenyomtatót a Beállítások → Címkenyomtató menüben.')
            }
          },
        },
        { label: 'Címkenyomtató', submenu: printerItems },
      ]
    },
  )

  const onWillDownload = (e: Electron.Event, item: Electron.DownloadItem): void => {
    const s = ctx.settings.get()
    const urls = [...item.getURLChain(), item.getURL()]
    if (isLabelError(urls, item.getMimeType(), ctx.appOrigin)) {
      e.preventDefault()
      notify('A címke letöltése nem sikerült.')
      return
    }
    if (!s.directLabelPrint) return
    if (!isLabelDownload(urls, item.getMimeType(), item.getFilename(), ctx.appOrigin)) {
      return
    }
    if (!s.labelPrinter) {
      notify('Válassz címkenyomtatót a Beállítások → Címkenyomtató menüben.')
      return // normal download
    }
    const printer = s.labelPrinter
    const dir = path.join(app.getPath('temp'), 'haszno-labels')
    try {
      fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
      // One made earlier, perhaps by somebody else on this computer: this fails unless it is the user's own.
      if (!fs.lstatSync(dir).isDirectory()) throw new Error('not a folder')
      fs.chmodSync(dir, 0o700)
    } catch (err) {
      ctx.log('printing: mkdir failed', err)
      return
    }
    const file = path.join(dir, `${Date.now()}-${safeLabelFilename(item.getFilename())}`)
    item.setSavePath(file)
    item.once('done', (_ev, state) => {
      void jobs.during(async () => {
        if (state !== 'completed') {
          notify('A címke letöltése nem sikerült.')
          return
        }
        await refreshPrinters()
        if (!isKnownPrinter(printer, printers)) {
          notify(`A(z) ${printer} nyomtató nem érhető el, ezért megnyitottam a címkét.`)
          void shell.openPath(file)
          return
        }
        try {
          await print(file, printer)
          notify(`Címke elküldve a nyomtatóra: ${printer}`)
          // The printer's queue has its own copy: don't keep customer names/addresses on disk.
          setTimeout(() => fs.rm(file, { force: true }, () => undefined), 60_000)
        } catch (err) {
          ctx.log('printing: the label did not get to the printer', err)
          notify(notPrinted(printer, err instanceof PartlyPrinted ? err : undefined))
          void shell.openPath(file)
        }
      })
    })
  }

  // Labels opened in a viewer (fallback) are kept for a day, then removed on the next start.
  const labelDir = path.join(app.getPath('temp'), 'haszno-labels')
  fs.readdir(labelDir, (err, names) => {
    if (err) return
    const cutoff = Date.now() - 24 * 3600_000
    for (const n of names) {
      const f = path.join(labelDir, n)
      fs.stat(f, (e, st) => {
        if (!e && st.mtimeMs < cutoff) fs.rm(f, { force: true }, () => undefined)
      })
    }
  })

  const target = session.defaultSession
  target.on('will-download', onWillDownload)

  return { busy: jobs.busy, dispose: () => void target.removeListener('will-download', onWillDownload) }
}
