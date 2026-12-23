// Shared contract between the app shell (src/main.ts, src/menu.ts) and the updater (src/updater/*).
// Ported in spirit from stablyai/orca src/main/updater (MIT, Copyright (c) 2026 Lovecast Inc.).

export type UpdateStatus =
  | { state: 'idle' }
  | { state: 'checking'; userInitiated: boolean }
  | { state: 'not-available'; userInitiated: boolean }
  /** manual: the app cannot install it (macOS); download() only opens the installer in the browser. */
  | { state: 'available'; version: string; manual?: boolean }
  | { state: 'downloading'; version: string; percent: number }
  | { state: 'downloaded'; version: string; packageType: LinuxPackageType; installCommand?: string; installing?: boolean; canInstall?: boolean; installed?: boolean; installError?: string }
  | { state: 'error'; message: string; userInitiated: boolean }

/** AppImage updates itself; deb/rpm need a privileged package-manager command the user confirms. */
export type LinuxPackageType = 'AppImage' | 'deb' | 'rpm' | 'unknown'

export interface Updater {
  /** Starts the background schedule (first check shortly after launch, then every 24h). */
  start(): void
  stop(): void
  /** Menu/tray "Frissítések keresése". Resolves when the check settles. */
  checkNow(): Promise<void>
  /** Orca flow: the card's "Frissítés" button. Downloads, then restarts into the update (AppImage). */
  download(): void
  /** State 'downloaded': AppImage quits and installs; deb installs through pkexec, then restarts on the next call. */
  quitAndInstall(): void
  /** Switches stable/beta (beta = also GitHub prereleases); checks right away unless busy. */
  setChannel(channel: 'stable' | 'beta'): void
  getStatus(): UpdateStatus
  onStatus(listener: (status: UpdateStatus) => void): () => void
}
