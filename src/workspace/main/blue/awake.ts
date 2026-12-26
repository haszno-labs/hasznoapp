// The computer does not fall asleep while BLUE works; the screen may still turn off. Nothing is held for a run that only waits,
// or on battery. A closed lid sleeps all the same: no program can hold that back.
import type { PowerSaveBlocker } from 'electron'
import { readdirSync, readFileSync } from 'node:fs'
import * as path from 'node:path'
import type { BlueState } from '../../types'
import { isObject } from './logic'
import { readJson, writeJson } from './memory'

const FILE_MAX = 1000
/** Linux tells nobody when the plug is pulled, so it is looked at again. */
export const LOOK_MS = 60_000

/** Somebody of the run is at work now: BLUE, a worker, those who think up ideas, or an agent that BLUE has started on the computer.
 *  One that waits for the owner, or rests, does not count. */
export function works(s: Pick<BlueState, 'starting' | 'run'>): boolean {
  if (s.starting) return true
  const r = s.run
  if (!r || r.state === 'stopped') return false
  return r.agents.some((a) => a.state === 'working') || r.ideas?.state === 'running' || r.workflow?.state === 'running' ||
    (r.tasks ?? []).some((t) => t.kind === 'computer' && t.own && t.state === 'working')
}
export const holds = (o: { on: boolean; works: boolean; battery: boolean }): boolean => o.on && o.works && !o.battery

/** Electron knows no power source on Linux. A mouse or a headset has a battery too: its scope is "Device". Unsure is not on battery. */
export function linuxOnBattery(dir = '/sys/class/power_supply'): boolean {
  const read = (name: string, what: string): string => { try { return readFileSync(path.join(dir, name, what), 'utf8').trim() } catch { return '' } }
  let names: string[]
  try { names = readdirSync(dir) } catch { return false }
  const own = names.filter((n) => read(n, 'scope') !== 'Device')
  if (own.some((n) => /^(?:Mains|USB)/.test(read(n, 'type')) && /^[12]$/.test(read(n, 'online')))) return false
  return own.some((n) => read(n, 'type') === 'Battery' && read(n, 'status') === 'Discharging')
}

export interface AwakeDeps {
  /** BLUE's folder in the app's data. */
  dir: string
  blocker: Pick<PowerSaveBlocker, 'start' | 'stop'>
  power: { onBattery(): boolean; /** Not every system tells. */ onChange(listener: () => void): () => void }
  log(what: string, err: unknown): void
  every?(fn: () => void, ms: number): () => void
}
export interface Awake { isOn(): boolean; set(on: boolean): void; update(state: Pick<BlueState, 'starting' | 'run'>): void; dispose(): void }

export function createAwake(deps: AwakeDeps): Awake {
  const file = path.join(deps.dir, 'awake.json')
  const every = deps.every ?? ((fn, ms) => { const t = setInterval(fn, ms); t.unref(); return () => clearInterval(t) })
  const kept = readJson(file, FILE_MAX)
  let on = !(isObject(kept) && kept.on === false)
  let busy = false
  let held: number | null = null
  let looking: (() => void) | null = null
  let disposed = false

  function look(): void {
    const wanted = !disposed && on && busy
    if (wanted && !looking) looking = every(look, LOOK_MS)
    else if (!wanted && looking) { looking(); looking = null }
    try {
      const hold = wanted && holds({ on, works: busy, battery: deps.power.onBattery() })
      if (hold && held === null) held = deps.blocker.start('prevent-app-suspension')
      else if (!hold && held !== null) { const id = held; held = null; deps.blocker.stop(id) }
    } catch (err) { deps.log('blue: awake', err) }
  }
  const forget = deps.power.onChange(look)

  return {
    isOn: () => on,
    set(next) {
      on = next
      try { writeJson(file, { on }, FILE_MAX) } catch (err) { deps.log('blue: awake', err) }
      look()
    },
    update(state) {
      const now = works(state)
      if (now === busy) return
      busy = now
      look()
    },
    dispose() {
      if (disposed) return
      disposed = true
      forget()
      look()
    }
  }
}
