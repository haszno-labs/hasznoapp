// Adapted from stablyai/orca (MIT, Copyright (c) 2026 Lovecast Inc.)
import * as nodeFs from 'node:fs'
import * as path from 'node:path'

// User-writable PATH entries cannot be trusted for privileged package installation.
export const TRUSTED_EXECUTABLE_DIRECTORIES = ['/usr/bin', '/bin', '/usr/sbin', '/sbin']

const DEB_MANAGERS: { name: string; args: string[] }[] = [
  { name: 'apt', args: ['-o', 'Binary::file::APT::Sandbox::User=root', 'install', '--'] },
  { name: 'dpkg', args: ['-i', '--'] }
]

// These tools lack `--` support; absolute package paths prevent option injection.
const RPM_MANAGERS: { name: string; args: string[] }[] = [
  { name: 'zypper', args: ['--no-refresh', 'install', '--allow-unsigned-rpm', '-f'] },
  { name: 'dnf', args: ['install', '--nogpgcheck'] },
  { name: 'yum', args: ['install', '--nogpgcheck'] },
  { name: 'rpm', args: ['-Uvh'] }
]

export type InstallCommandResult =
  | { ok: true; command: string }
  | { ok: false; reason: 'no-sudo' | 'no-package-manager' | 'invalid-package-path' }

export type ResolveExecutable = (name: string) => string | null

export function resolveTrustedExecutable(name: string): string | null {
  for (const dir of TRUSTED_EXECUTABLE_DIRECTORIES) {
    const candidate = path.posix.join(dir, name)
    try {
      const st = nodeFs.statSync(candidate)
      if (st.isFile() && (st.mode & 0o111) !== 0) return candidate
    } catch {
      // not here
    }
  }
  return null
}

/** POSIX single-quote: wrap in '...', encode each embedded ' as '\'' . */
export function shellQuote(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`
}

/** Builds a command for the user to run and confirm themselves (no -y). */
export function buildLinuxInstallCommand(
  packageType: 'deb' | 'rpm',
  packagePath: string,
  resolve: ResolveExecutable = resolveTrustedExecutable
): InstallCommandResult {
  if (!path.posix.isAbsolute(packagePath) || packagePath.includes('\0')) {
    return { ok: false, reason: 'invalid-package-path' }
  }
  const sudo = resolve('sudo')
  if (!sudo) return { ok: false, reason: 'no-sudo' }
  for (const m of packageType === 'deb' ? DEB_MANAGERS : RPM_MANAGERS) {
    const managerPath = resolve(m.name)
    if (!managerPath) continue
    return { ok: true, command: [sudo, managerPath, ...m.args, shellQuote(packagePath)].join(' ') }
  }
  return { ok: false, reason: 'no-package-manager' }
}
