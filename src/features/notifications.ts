// Desktop notifications: polls the haszno.com API from the main process with the default session's login cookies, so it
// also works while the window is hidden in the tray. What is news, and when it is told: notification-desk.ts.
import * as fs from 'node:fs'
import * as path from 'node:path'
import { app, Notification, session } from 'electron'
import type { AppContext } from './context'
import { createDesk, type Answer } from './notification-desk'
import { KINDS, KIND_NAMES } from './notification-kinds'
import { nextDelay, readyLabels, type Note } from './notifications-core'
import { QUIET_CHOICES, quietLabel } from './quiet-hours'

export interface NotificationsOptions {
  setBadgeCount: (n: number) => void
}

/** Kept for their buttons; the notification centre has them longer, but not without end. */
const MAX_LIVE = 50

export function installNotifications(ctx: AppContext, opts: NotificationsOptions): { dispose: () => void } {
  let timer: NodeJS.Timeout | null = null
  let failures = 0
  let running = false
  /** Asked for while one was running, whose answers are dropped: the next one follows at once. */
  let again = false
  let disposed = false
  /** This account may not see labels (or this server has none). */
  let noLabels = false
  const live = new Set<Notification>() // keep references so notifications are not GC'd before click
  const file = path.join(app.getPath('userData'), 'quiet-hours.json')

  async function getJson(apiPath: string, ms = 20_000): Promise<Answer> {
    const res = await session.defaultSession.fetch(ctx.appOrigin + apiPath, {
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(ms),
    })
    if (!res.ok) return { status: res.status, json: null }
    return { status: res.status, json: await res.json().catch(() => null) }
  }

  function windowActive(): boolean {
    const w = ctx.getWindow()
    return !!w && !w.isDestroyed() && w.isVisible() && !w.isMinimized() && w.isFocused()
  }

  /** The labels that are ready among these orders. Only reads: a label is never ordered from here. */
  async function labelsOf(ids: number[]): Promise<Map<number, string>> {
    if (!ids.length || noLabels) return new Map()
    const { status, json } = await getJson(`/api/fulfilment/one-click?ids=${ids.join(',')}`, 5000)
    noLabels = [401, 403, 404].includes(status)
    return readyLabels(json, ctx.appOrigin)
  }

  function show(note: Note, label: string | undefined): void {
    const { directLabelPrint, labelPrinter } = ctx.settings.get()
    const buttons: [string, () => void][] = [['Megnyitás', () => ctx.navigate(ctx.appOrigin + note.route)]]
    // The page's own label download: printing.ts sends it to the printer, or it is saved as usual.
    if (label) buttons.push([directLabelPrint && labelPrinter ? 'Címke nyomtatása' : 'Címke letöltése', () => session.defaultSession.downloadURL(label)])
    const n = new Notification({
      title: note.title, body: note.body, icon: path.join(ctx.assetsDir, 'icon.png'),
      // A desktop that shows no buttons leaves them out; the click on the notification stays.
      actions: buttons.map(([text]) => ({ type: 'button', text })),
    })
    live.add(n)
    if (live.size > MAX_LIVE) live.delete(live.values().next().value!)
    // It may stay on the screen after the first button: „Megnyitás” still works after the label.
    n.on('click', () => buttons[0]![1]())
    n.on('action', (e) => buttons[e.actionIndex]?.[1]())
    // Windows says „closed” also when it only moves to the notification centre: its buttons still work there.
    n.on('close', (e) => { if (e.reason !== 'timedOut' && e.reason !== 'applicationHidden') live.delete(n) })
    n.show()
  }

  const desk = createDesk({
    settings: ctx.settings.get,
    get: getJson,
    watching: windowActive,
    show(notes) {
      if (!Notification.isSupported()) return
      void labelsOf(notes.flatMap((note) => note.orderId ?? [])).catch(() => new Map<number, string>()).then((labels) => {
        for (const note of notes) show(note, labels.get(note.orderId ?? 0))
      })
    },
    setBadge: opts.setBadgeCount,
    now: () => new Date(),
    keep: {
      read() { try { return JSON.parse(fs.readFileSync(file, 'utf8')) } catch { return null } },
      write(kept) {
        try {
          if (kept) fs.writeFileSync(file, JSON.stringify(kept), { mode: 0o600 })
          else fs.rmSync(file, { force: true })
        } catch (err) {
          ctx.log('notifications: the counts are not kept', err)
        }
      },
    },
  })

  async function poll(): Promise<void> {
    if (disposed || !ctx.settings.get().notifications) return
    if (running) {
      again = true
      return
    }
    running = true
    again = false
    let ok = false
    try {
      ok = await desk.poll()
    } catch (err) {
      ctx.log('notifications: poll failed', err)
    } finally {
      running = false
      failures = ok ? 0 : failures + 1
      if (again) void poll()
      else schedule()
    }
  }

  function schedule(): void {
    if (timer) clearTimeout(timer)
    timer = null
    if (disposed || !ctx.settings.get().notifications) return
    timer = setTimeout(() => void poll(), nextDelay(failures))
  }

  let on = ctx.settings.get().notifications
  const off = ctx.settings.onChange((s) => {
    if (s.notifications === on) return
    on = s.notifications
    if (on) {
      failures = 0
      void poll()
    } else {
      if (timer) clearTimeout(timer)
      timer = null
      desk.stop() // nothing old pops up when it is switched on again
    }
  })

  const offAccount = ctx.onAccountChange((id) => {
    noLabels = false
    desk.accountChanged(id)
    failures = 0
    void poll()
  })

  ctx.registerSettingsItems(() => {
    const s = ctx.settings.get()
    return [{
      label: 'Értesítések',
      submenu: [
        {
          label: 'Értesítések bekapcsolva', type: 'checkbox', checked: s.notifications,
          click: (item) => { ctx.settings.set({ notifications: item.checked }); ctx.refreshMenus() },
        },
        { type: 'separator' },
        ...KIND_NAMES.map((kind) => ({
          label: KINDS[kind].label, type: 'checkbox' as const, checked: s[KINDS[kind].setting], enabled: s.notifications,
          click: (item: Electron.MenuItem) => { ctx.settings.set({ [KINDS[kind].setting]: item.checked }); ctx.refreshMenus() },
        })),
        { type: 'separator' },
        {
          label: `Csendes órák: ${quietLabel(s.quietHours).toLowerCase()}`, enabled: s.notifications,
          submenu: QUIET_CHOICES.map((choice) => ({
            label: quietLabel(choice), type: 'radio' as const, checked: s.quietHours === choice,
            click: () => { ctx.settings.set({ quietHours: choice }); ctx.refreshMenus() },
          })),
        },
      ],
    }]
  })

  void poll()

  return {
    dispose() {
      disposed = true
      off()
      offAccount()
      if (timer) clearTimeout(timer)
      timer = null
    },
  }
}
