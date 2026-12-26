// The small window, the voice and the computer kept awake, wired to the workspace window. All are the owner's own: none of this is
// a tool of BLUE.
import type { BlueState, WorkspaceMainContext } from '../../types'
import { createAwake, type AwakeDeps } from './awake'
import { createMini, type Mini, type MiniDeps } from './mini'
import { createVoice, speakable, type VoiceDeps } from './voice'

export interface ExtrasDeps extends Omit<MiniDeps, 'dir' | 'log'> { find: VoiceDeps['find']; awake: Pick<AwakeDeps, 'blocker' | 'power'> }
export interface Extras {
  state(): { mini: boolean; awake: boolean }
  /** The owner's switches from a file they load. */
  set(v: { mini?: boolean; awake?: boolean }): void
  /** waiting: how many agents outside the team wait for the owner. */
  changed(state: BlueState, waiting: number): void
  /** The small window while it is there. */
  window: Mini['window']
  /** Brings the small window back if the owner wants it. */
  reopen(): void
  /** Takes the small window away without forgetting that the owner wants it. */
  close(): void
  dispose(): void
}

export function createExtras(main: WorkspaceMainContext, dir: string, deps: ExtrasDeps): Extras {
  const mini = createMini({ ...deps, dir, log: main.log })
  const voice = createVoice({ find: deps.find, log: main.log })
  const awake = createAwake({ ...deps.awake, dir, log: main.log })
  let last: BlueState | null = null
  const state = (): { mini: boolean; awake: boolean } => ({ mini: mini.isOn(), awake: awake.isOn() })
  /** The switch on the page follows at once. */
  const shown = (): void => { if (last) main.send('blue.state', last = { ...last, ...state() }) }

  const set = (v: { mini?: boolean; awake?: boolean }): void => {
    if (v.mini !== undefined) mini.set(v.mini)
    if (v.awake !== undefined) awake.set(v.awake)
    shown()
  }
  main.handle('blue.mini', (on) => set({ mini: on === true }))
  main.handle('blue.awake', (on) => set({ awake: on === true }))
  main.handle('blue.voiceStatus', async (): Promise<string | null> => {
    const s = await voice.status()
    return s.ok ? null : s.message
  })
  main.handle('blue.transcribe', async (wav): Promise<string> => {
    const r = await voice.transcribe(wav)
    if (!r.ok) throw new Error(r.message)
    return r.text
  })
  main.handle('blue.speakable', (text) => speakable(text))

  return {
    state,
    set,
    changed(state, waiting) {
      last = state
      mini.update(state, waiting)
      awake.update(state)
    },
    window: mini.window,
    reopen: mini.restore,
    close: mini.close,
    dispose() {
      awake.dispose()
      voice.dispose()
      mini.dispose()
    }
  }
}
