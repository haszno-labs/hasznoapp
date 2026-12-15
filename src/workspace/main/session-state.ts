// What is remembered between two starts: terminals and races. Both files are read as untrusted input.
import * as path from 'node:path'
import type { Race, TerminalKind } from '../types'

/** sessionId: the Claude Code conversation. */
export interface SavedTerminal { worktreeId: string; path: string; kind: TerminalKind; title: string; sessionId: string | null }

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const isText = (v: unknown, max: number): v is string => typeof v === 'string' && v.length > 0 && v.length <= max

function readList(json: string, key: string): Record<string, unknown>[] {
  try {
    const data: unknown = JSON.parse(json)
    const list = isObject(data) && data.version === 1 ? data[key] : null
    return Array.isArray(list) ? list.filter(isObject) : []
  } catch { return [] }
}

export function parseSavedTerminals(json: string): SavedTerminal[] {
  return readList(json, 'terminals').flatMap((t): SavedTerminal[] => {
    const { worktreeId, path: dir, kind, title, sessionId } = t
    if (!isText(worktreeId, 4096) || !isText(dir, 4096) || !path.isAbsolute(dir)) return []
    if (kind !== 'shell' && kind !== 'claude' && kind !== 'codex') return []
    if (!isText(title, 80) || /[\u0000-\u001f\u007f-\u009f]/.test(title)) return []
    if (sessionId !== null && (typeof sessionId !== 'string' || !UUID.test(sessionId))) return []
    return [{ worktreeId, path: dir, kind, title, sessionId }]
  }).slice(0, 24)
}
export const stringifySavedTerminals = (terminals: readonly SavedTerminal[]): string => JSON.stringify({ version: 1, terminals })

/** Words for sh, joined with spaces later. The goal travels in the environment, never in the command. */
export function launchArgs(kind: TerminalKind, o: { resume: boolean; sessionId: string | null; settingsFile: string | null; hasPrompt: boolean }): string[] {
  const prompt = o.hasPrompt && !o.resume ? ['"$HASZNO_PROMPT"'] : []
  if (kind === 'codex') return ['codex', ...(o.resume ? ['resume', '--last'] : prompt)]
  if (kind === 'shell') return []
  return ['claude', ...(o.settingsFile ? ['--settings', `'${o.settingsFile.replaceAll("'", "'\\''")}'`] : []),
    ...(o.sessionId ? [o.resume ? '--resume' : '--session-id', o.sessionId] : []), ...prompt]
}

/** "Nagyobb kosár gomb!" → "nagyobb-kosar-gomb" */
export function raceSlug(goal: string): string {
  const all = goal.slice(0, 500).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
  if (all.length <= 32) return all || 'verseny'
  const cut = all.slice(0, 33)
  return cut.includes('-') ? cut.slice(0, cut.lastIndexOf('-')) : cut.slice(0, 32)
}

export function parseRaces(json: string): Race[] {
  return readList(json, 'races').flatMap((r): Race[] => {
    const { id, projectId, goal, createdAt, winnerId } = r
    if (!isText(id, 100) || !isText(projectId, 4096) || !isText(goal, 4000) || !isText(createdAt, 40) || Number.isNaN(Date.parse(createdAt))) return []
    const raw: unknown[] = Array.isArray(r.entries) ? r.entries : []
    const entries = raw.filter(isObject).flatMap((e): Race['entries'] =>
      isText(e.worktreeId, 4096) && isText(e.branch, 300) && (e.kind === 'claude' || e.kind === 'codex') ? [{ worktreeId: e.worktreeId, branch: e.branch, kind: e.kind }] : [])
    if (entries.length < 1 || entries.length > 4 || entries.length !== raw.length) return []
    if (winnerId !== null && !entries.some((e) => e.worktreeId === winnerId)) return []
    return [{ id, projectId, goal, createdAt, entries, winnerId: winnerId as string | null }]
  }).slice(-50)
}
export const stringifyRaces = (races: readonly Race[]): string => JSON.stringify({ version: 1, races: races.slice(-50) })
