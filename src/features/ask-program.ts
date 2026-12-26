import { execFile } from 'node:child_process'
import * as path from 'node:path'

/** Runs a program that only tells something. One that does not end in time is killed for good: a hung one may ignore a polite end. */
export function askProgram(file: string, args: string[], env: NodeJS.ProcessEnv, timeout = 10_000): Promise<{ code: number | null; out: string }> {
  return new Promise((done) => {
    // One that npm has installed needs the node beside it, which an app started from the Dock does not find.
    execFile(file, args, { env: { ...env, PATH: `${path.dirname(file)}${path.delimiter}${env.PATH ?? ''}` }, timeout, killSignal: 'SIGKILL', windowsHide: true }, (err, out, errOut) => {
      done({ code: err ? typeof err.code === 'number' ? err.code : null : 0, out: `${out}${err ? errOut : ''}` })
    })
  })
}
