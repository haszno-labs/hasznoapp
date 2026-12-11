// Adapted from stablyai/orca (MIT, Copyright (c) 2026 Lovecast Inc.)
import * as nodeFs from 'node:fs'
import * as path from 'node:path'
import type { LinuxPackageType } from './types'

export interface PackageTypeDeps {
  resourcesPath?: string
  env?: Record<string, string | undefined>
  readFile?: (file: string) => string
}

export function parsePackageTypeMarker(raw: string): LinuxPackageType | null {
  const value = raw.trim().toLowerCase()
  if (value === 'appimage') return 'AppImage'
  if (value === 'deb') return 'deb'
  if (value === 'rpm') return 'rpm'
  return null
}

/** Marker file `<resourcesPath>/package-type` (written at build time), then APPIMAGE env, else 'unknown'. */
export function readLinuxPackageType(deps: PackageTypeDeps = {}): LinuxPackageType {
  const env = deps.env ?? process.env
  const readFile = deps.readFile ?? ((f: string) => nodeFs.readFileSync(f, 'utf8'))
  const resourcesPath = deps.resourcesPath
  if (resourcesPath) {
    try {
      const parsed = parsePackageTypeMarker(readFile(path.join(resourcesPath, 'package-type')))
      if (parsed) return parsed
    } catch {
      // Missing marker: fall through to env detection.
    }
  }
  if (env.APPIMAGE) return 'AppImage'
  return 'unknown'
}
