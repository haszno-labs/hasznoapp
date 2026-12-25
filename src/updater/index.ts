// Adapted from stablyai/orca (MIT, Copyright (c) 2026 Lovecast Inc.)
import type { AppUpdater, ProgressInfo, UpdateDownloadedEvent, UpdateInfo } from 'electron-updater'
import { canInstallDeb, debInstallStep, installDeb } from './linux-deb-install'
import { buildLinuxInstallCommand } from './linux-install-command'
import { readLinuxPackageType } from './linux-package-type'
import { channelFlags, type UpdateChannel } from './rollout'
import { createScheduler } from './scheduling'
import type { LinuxPackageType, Updater, UpdateStatus } from './types'

export interface UpdaterOptions {
  /** Defaults to app.isPackaged; dev builds never load electron-updater. */
  isPackaged?: boolean
  /** Override for tests/diagnostics. */
  loadAutoUpdater?: () => AppUpdater
  packageType?: LinuxPackageType
  /** 'beta' also offers GitHub prereleases (v0.3.0-beta.1). Default 'stable'. */
  channel?: UpdateChannel
  /** Set where the app cannot install updates itself: download() calls this with the new version instead. */
  manualDownload?: (version: string) => void
  /** True: a new version is downloaded without a click, where the app can install it itself. Asked at every check. */
  autoDownload?: () => boolean
  /** The new version is in place but the app did not quit (a page kept itself open): only restart, never install twice. */
  restart?: () => void
  /** Before installing: false when a page has unsaved changes. The Windows installer would close the app over them. */
  mayQuit?: () => Promise<boolean>
  /** The AppImage got a new file name with the new version. */
  moved?: () => void
  log?: (message: string, err?: unknown) => void
}

const selfInstalls = (t: LinuxPackageType): boolean => t === 'AppImage' || t === 'nsis'

// Lazy so dev (unpackaged) runs never touch electron-updater.
function defaultLoadAutoUpdater(): AppUpdater {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return (require('electron-updater') as typeof import('electron-updater')).autoUpdater
}

