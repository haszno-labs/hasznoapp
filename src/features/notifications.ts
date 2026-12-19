// Desktop notifications for new orders and customer/partner chat messages. Polls the haszno.com API from the
// main process with the default session's login cookies, so it also works while the window is hidden in the tray.
import * as path from 'node:path'
import { Notification, session } from 'electron'
import type { AppContext } from './context'
import {
  diffConversations,
  diffOrders,
  messageNotes,
  nextDelay,
  orderNotes,
  parseConversations,
  parseOrders,
  totalUnread,
  type Note,
} from './notifications-core'

export interface NotificationsOptions {
  setBadgeCount: (n: number) => void
}

export function installNotifications(ctx: AppContext, opts: NotificationsOptions): { dispose: () => void } {
  let timer: NodeJS.Timeout | null = null
  let failures = 0
  let running = false
  let disposed = false
  let seenOrders: Set<number> | null = null
  let seenConvs: Map<number, string> | null = null
  const live = new Set<Notification>() // keep references so notifications are not GC'd before click

  async function getJson(apiPath: string): Promise<{ status: number; json: unknown }> {
    const res = await session.defaultSession.fetch(ctx.appOrigin + apiPath, {
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(20_000),
    })
    if (!res.ok) return { status: res.status, json: null }
    return { status: res.status, json: await res.json().catch(() => null) }
  }

  function windowActive(): boolean {
    const w = ctx.getWindow()
    return !!w && !w.isDestroyed() && w.isVisible() && !w.isMinimized() && w.isFocused()
  }

  function show(note: Note): void {
    if (!Notification.isSupported()) return
    const n = new Notification({ title: note.title, body: note.body, icon: path.join(ctx.assetsDir, 'icon.png') })
    live.add(n)
    n.on('click', () => {
      live.delete(n)
      ctx.navigate(ctx.appOrigin + note.route)
    })
    n.on('close', () => live.delete(n))
    n.show()
  }

  let generation = 0
  async function poll(): Promise<void> {
    if (running || disposed) return
    const gen = generation
    running = true
    let ok = false
    try {
      if (ctx.settings.get().notifications) {
        const [o, c] = await Promise.all([getJson('/api/orders'), getJson('/api/chat/conversations')])
        const orders = o.status === 200 ? parseOrders(o.json) : null
        const convs = c.status === 200 ? parseConversations(c.json) : null
        // Switched off (and re-baselined) while this poll was in flight: drop its results.
        if (gen !== generation) return
        const notes: Note[] = []
        if (orders) {
          const d = diffOrders(seenOrders, orders)
          seenOrders = d.seen
          notes.push(...orderNotes(d.fresh))
        }
        if (convs) {
          const d = diffConversations(seenConvs, convs)
          seenConvs = d.seen
          notes.push(...messageNotes(d.fresh))
          opts.setBadgeCount(totalUnread(convs))
        }
        if (!orders && !convs && [401, 403].includes(o.status) && [401, 403].includes(c.status)) {
          // Signed out: forget the old account's baseline so a different sign-in starts fresh.
          seenOrders = null
          seenConvs = null
          opts.setBadgeCount(0)
        }
        ok = !!orders || !!convs // 401/403 (signed out, demo) on both => back off quietly
        if (ok && !windowActive() && ctx.settings.get().notifications) for (const n of notes) show(n)
      }
    } catch (err) {
      ctx.log('notifications: poll failed', err)
    } finally {
      running = false
      failures = ok ? 0 : failures + 1
      schedule()
    }
  }

  function schedule(): void {
    if (timer) clearTimeout(timer)
    timer = null
    if (disposed || !ctx.settings.get().notifications) return
    timer = setTimeout(() => void poll(), nextDelay(failures))
  }

  const off = ctx.settings.onChange((s) => {
    if (s.notifications) {
      if (!timer && !running) {
        failures = 0
        void poll()
      }
    } else {
      if (timer) clearTimeout(timer)
      timer = null
      generation += 1
      seenOrders = null // re-baseline when switched on again, so nothing old pops up
      seenConvs = null
      opts.setBadgeCount(0)
    }
  })

  const offAccount = ctx.onAccountChange(() => {
    generation += 1
    seenOrders = null
    seenConvs = null
    opts.setBadgeCount(0)
    failures = 0
    if (!running && ctx.settings.get().notifications) void poll()
  })

  ctx.registerSettingsItems(() => [
    {
      label: 'Értesítések (új rendelés, üzenet)',
      type: 'checkbox',
      checked: ctx.settings.get().notifications,
      click: (item) => {
        ctx.settings.set({ notifications: item.checked })
        ctx.refreshMenus()
      },
    },
  ])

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
