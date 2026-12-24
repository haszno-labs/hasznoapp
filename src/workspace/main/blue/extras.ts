// The small window and the voice, wired to the workspace window. Both are the owner's own: none of this is a tool of BLUE.
import type { BlueState, WorkspaceMainContext } from '../../types'
import { createMini, type Mini, type MiniDeps } from './mini'
import { createVoice, speakable, type VoiceDeps } from './voice'

export interface ExtrasDeps extends Omit<MiniDeps, 'dir' | 'log'> { find: VoiceDeps['find'] }
export interface Extras {
  state(): { mini: boolean }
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
  let last: BlueState | null = null

  main.handle('blue.mini', (on) => {
    mini.set(on === true)
    // The switch on the page follows at once.
    if (last) main.send('blue.state', last = { ...last, mini: mini.isOn() })
  })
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
    state: () => ({ mini: mini.isOn() }),
    changed(state, waiting) {
      last = state
      mini.update(state, waiting)
    },
    window: mini.window,
    reopen: mini.restore,
    close: mini.close,
    dispose() {
      voice.dispose()
      mini.dispose()
    }
  }
}
