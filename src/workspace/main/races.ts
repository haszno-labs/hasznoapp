// One goal, several agents, each in its own worktree; the owner picks the winner.
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { rename, writeFile } from 'node:fs/promises'
import * as path from 'node:path'
import type { Race, TerminalInfo, WorkspaceMainContext, WorktreeLookup } from '../types'
import { UserError } from './repos'
import { parseRaces, raceSlug, stringifyRaces } from './session-state'

export function installRaces(main: WorkspaceMainContext, lookup: WorktreeLookup, start: (o: { worktreeId: string; kind: 'claude' | 'codex'; prompt: string }) => Promise<TerminalInfo>): void {
  const file = path.join(main.userDataDir, 'workspace-races.json')
  let races: Race[] = []
  try { races = parseRaces(readFileSync(file, 'utf8')) } catch { /* none yet */ }
  async function save(next: Race[]): Promise<void> {
    await writeFile(`${file}.tmp`, stringifyRaces(next))
    await rename(`${file}.tmp`, file)
    races = next
  }
  const find = (id: unknown): Race => {
    const race = races.find((r) => r.id === id)
    if (!race) throw new UserError('Ez a verseny már nincs a listában.')
    return race
  }

  main.handle('races.list', (projectId) => races.filter((r) => r.projectId === projectId))
  main.handle('races.start', async (projectId, goalArg, kindsArg): Promise<Race> => {
    const goal = typeof goalArg === 'string' ? goalArg.trim().slice(0, 4000) : ''
    const kinds = Array.isArray(kindsArg) ? kindsArg.filter((k): k is 'claude' | 'codex' => k === 'claude' || k === 'codex') : []
    if (!goal) throw new UserError('Írd le, mit szeretnél.')
    if (kinds.length < 2 || kinds.length > 4) throw new UserError('Kettő és négy közötti ügynök indítható.')
    const id = randomUUID()
    const race: Race = { id, projectId: String(projectId), goal, createdAt: new Date().toISOString(), entries: [], winnerId: null }
    // One after the other: git locks the repository while it adds a worktree.
    for (const [i, kind] of kinds.entries()) {
      const w = await lookup.createWorktree(race.projectId, `verseny/${i + 1}-${raceSlug(goal)}-${id.slice(0, 4)}`)
      race.entries.push({ worktreeId: w.id, branch: w.branch, kind })
      // Saved after each step, so a worktree is never left behind without its race.
      await save([...races.filter((r) => r.id !== id), { ...race, entries: [...race.entries] }])
    }
    const prompt = `${goal}\n\nDolgozz önállóan ebben a munkapéldányban. Ne nyiss pull requestet, és ne tölts fel semmit. Ha kész vagy, foglald össze röviden, mit változtattál.`
    for (const e of race.entries) await start({ worktreeId: e.worktreeId, kind: e.kind, prompt })
    return race
  })
  main.handle('races.choose', async (raceId, worktreeId) => {
    const race = find(raceId)
    if (worktreeId !== null && !race.entries.some((e) => e.worktreeId === worktreeId)) throw new UserError('Hibás kérés.')
    await save(races.map((r) => r.id === race.id ? { ...r, winnerId: worktreeId as string | null } : r))
  })
  main.handle('races.forget', async (raceId) => {
    const race = find(raceId)
    await save(races.filter((r) => r.id !== race.id))
  })
}
