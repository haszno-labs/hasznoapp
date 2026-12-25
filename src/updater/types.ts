// Shared contract between the app shell (src/main.ts, src/menu.ts) and the updater (src/updater/*).
// Ported in spirit from stablyai/orca src/main/updater (MIT, Copyright (c) 2026 Lovecast Inc.).

export type UpdateStatus =
  | { state: 'idle' }
  | { state: 'checking'; userInitiated: boolean }
  | { state: 'not-available'; userInitiated: boolean }
  /** manual: the app cannot install it (macOS); download() only opens the installer in the browser. */
  | { state: 'available'; version: string; manual?: boolean }
  /** quiet: the app downloads it by itself in the background; nothing is shown until it is ready. */
  | { state: 'downloading'; version: string; percent: number; quiet?: boolean }
  | { state: 'downloaded'; version: string; packageType: LinuxPackageType; installCommand?: string; installing?: boolean; canInstall?: boolean; installed?: boolean; installError?: string }
  | { state: 'error'; message: string; userInitiated: boolean }

/** AppImage and nsis (the Windows installer) update themselves; deb/rpm need a privileged command the user confirms. */
export type LinuxPackageType = 'AppImage' | 'nsis' | 'deb' | 'rpm' | 'unknown'

export interface Updater {
  /** Starts the background schedule (first check shortly after launch, then every ten minutes). */
  start(): void
  stop(): void
  /** Menu/tray "Frissítések keresése". Resolves when the check settles. */
  checkNow(): Promise<void>
  /** The same as the background check, right now: nothing is shown unless there is something new. */
  checkQuietly(): Promise<void>
  /** Orca flow: the card's "Frissítés" button. Downloads, then restarts into the update (AppImage, Windows). */
  download(): void
  /** State 'downloaded': AppImage and Windows quit and installs; deb installs through pkexec, then restarts on the next call. */
  quitAndInstall(): void
  /** Switches stable/beta (beta = also GitHub prereleases); checks right away unless busy. */
  setChannel(channel: 'stable' | 'beta'): void
  getStatus(): UpdateStatus
  onStatus(listener: (status: UpdateStatus) => void): () => void
}