export function createUpdater(opts: UpdaterOptions = {}): Updater {
  // Lazy so plain-node unit tests never load 'electron'.
  const isPackaged =
    opts.isPackaged ?? (require('electron') as typeof import('electron')).app.isPackaged
  const log = opts.log ?? ((m, e) => console.warn(`[updater] ${m}`, e ?? ''))
  const listeners = new Set<(s: UpdateStatus) => void>()
  let status: UpdateStatus = { state: 'idle' }
  let autoUpdater: AppUpdater | null = null
  let channel: UpdateChannel = opts.channel ?? 'stable'
  const applyChannel = (u: AppUpdater): void => {
    const f = channelFlags(channel)
    u.allowPrerelease = f.allowPrerelease
    u.allowDowngrade = f.allowDowngrade
  }
  let packageType: LinuxPackageType = 'unknown'
  let quitRequested = false
  let userInitiated = false
  let inflight: Promise<boolean> | null = null
  let installAfterDownload = false
  let quietDownload = false
  let debFile = ''
  let debSha512: string | undefined
  let quitTimer: NodeJS.Timeout | null = null
  /** Update already announced when a background check started; restored if that check fails. */
  let announcedBeforeCheck: Extract<UpdateStatus, { state: 'available' }> | null = null

  const setStatus = (next: UpdateStatus): void => {
    status = next
    for (const l of [...listeners]) {
      try {
        l(status)
      } catch (err) {
        log('status listener threw', err)
      }
    }
  }

  let errorCount = 0
  let installed = false
  let quitAt = 0
  /** Slow shutdowns (AppImage handoff) are normal: the card's own 15 s fallback comes first, the reset much later. */
  const QUIT_RETRY_AFTER_MS = 12_000
  const QUIT_GIVE_UP_MS = 45_000
  const setError = (err: unknown): void => {
    errorCount += 1
    installAfterDownload = false
    installed = false
    // A failed quit stopped the schedule: resume background checks.
    if (quitRequested) queueMicrotask(() => scheduler.start())
    // A failed attempt to quit must not block a genuine retry.
    quitRequested = false
    if (quitTimer) clearTimeout(quitTimer)
    quitTimer = null
    if (!userInitiated && announcedBeforeCheck && status.state !== 'downloading') {
      // Quiet background failure: keep the announced update visible.
      const prev = announcedBeforeCheck
      announcedBeforeCheck = null
      setStatus({ ...prev })
      return
    }
    announcedBeforeCheck = null
    const message = err instanceof Error ? err.message : String(err)
    setStatus({ state: 'error', message, userInitiated })
  }

  function init(): AppUpdater {
    if (autoUpdater) return autoUpdater
    const u = (opts.loadAutoUpdater ?? defaultLoadAutoUpdater)()
    packageType =
      opts.packageType ??
      (process.platform === 'win32' ? 'nsis' : undefined) ??
      readLinuxPackageType({ resourcesPath: process.resourcesPath, env: process.env })
    // Never electron-updater's own: the app downloads on a click, or by itself in 'update-available' below.
    u.autoDownload = false
    applyChannel(u)
    // deb/rpm need a user-confirmed privileged command.
    u.autoInstallOnAppQuit = selfInstalls(packageType)

    u.on('update-available', (info: UpdateInfo) => {
      announcedBeforeCheck = null
      // A check that was in flight when the user clicked "Frissítés" must not undo the download state.
      if (status.state === 'downloading' || status.state === 'downloaded' || quitRequested) return
      if (!opts.manualDownload && selfInstalls(packageType) && opts.autoDownload?.()) {
        status = { state: 'available', version: info.version }
        startDownload(info.version, !userInitiated)
        return
      }
      setStatus({ state: 'available', version: info.version, ...(opts.manualDownload ? { manual: true } : {}) })
    })
    u.on('update-not-available', () => {
      announcedBeforeCheck = null
      // Same guard as update-available: a check finishing mid-download must not show „naprakész”.
      if (status.state === 'downloading' || status.state === 'downloaded' || quitRequested) return
      setStatus({ state: 'not-available', userInitiated })
    })
    u.on('download-progress', (p: ProgressInfo) => {
      const version = status.state === 'available' || status.state === 'downloading' ? status.version : ''
      setStatus({ state: 'downloading', version, percent: Math.round(p.percent), ...(quietDownload ? { quiet: true } : {}) })
    })
    u.on('update-downloaded', (e: UpdateDownloadedEvent) => {
      const autoInstall = installAfterDownload
      installAfterDownload = false
      if (packageType === 'deb' || packageType === 'rpm') {
        const r = buildLinuxInstallCommand(packageType, e.downloadedFile)
        debFile = e.downloadedFile
        // The entry may be a full URL: compare the file name only.
        const name = debFile.slice(debFile.lastIndexOf('/') + 1)
        debSha512 = e.files?.find((f) => f.url.slice(f.url.lastIndexOf('/') + 1) === name)?.sha512
        setStatus({
          state: 'downloaded',
          version: e.version,
          packageType,
          installCommand: r.ok ? r.command : undefined,
          ...(packageType === 'deb' && debSha512 && canInstallDeb(debFile) ? { canInstall: true } : {})
        })
      } else if (autoInstall && selfInstalls(packageType)) {
        // Orca's UpdateCard: a download the user started ends in an automatic restart.
        setStatus({ state: 'downloaded', version: e.version, packageType, installing: true })
        const t = setTimeout(() => api.quitAndInstall(), 1200)
        t.unref?.()
      } else {
        setStatus({ state: 'downloaded', version: e.version, packageType })
      }
    })
    // The file got a new name: a later restart must start that one.
    u.on('appimage-filename-updated', (file: string) => {
      process.env.APPIMAGE = file
      opts.moved?.()
    })
    u.on('error', (err: Error) => {
      // A background check failing while a download runs must not replace the download state;
      // the download's own failure arrives through downloadUpdate()'s rejection.
      // Not counted: if it was really the download failing, downloadUpdate()'s rejection still reports it.
      if (inflight && (status.state === 'downloading' || status.state === 'downloaded')) {
        log('update error during download (check in flight)', err)
        return
      }
      setError(err)
    })
    autoUpdater = u
    return u
  }

  function startDownload(version: string, quiet: boolean): void {
    if (!autoUpdater) return
    quietDownload = quiet
    userInitiated = !quiet
    const errorsBefore = errorCount
    setStatus({ state: 'downloading', version, percent: 0, ...(quiet ? { quiet: true } : {}) })
    autoUpdater.downloadUpdate().catch((err: unknown) => {
      installAfterDownload = false
      if (errorCount === errorsBefore) setError(err)
    })
  }

  const busy = (): boolean => status.state === 'checking' || status.state === 'downloading'
  const canCheck = (): boolean =>
    !quitRequested && !busy() && status.state !== 'downloaded'

  /** Returns true when the check itself succeeded. */
  async function runCheck(initiatedByUser: boolean): Promise<boolean> {
    if (!isPackaged) {
      setStatus({ state: 'not-available', userInitiated: initiatedByUser })
      return true
    }
    if (inflight) return inflight
    if (!canCheck()) {
      // Already know about an update: re-announce it so "Frissítések keresése…" shows the card again.
      if (initiatedByUser && (status.state === 'downloaded' || status.state === 'downloading')) {
        quietDownload = false
        userInitiated = true
        setStatus(status.state === 'downloading' ? { state: 'downloading', version: status.version, percent: status.percent } : { ...status })
      }
      return true
    }
    userInitiated = initiatedByUser
    installAfterDownload = false
    const announced = status.state === 'available' ? status : null
    announcedBeforeCheck = initiatedByUser ? null : announced
    const errorsBefore = errorCount
    inflight = (async () => {
      try {
        const u = init()
        // Don't flash 'checking' over an already announced update.
        if (announced) {
          if (initiatedByUser) setStatus({ ...announced })
        } else {
          setStatus({ state: 'checking', userInitiated })
        }
        await u.checkForUpdates()
        announcedBeforeCheck = null
        return status.state !== 'error'
      } catch (err) {
        // electron-updater both emits 'error' and rejects: handle the failure once.
        if (status.state === 'downloading' || status.state === 'downloaded') log('update check failed during download', err)
        else if (errorCount === errorsBefore) setError(err)
        return false
      } finally {
        inflight = null
      }
    })()
    return inflight
  }

  const scheduler = createScheduler({
    canCheck,
    runCheck: () => runCheck(false)
  })

  /** Quits into the downloaded version. */
  function install(): void {
    if (!autoUpdater || status.state !== 'downloaded' || quitRequested && Date.now() - quitAt < QUIT_RETRY_AFTER_MS) return
    quitRequested = true
    // A failure must be seen, also after a download nobody asked for.
    userInitiated = true
    quitAt = Date.now()
    if (quitTimer) clearTimeout(quitTimer)
    scheduler.stop()
    // If the process is still alive shortly after, allow a genuine retry.
    quitTimer = setTimeout(() => {
      quitRequested = false
      quitTimer = null
      // Still running: drop the "installing" flag so the card offers the restart again.
      if (status.state === 'downloaded' && status.installing) setStatus({ ...status, installing: false })
      scheduler.start()
    }, QUIT_GIVE_UP_MS)
    quitTimer.unref?.()
    try {
      // A second install would delete the AppImage: its download has been moved into place already.
      if (installed) return opts.restart?.()
      const errorsBefore = errorCount
      // Windows: without the installer's own window.
      autoUpdater.quitAndInstall(status.packageType === 'nsis', true)
      installed = errorCount === errorsBefore
    } catch (err) {
      userInitiated = true
      setError(err)
    }
  }

  const api: Updater = {
    start() {
      if (!isPackaged) return
      scheduler.start()
    },
    stop() {
      scheduler.stop()
    },
    async checkNow() {
      await runCheck(true)
    },
    async checkQuietly() {
      await runCheck(false)
    },
    download() {
      if (!autoUpdater || status.state !== 'available' || quitRequested) return
      // The card stays as it is: it holds the instructions, and the button can be pressed again.
      if (opts.manualDownload) return opts.manualDownload(status.version)
      installAfterDownload = selfInstalls(packageType)
      // The user started this: its failure must be shown, and only once (electron-updater emits 'error' AND rejects).
      startDownload(status.version, false)
    },
    quitAndInstall() {
      if (!autoUpdater) return
      if (status.state === 'downloaded' && status.packageType === 'deb') {
        void debInstallStep(status, debFile, setStatus, {
          install: async (file) => {
            const result = await installDeb(file, debSha512)
            if (result !== 'installed') log(`deb install: ${result}`)
            return result
          }
        }).catch((err: unknown) => log('deb install failed', err))
        return
      }
      // A retry is allowed only once the first attempt clearly did not quit (the card offers it after 15 s).
      if (quitRequested && Date.now() - quitAt < QUIT_RETRY_AFTER_MS) return
      if (status.state !== 'downloaded' || !selfInstalls(status.packageType)) return
      if (opts.mayQuit) {
        void opts.mayQuit().catch(() => true).then((ok) => {
          if (ok) install()
          else if (status.state === 'downloaded' && status.installing) setStatus({ ...status, installing: false })
        })
      } else install()
    },
    setChannel(next) {
      if (next === channel) return
      channel = next
      if (autoUpdater) applyChannel(autoUpdater)
      // A stale announcement belongs to the old channel; re-check only when nothing is in progress.
      if (!busy() && status.state !== 'downloaded' && !quitRequested) {
        if (status.state === 'available') setStatus({ state: 'idle' })
        void runCheck(false)
      }
    },
    getStatus: () => status,
    onStatus(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    }
  }
  return api
}
