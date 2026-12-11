// Pure logic of the RAM saver: when to unload the page while the window is hidden, and what to restore.
// No electron import; timers are injected so tests can drive a fake clock.

export interface Scheduler {
  set(fn: () => void, ms: number): unknown
  clear(handle: unknown): void
}

export const realScheduler: Scheduler = {
  set: (fn, ms) => {
    const t = setTimeout(fn, ms)
    t.unref?.()
    return t
  },
  clear: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
}

export const UNLOAD_CHOICES: { minutes: number; label: string }[] = [
  { minutes: 0, label: 'Ki' },
  { minutes: 5, label: '5 perc után' },
  { minutes: 15, label: '15 perc után' },
  { minutes: 60, label: '60 perc után' },
]

export const BLANK_URL = 'about:blank'

/** URL to reload on show: the current page if it is http(s), else the app URL (offline/data: page, blank). */
export function urlToRemember(current: string, appUrl: string): string {
  return /^https?:\/\//i.test(current) ? current : appUrl
}

export interface UnloadActions {
  /** Current page URL of the window ('' if none). */
  currentUrl(): string
  /** Free the page: remember url, load about:blank. */
  unload(rememberedUrl: string): void
  /** Load the remembered url again. */
  restore(rememberedUrl: string): void
  /** Toggle background throttling of the page. */
  setThrottling(on: boolean): void
}

export interface UnloadController {
  onHide(minutes: number): void
  onShow(): void
  /** Settings changed while the window may be hidden. */
  onMinutesChanged(minutes: number): void
  isUnloaded(): boolean
  /** A new destination was requested: don't restore the old page on show. */
  forget(): void
  dispose(): void
}

export function createUnloadController(actions: UnloadActions, appUrl: string, scheduler: Scheduler = realScheduler): UnloadController {
  let timer: unknown = null
  let hidden = false
  let remembered: string | null = null

  const clearTimer = (): void => {
    if (timer !== null) scheduler.clear(timer)
    timer = null
  }
  const arm = (minutes: number): void => {
    clearTimer()
    if (!hidden || remembered !== null || !(minutes > 0)) return
    timer = scheduler.set(() => {
      timer = null
      if (!hidden || remembered !== null) return
      remembered = urlToRemember(actions.currentUrl(), appUrl)
      actions.unload(remembered)
    }, minutes * 60_000)
  }

  return {
    onHide(minutes) {
      hidden = true
      actions.setThrottling(true)
      arm(minutes)
    },
    onShow() {
      hidden = false
      clearTimer()
      // Leave Electron's default (throttling on): it only bites while the page is hidden/occluded anyway.
      if (remembered !== null) {
        const url = remembered
        remembered = null
        actions.restore(url)
      }
    },
    onMinutesChanged(minutes) {
      arm(minutes)
    },
    isUnloaded: () => remembered !== null,
    forget() {
      remembered = null
    },
    dispose: clearTimer,
  }
}
