// The plan under way, so that it can go on after a restart of the app. What is kept is where each step stood and what it
// takes to go on, never the owner's yes: whatever is read from here stands behind a new card. A file that is damaged, of
// another account, run or shop, or whose yes is older than a day is no plan at all.
import { rmSync } from 'node:fs'
import * as path from 'node:path'
import type { BlueCheck, BluePlanStep, BlueRun } from '../../types'
import type { CheckMark } from './check'
import { isObject } from './logic'
import type { MachineAgent } from './machine'
import type { FolderRequest } from './machine-folder'
import { isAccount, readJson, writeJson } from './memory'
import type { MadeTree } from './tree'

export const KEPT_MS = 24 * 3_600_000
const FILE_MAX = 2_000_000

type Shown = NonNullable<BlueRun['plan']>['steps'][number]
export interface KeptStep {
  step: BluePlanStep
  state: Shown['state']
  agent: string | null
  check?: BlueCheck
  /** Written before its agent is opened or gets the task: whoever finds this without an agent cannot know whether it began. */
  opening?: true
  /** The agent's own process: the same panel may hold another one by now. */
  pid?: number
  /** It was stopped in the middle, so it does not count as done. */
  halted?: true
  /** The work tree when the step began, and when its check was made. */
  mark?: CheckMark | null
  seen?: CheckMark | null
  tree?: MadeTree
  made?: { asked: boolean; common?: string }
  folder?: { request: FolderRequest; identity: string; trustFolder?: boolean }
  /** The open agent the step was for. */
  target?: MachineAgent
}
export interface KeptPlan { run: string; shop: string; /** When the owner last said yes. */ at: number; title: string; steps: KeptStep[] }

export interface PlanStore {
  /** null: nothing that may go on. */
  read(account: string, of: { run: string; shop: string; now: number }): KeptPlan | null
  /** false only when an older state is left on the disk and could be taken for the present one. */
  write(account: string, plan: KeptPlan): boolean
  remove(account: string): boolean
}

const STATES = ['waiting', 'working', 'done', 'failed']
const text = (v: unknown): v is string => typeof v === 'string' && v.length > 0
const maybe = (v: unknown, is: (v: unknown) => boolean): boolean => v === undefined || is(v)
const flag = (v: unknown): boolean => v === undefined || v === true
const isPid = (v: unknown): boolean => Number.isInteger(v) && (v as number) > 0
const isMark = (v: unknown): boolean => v === null || (isObject(v) && text(v.top) && (v.head === null || text(v.head)) && isObject(v.dirty) && Object.values(v.dirty).every((x) => typeof x === 'string'))
const isStep = (v: unknown, i: number): boolean => isObject(v) && text(v.name) && (v.program === 'claude' || v.program === 'codex') && typeof v.folder === 'string' && text(v.task) &&
  maybe(v.account, text) && maybe(v.agent, text) && maybe(v.panel, (x) => typeof x === 'string') && flag(v.ownTree) && flag(v.inFolder) &&
  maybe(v.after, (a) => Array.isArray(a) && a.every((n) => Number.isInteger(n) && n >= 0 && n < i))
const isKept = (v: unknown, i: number): boolean => isObject(v) && isStep(v.step, i) && STATES.includes(v.state as string) && (v.agent === null || text(v.agent)) && flag(v.opening) && flag(v.halted) &&
  maybe(v.pid, isPid) && maybe(v.mark, isMark) && maybe(v.seen, isMark) &&
  maybe(v.check, (c) => isObject(c) && (c.ok === null || typeof c.ok === 'boolean') && typeof c.files === 'number' && typeof c.text === 'string') &&
  maybe(v.tree, (t) => isObject(t) && text(t.path) && text(t.branch) && text(t.common) && text(t.root)) &&
  maybe(v.made, (m) => isObject(m) && typeof m.asked === 'boolean' && maybe(m.common, text)) &&
  maybe(v.folder, (f) => isObject(f) && isObject(f.request) && text(f.request.folder) && typeof f.identity === 'string' && maybe(f.trustFolder, (x) => typeof x === 'boolean')) &&
  maybe(v.target, (t) => isObject(t) && text(t.id) && (t.kind === 'claude' || t.kind === 'codex') && isPid(t.pid))

export function createPlanStore(deps: { dir: string; log(message: string, err: unknown): void; /** For tests: a full disk. */ write?: typeof writeJson }): PlanStore {
  const file = (account: string): string => path.join(deps.dir, `plan-${account}.json`)
  function remove(account: string): boolean {
    if (!isAccount(account)) return true
    try { rmSync(file(account), { force: true }); return true } catch (err) { deps.log('blue: plan file', err); return false }
  }
  return {
    read(account, of) {
      const v = isAccount(account) ? readJson(file(account), FILE_MAX) : null
      if (!isObject(v) || v.version !== 1 || v.account !== account || v.run !== of.run || v.shop !== of.shop || !text(v.title)) return null
      // One from the future says nothing of its age.
      if (typeof v.at !== 'number' || !(of.now - v.at >= 0 && of.now - v.at <= KEPT_MS)) return null
      if (!Array.isArray(v.steps) || v.steps.length < 1 || v.steps.length > 6 || !v.steps.every(isKept)) return null
      return { run: of.run, shop: of.shop, at: v.at, title: v.title, steps: v.steps as KeptStep[] }
    },
    write(account, plan) {
      if (!isAccount(account)) return true
      try { (deps.write ?? writeJson)(file(account), { version: 1, account, ...plan }, FILE_MAX); return true } catch (err) {
        deps.log('blue: plan file', err)
        // Without a file nothing goes on after a restart; an old one could open an agent twice. Deleting works on a full disk too.
        return remove(account)
      }
    },
    remove
  }
}

export const UNKNOWN_END = 'Az app újraindult, miközben ez a lépés dolgozott vagy épp indult: nem tudni, elkészült-e. Magától nem indul újra.'

/** Where the steps stand now. agents: null when they could not be listed. One that was working goes on only as the very same agent; of any
 *  other nobody knows whether it is done, and it is never begun again. What builds on it waits for a yes that names it. */
export function afterRestart(kept: KeptPlan, agents: readonly MachineAgent[] | null): { steps: Shown[]; /** Their indexes. */ unknown: number[] } {
  const unknown: number[] = []
  const steps = kept.steps.map((k, i): Shown => {
    const shown = { name: k.step.name, agent: k.agent, state: k.state, ...(k.step.after ? { after: k.step.after } : {}), ...(k.check ? { check: k.check } : {}) }
    const lives = k.agent !== null && k.pid !== undefined && !!agents?.some((a) => a.id === k.agent && a.kind === k.step.program && a.pid === k.pid)
    if (k.state === 'working' ? lives : !(k.state === 'waiting' && k.opening)) return shown
    unknown.push(i)
    return { ...shown, state: 'done', check: { ok: null, files: 0, text: UNKNOWN_END } }
  })
  return { steps, unknown }
}

/** Nothing has changed in the work tree between the two looks. One that could not be read says nothing. */
export function sameMark(a: CheckMark | null | undefined, b: CheckMark | null | undefined): boolean {
  if (!a || !b || a.top !== b.top || a.head !== b.head) return false
  const files = Object.keys(a.dirty)
  return files.length === Object.keys(b.dirty).length && files.every((f) => Object.hasOwn(b.dirty, f) && a.dirty[f] === b.dirty[f])
}
