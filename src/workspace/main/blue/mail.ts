// cue's mailbox of a running Claude Code (`cue msg`, since the version that has the command). cue gives one to every Claude Code it starts, and Claude
// Code hands what comes into it to the agent: at once when it rests, at its next step when it works. Nothing is typed.
import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { isObject } from './logic'

/** This many seconds the message may wait there to be taken. */
const WAIT = 3
const TIMEOUT = 8000

/** The message may have reached the agent or not, and it cannot be found out: it is not sent again by itself. */
export class NotSure extends Error {
  /** why: as sent.ts has it. */
  constructor(message: string, readonly why: 'unsure' | 'mailed' = 'unsure') { super(message) }
}

/** True: the agent's Claude Code has it. False: it has not, and will not get it either, so it may be sent another way. */
export type Mail = (pid: number, text: string, alive?: () => boolean) => Promise<boolean>

export function createMail(cue: string, env: Record<string, string>): Mail {
  /** cue's answer; 'none' when this cue cannot do it, null when it is not known what became of the call. */
  const ask = (args: string[], input = '', alive = (): boolean => true): Promise<{ state?: unknown; error?: unknown } | 'none' | null> => new Promise((resolve) => {
    const child = execFile(cue, ['msg', ...args, '--json'], { env, timeout: TIMEOUT, maxBuffer: 1_000_000, windowsHide: true }, (err, out) => {
      clearInterval(watch)
      try {
        const said: unknown = JSON.parse(out)
        if (isObject(said)) return resolve(said)
      } catch { /* an older cue, or one that was stopped */ }
      // It ended by itself without a word of ours, so it does not know the command; or it never began. From 128 on something else ended it.
      const code: unknown = err?.code
      resolve(!err?.killed && ((typeof code === 'number' && code < 128) || code === 'ENOENT' || code === 'EACCES') ? 'none' : null)
    })
    // Stopped meanwhile: it is called back at once.
    const watch = setInterval(() => { if (!alive()) child.kill() }, 100)
    child.stdin?.on('error', () => undefined)
    child.stdin?.end(input)
  })
  return async (pid, text, alive) => {
    // The id is ours, so that it can be asked about even when the first call was cut off.
    const id = randomUUID()
    const sent = await ask(['send', '--pid', String(pid), '--id', id, '--from', 'BLUE', '--wait', String(WAIT)], text, alive)
    if (sent === 'none' || (sent && sent.error)) return false
    if (sent?.state === 'delivered') return true
    // Not taken yet. Called back, or it would arrive twice: this way and by the next try.
    const back = await ask(['cancel', id])
    if (back !== 'none' && back?.state === 'delivered') return true
    if (back !== 'none' && (back?.state === 'cancelled' || (isObject(back?.error) && back.error.code === 'MSG_NOT_FOUND'))) return false
    // It may still lie there, and then the panel shows nothing of it until the agent takes it.
    throw new NotSure('It is not known whether the message reached the agent: it may still get it at its next step. Do not send it again.', 'mailed')
  }
}
