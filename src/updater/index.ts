// Adapted from stablyai/orca (MIT, Copyright (c) 2026 Lovecast Inc.)
import { app } from 'electron'
import type { AppUpdater, ProgressInfo, UpdateDownloadedEvent, UpdateInfo } from 'electron-updater'
import { buildLinuxInstallCommand } from './linux-install-command'
import { readLinuxPackageType } from './linux-package-type'
import { createScheduler } from './scheduling'
import type { LinuxPackageType, Updater, UpdateStatus } from './types'

export interface UpdaterOptions {
  /** Defaults to app.isPackaged; dev builds never load electron-updater. */
  isPackaged?: boolean
  /** Override for tests/diagnostics. */
  loadAutoUpdater?: () => AppUpdater
  packageType?: LinuxPackageType
  log?: (message: string, err?: unknown) => void
}

// Lazy so dev (unpackaged) runs never touch electron-updater.
function defaultLoadAutoUpdater(): AppUpdater {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return (require('electron-updater') as typeof import('electron-updater')).autoUpdater
}

export function createUpdater(opts: UpdaterOptions = {}): Updater {
  const isPackaged = opts.isPackaged ?? app.isPackaged
  const log = opts.log ?? ((m, e) => console.warn(`[updater] ${m}`, e ?? ''))
  const listeners = new Set<(s: UpdateStatus) => void>()
  let status: UpdateStatus = { state: 'idle' }
  let autoUpdater: AppUpdater | null = null
  let packageType: LinuxPackageType = 'unknown'
  let quitRequested = false
  let userInitiated = false
  let inflight: Promise<boolean> | null = null
  let installAfterDownload = false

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

  const setError = (err: unknown): void => {
    const message = err instanceof Error ? err.message : String(err)
    setStatus({ state: 'error', message, userInitiated })
  }

  function init(): AppUpdater {
    if (autoUpdater) return autoUpdater
    const u = (opts.loadAutoUpdater ?? defaultLoadAutoUpdater)()
    packageType =
      opts.packageType ??
      readLinuxPackageType({ resourcesPath: process.resourcesPath, env: process.env })
    // Orca: announce first, download when the user clicks "Frissítés".
    u.autoDownload = false
    // Only AppImage can install itself silently; deb/rpm need a user-confirmed privileged command.
    u.autoInstallOnAppQuit = packageType === 'AppImage'

    u.on('update-available', (info: UpdateInfo) => {
      setStatus({ state: 'available', version: info.version })
    })
    u.on('update-not-available', () => {
      setStatus({ state: 'not-available', userInitiated })
    })
    u.on('download-progress', (p: ProgressInfo) => {
      const version = status.state === 'available' || status.state === 'downloading' ? status.version : ''
      setStatus({ state: 'downloading', version, percent: Math.round(p.percent) })
    })
    u.on('update-downloaded', (e: UpdateDownloadedEvent) => {
      if (packageType === 'deb' || packageType === 'rpm') {
        const r = buildLinuxInstallCommand(packageType, e.downloadedFile)
        setStatus({
          state: 'downloaded',
          version: e.version,
          packageType,
          installCommand: r.ok ? r.command : undefined
        })
      } else if (installAfterDownload && packageType === 'AppImage') {
        // Orca's UpdateCard: a download the user started ends in an automatic restart.
        setStatus({ state: 'downloaded', version: e.version, packageType, installing: true })
        setTimeout(() => api.quitAndInstall(), 1200)
      } else {
        setStatus({ state: 'downloaded', version: e.version, packageType })
      }
    })
    u.on('error', (err: Error) => {
      setError(err)
    })
    autoUpdater = u
    return u
  }

  const busy = (): boolean => status.state === 'checking' || status.state === 'downloading'
  const canCheck = (): boolean =>
    !quitRequested && !busy() && status.state !== 'downloaded' && status.state !== 'available'

  /** Returns true when the check itself succeeded. */
  async function runCheck(initiatedByUser: boolean): Promise<boolean> {
    if (!isPackaged) {
      setStatus({ state: 'not-available', userInitiated: initiatedByUser })
      return true
    }
    if (inflight) return inflight
    if (!canCheck()) {
      // Already know about an update: re-announce it so "Frissítések keresése…" shows the card again.
      if (initiatedByUser && status.state === 'available') setStatus({ ...status })
      return true
    }
    userInitiated = initiatedByUser
    inflight = (async () => {
      try {
        const u = init()
        setStatus({ state: 'checking', userInitiated })
        await u.checkForUpdates()
        return status.state !== 'error'
      } catch (err) {
        if (status.state !== 'error') setError(err)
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
    download() {
      if (!autoUpdater || status.state !== 'available' || quitRequested) return
      installAfterDownload = packageType === 'AppImage'
      setStatus({ state: 'downloading', version: status.version, percent: 0 })
      autoUpdater.downloadUpdate().catch((err: unknown) => {
        installAfterDownload = false
        userInitiated = true
        setError(err)
      })
    },
    quitAndInstall() {
      if (quitRequested || !autoUpdater) return
      if (status.state !== 'downloaded' || status.packageType !== 'AppImage') return
      quitRequested = true
      scheduler.stop()
      autoUpdater.quitAndInstall(false, true)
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
