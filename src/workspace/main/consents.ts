// „Mi hiányzik még?”: which of Claude Code's own questions still wait for the owner, per project folder. It only reads
// Claude's settings file, and only two things of it. These are the person's safety questions: never written here, never
// answered for them.
import { readFile, realpath } from 'node:fs/promises'
import * as path from 'node:path'
import type { ClaudeConsents, Project } from '../types'

type Settings = { oauthAccount?: unknown; projects?: Record<string, { hasTrustDialogAccepted?: unknown } | undefined> }

/** A trusted folder covers what is inside it, as in Claude Code. */
function trusted(known: NonNullable<Settings['projects']>, dir: string): boolean {
  for (let at = dir; ; at = path.dirname(at)) {
    if (known[at]?.hasTrustDialogAccepted === true) return true
    if (path.dirname(at) === at) return false
  }
}

/** config: CLAUDE_CONFIG_DIR of the app's terminals, when set. null: the file is there, but cannot be read. */
export async function claudeConsents(projects: readonly Project[], config: string | undefined, home: string): Promise<ClaudeConsents | null> {
  let settings: Settings
  try {
    settings = JSON.parse(await readFile(path.join(config || home, '.claude.json'), 'utf8')) as Settings
    if (!settings || typeof settings !== 'object') return null
  } catch (err) {
    // No file yet: Claude Code has never been started here.
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') return null
    settings = {}
  }
  const known = settings.projects ?? {}
  const folders = await Promise.all(projects.map(async (p) => ({
    projectId: p.id, name: p.name, trusted: trusted(known, p.path) || trusted(known, await realpath(p.path).catch(() => p.path))
  })))
  return { signedIn: !!settings.oauthAccount, folders }
}
