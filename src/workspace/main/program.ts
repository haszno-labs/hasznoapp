import { statSync } from 'node:fs'
import * as path from 'node:path'

/**
 * What to start for a program known by its name. Windows looks in the working folder before PATH, and here that is a
 * repository: its own files must not pass for git or gh. Null when PATH has no such program.
 */
export function programFile(name: string, env: NodeJS.ProcessEnv = process.env, platform: NodeJS.Platform = process.platform): string | null {
  if (platform !== 'win32') return name
  for (const entry of (env.PATH ?? '').split(';')) {
    const dir = entry.trim().replace(/^"(.*)"$/, '$1')
    if (!path.win32.isAbsolute(dir)) continue
    const file = path.join(dir, `${name}.exe`)
    try { if (statSync(file).isFile()) return file } catch { /* not here */ }
  }
  return null
}
