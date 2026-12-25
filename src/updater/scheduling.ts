// Adapted from stablyai/orca (MIT, Copyright (c) 2026 Lovecast Inc.)

export const FIRST_CHECK_DELAY_MS = 10_000
export const CHECK_INTERVAL_MS = 10 * 60 * 1000
export const RETRY_BASE_MS = 10 * 60 * 1000
export const RETRY_MAX_MS = 6 * 60 * 60 * 1000

/** Delay before the next retry after `consecutiveFailures` failed checks (10 min, 20 min, 40 min… 6h cap). */
export function backoffDelayMs(consecutiveFailures: number): number {
  const n = Math.max(1, Math.floor(consecutiveFailures))
  // Clamp the exponent so huge failure counts cannot overflow to Infinity.
  const exp = Math.min(n - 1, 16)
  return Math.min(RETRY_BASE_MS * 2 ** exp, RETRY_MAX_MS)
}

export interface SchedulerDeps {
  /** Runs one check; resolves true on success, false on failure. */
  runCheck: () => Promise<boolean>
  /** False while checking/downloading or after quitAndInstall was requested. */
  canCheck: () => boolean
  setTimer?: (fn: () => void, ms: number) => unknown
  clearTimer?: (handle: unknown) => void
}

export interface Scheduler {
  start(): void
  stop(): void
}

export function createScheduler(deps: SchedulerDeps): Scheduler {
  const setTimer = deps.setTimer ?? ((fn, ms) => setTimeout(fn, ms))
  const clearTimer = deps.clearTimer ?? ((h) => clearTimeout(h as NodeJS.Timeout))
  let handle: unknown = null
  let failures = 0
  let running = false

  const clear = (): void => {
    if (handle !== null) {
      clearTimer(handle)
      handle = null
    }
  }

  const arm = (ms: number): void => {
    clear()
    handle = setTimer(() => {
      handle = null
      void tick()
    }, ms)
    // Don't keep the process alive just for the update timer.
    ;(handle as { unref?: () => void } | null)?.unref?.()
  }

  const tick = async (): Promise<void> => {
    if (!running) return
    if (!deps.canCheck()) {
      // Busy: skip this round, try again on the normal cadence.
      arm(CHECK_INTERVAL_MS)
      return
    }
    let ok = false
    try {
      ok = await deps.runCheck()
    } catch {
      ok = false
    }
    if (!running) return
    if (ok) {
      failures = 0
      arm(CHECK_INTERVAL_MS)
    } else {
      failures += 1
      arm(backoffDelayMs(failures))
    }
  }

  return {
    start() {
      if (running) return
      running = true
      failures = 0
      arm(FIRST_CHECK_DELAY_MS)
    },
    stop() {
      running = false
      clear()
    }
  }
}
