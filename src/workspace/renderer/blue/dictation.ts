// What the microphone button does, step by step; no React here.
import type { Recording } from './record'

export type DictationStep = 'idle' | 'starting' | 'recording' | 'reading'
export interface DictationDeps {
  /** Why nothing can be written down, or null. */
  missing(): Promise<string | null>
  record(onEnd: () => void): Promise<Recording>
  transcribe(wav: Uint8Array): Promise<string>
  step(step: DictationStep): void
  text(text: string): void
  /** What went wrong; null clears it. */
  problem(err: unknown): void
}

export function createDictation(deps: DictationDeps): { press(): void; cancel(): void; open(): void; close(): void } {
  let step: DictationStep = 'idle'
  /** A start that was cancelled meanwhile no longer matches. */
  let turn = 0
  let recording: Recording | null = null
  let closed = false

  const to = (next: DictationStep): void => { step = next; deps.step(next) }
  const fail = (err: unknown): void => {
    if (closed) return
    to('idle')
    deps.problem(err)
  }
  async function finish(): Promise<void> {
    const r = recording
    if (!r) return
    recording = null
    to('reading')
    try {
      const text = await deps.transcribe(await r.stop())
      if (closed) return
      deps.text(text)
      to('idle')
    } catch (err) { fail(err) }
  }
  async function begin(): Promise<void> {
    const mine = ++turn
    deps.problem(null)
    to('starting')
    try {
      // Without a recogniser the microphone is not even asked for.
      const missing = await deps.missing()
      if (mine !== turn) return
      if (missing) return fail(new Error(missing))
      const r = await deps.record(() => void finish())
      if (mine !== turn) return r.cancel()
      recording = r
      to('recording')
    } catch (err) { if (mine === turn) fail(err) }
  }
  /** Keeps nothing of what is being recorded. What is already being written down still arrives. */
  function cancel(): void {
    if (step !== 'starting' && step !== 'recording') return
    turn++
    const r = recording
    recording = null
    r?.cancel()
    to('idle')
  }
  return {
    press() {
      if (step === 'recording') void finish()
      else if (step === 'idle') void begin()
    },
    cancel,
    open() { closed = false },
    close() {
      cancel()
      closed = true
    }
  }
}
