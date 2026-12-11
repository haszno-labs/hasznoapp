// Electron wiring for the weekly Google Ads review: settings menu, wake/start/timer checks, desktop notification.
// All decisions live in ads-weekly.ts / ads-schedule-logic.ts (tested); this file only connects them to the app.
import { Notification, powerMonitor } from 'electron'
import * as path from 'node:path'
import type { AppContext } from '../context'
import type { DiagRow } from '../diagnostics-logic'
import { notificationBody, type AdsInfo } from './ads-logic'
import { DAY_NAMES } from './ads-schedule-logic'
import { createWeeklyScheduler, runWeeklyReview, type GateResult } from './ads-weekly'
import type { WeeklyStore, WeeklySummary } from './ads-weekly-store'
import type { AgentSession } from './types'

export interface AdsWeeklyDeps {
  store: WeeklyStore
  /** Signed in to haszno.com (null = could not be checked). */
  isSignedIn(): Promise<boolean | null>
  isPaired(): boolean
  adsInfo(fresh: boolean): Promise<AdsInfo>
  /** A read-scope, ads-only session for the unattended run; null when the adapter / token is missing. */
  createReadSession(adsCommand: string): Promise<AgentSession | null>
  showSummary(): void
}

const CHECK_EVERY_MS = 15 * 60_000
const START_DELAY_MS = 45_000

export function installAdsWeekly(ctx: AppContext, deps: AdsWeeklyDeps): { rows(): DiagRow[]; dispose(): void } {
  const schedule = () => {
    const s = ctx.settings.get()
    return { enabled: s.adsWeeklyEnabled, day: s.adsWeeklyDay, hour: s.adsWeeklyHour }
  }
  const live = new Set<Notification>()

  function notify(summary: WeeklySummary): void {
    if (!Notification.isSupported()) return
    const n = new Notification({ title: 'Haszno', body: notificationBody(summary.count), icon: path.join(ctx.assetsDir, 'icon.png') })
    live.add(n)
    n.on('click', () => { live.delete(n); deps.showSummary() })
    n.on('close', () => live.delete(n))
    n.show()
  }

  async function gate(): Promise<GateResult> {
    if (!deps.isPaired()) return { ok: false, reason: 'nincs párosított Haszno-fiók' }
    const signedIn = await deps.isSignedIn()
    if (signedIn === null) return { ok: false, reason: 'a bejelentkezés nem ellenőrizhető (nincs hálózat?)' }
    if (!signedIn) return { ok: false, reason: 'nincs bejelentkezve a haszno.com-ra' }
    const ads = await deps.adsInfo(true)
    if (ads.state !== 'ready' || !ads.path) return { ok: false, reason: 'a Google Ads nem elérhető (haszno CLI / beállítás)' }
    return { ok: true }
  }

  const scheduler = createWeeklyScheduler({
    now: () => new Date(),
    schedule,
    store: deps.store,
    gate,
    log: (m) => ctx.log(m),
    notify,
    async run() {
      const ads = await deps.adsInfo(false)
      const adsCommand = ads.path
      if (ads.state !== 'ready' || !adsCommand) return { ok: false, reason: 'A Google Ads nem elérhető.' }
      return runWeeklyReview({ createSession: () => deps.createReadSession(adsCommand) })
    },
  })

  const check = (): void => {
    void scheduler.check().catch((err) => ctx.log('A heti Google Ads ütemező hibát jelzett.', err))
  }
  const startTimer = setTimeout(check, START_DELAY_MS)
  const interval = setInterval(check, CHECK_EVERY_MS)
  // The machine slept through the slot: check as soon as it wakes (one catch-up run at most).
  powerMonitor.on('resume', check)
  powerMonitor.on('unlock-screen', check)
  const off = ctx.settings.onChange(check)

  ctx.registerSettingsItems(() => {
    const s = ctx.settings.get()
    return [{
      label: 'Heti Google Ads áttekintés',
      submenu: [
        {
          label: 'Bekapcsolva', type: 'checkbox', checked: s.adsWeeklyEnabled,
          click: (item) => { ctx.settings.set({ adsWeeklyEnabled: item.checked }); ctx.refreshMenus() },
        },
        {
          label: 'Nap',
          submenu: [1, 2, 3, 4, 5, 6, 0].map((day) => ({
            label: DAY_NAMES[day][0].toUpperCase() + DAY_NAMES[day].slice(1), type: 'radio' as const, checked: s.adsWeeklyDay === day,
            click: () => { ctx.settings.set({ adsWeeklyDay: day }); ctx.refreshMenus() },
          })),
        },
        {
          label: 'Óra',
          submenu: Array.from({ length: 24 }, (_, hour) => ({
            label: `${hour}:00`, type: 'radio' as const, checked: s.adsWeeklyHour === hour,
            click: () => { ctx.settings.set({ adsWeeklyHour: hour }); ctx.refreshMenus() },
          })),
        },
      ],
    }]
  })

  return {
    rows(): DiagRow[] {
      const s = ctx.settings.get()
      const state = deps.store.get()
      const when = (t: number | null) => (t === null ? 'még nem volt' : new Date(t).toLocaleString('hu-HU'))
      return [
        { label: 'Heti áttekintés', value: s.adsWeeklyEnabled ? `be — ${DAY_NAMES[s.adsWeeklyDay]} ${s.adsWeeklyHour}:00` : 'ki' },
        { label: 'Utolsó futás', value: when(state.summary?.at ?? null) },
        { label: 'Utolsó esemény', value: state.note ? `${new Date(state.note.at).toLocaleString('hu-HU')} — ${state.note.text}` : 'nincs' },
      ]
    },
    dispose() {
      clearTimeout(startTimer)
      clearInterval(interval)
      powerMonitor.removeListener('resume', check)
      powerMonitor.removeListener('unlock-screen', check)
      off()
    },
  }
}
