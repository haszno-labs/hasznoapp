// One-click .deb install through pkexec (the system asks for the password). The copyable command stays the fallback.
import { execFile } from 'node:child_process'
import * as nodeFs from 'node:fs'
import { homedir } from 'node:os'
import * as path from 'node:path'
import type { UpdateStatus } from './types'

export const PKEXEC = '/usr/bin/pkexec'
export const APT_GET = '/usr/bin/apt-get'

/** Haszno-<version>-<arch>.deb, see linux.artifactName in electron-builder.yml. */
const DEB_NAME = /^Haszno-\d+\.\d+\.\d+(-[0-9A-Za-z.]+)?-(amd64|arm64|armv7l)\.deb$/

/** electron-updater's download directory: <cache>/<updaterCacheDirName>/pending. */
export function debPendingDir(env: Record<string, string | undefined> = process.env, home: string = homedir()): string {
  return path.posix.join(env.XDG_CACHE_HOME || path.posix.join(home, '.cache'), 'hasznoapp-updater', 'pending')
}

export interface DebDeps {
  pendingDir?: string
  exists?: (file: string) => boolean
  /** lstat: a symlink is not a regular file. */
  isRegularFile?: (file: string) => boolean
  /** Resolves with the exit code; anything that is not a number counts as a failure. */
  run?: (file: string, args: string[]) => Promise<number>
}

function lstatIsFile(file: string): boolean {
  try {
    return nodeFs.lstatSync(file).isFile()
  } catch {
    return false
  }
}

function runExecFile(file: string, args: string[]): Promise<number> {
  return new Promise((resolve) => {
    // No timeout: the password window waits for the user, and a half-done install must not be killed.
    execFile(file, args, { maxBuffer: 16 * 1024 * 1024 }, (err) => {
      resolve(!err ? 0 : typeof err.code === 'number' ? err.code : -1)
    })
  })
}

/** True when this exact file may be handed to pkexec, and pkexec + apt-get are there. */
export function canInstallDeb(file: string, deps: DebDeps = {}): boolean {
  const exists = deps.exists ?? nodeFs.existsSync
  const isRegularFile = deps.isRegularFile ?? lstatIsFile
  const dir = deps.pendingDir ?? debPendingDir()
  return (
    path.posix.isAbsolute(file) &&
    !file.includes('\0') &&
    path.posix.normalize(file) === file &&
    path.posix.dirname(file) === dir &&
    DEB_NAME.test(path.posix.basename(file)) &&
    isRegularFile(file) &&
    exists(PKEXEC) &&
    exists(APT_GET)
  )
}

export type DebInstallResult = 'installed' | 'cancelled' | 'failed'

export async function installDeb(file: string, deps: DebDeps = {}): Promise<DebInstallResult> {
  // Checked again at the moment of installing, not only when the download finished.
  if (!canInstallDeb(file, deps)) return 'failed'
  const code = await (deps.run ?? runExecFile)(PKEXEC, [APT_GET, 'install', '-y', '--', file])
  if (code === 0) return 'installed'
  return code === 126 ? 'cancelled' : 'failed'
}

const MESSAGES: Record<Exclude<DebInstallResult, 'installed'>, string> = {
  cancelled: 'A telepítés megszakadt.',
  failed: 'A telepítés nem sikerült.'
}

type Downloaded = Extract<UpdateStatus, { state: 'downloaded' }>

export interface DebStepDeps {
  install?: (file: string) => Promise<DebInstallResult>
  restart?: () => void
}

/** Restart into the freshly installed version: visible window, and no old deep link replayed. */
function relaunchApp(): void {
  const { app } = require('electron') as typeof import('electron')
  app.relaunch({ args: process.argv.slice(1).filter((a) => a !== '--hidden' && !a.startsWith('haszno:')) })
  app.quit()
}

/** The card's button for a downloaded .deb: first „Telepítés”, after a successful install „Újraindítás”. */
export async function debInstallStep(
  status: Downloaded,
  file: string,
  setStatus: (next: UpdateStatus) => void,
  deps: DebStepDeps = {}
): Promise<void> {
  if (status.installing) return
  if (status.installed) return (deps.restart ?? relaunchApp)()
  if (!status.canInstall) return
  setStatus({ ...status, installing: true, installError: undefined })
  const result = await (deps.install ?? installDeb)(file)
  setStatus(
    result === 'installed'
      ? { ...status, installed: true, installError: undefined }
      : { ...status, installError: MESSAGES[result] }
  )
}
