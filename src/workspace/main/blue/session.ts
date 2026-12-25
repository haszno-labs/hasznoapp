// What a running Claude Code notes of itself in its settings folder. Its screen does not always say that it works: a narrow
// panel cuts that line off, and while only a helper goes on in the background there is none.
import { constants } from 'node:fs'
import { open, readFile } from 'node:fs/promises'
import * as path from 'node:path'
import { isObject } from './logic'

/** Only a real file is read: opening a named pipe in its place would wait for whoever writes into it. */
async function regular(file: string): Promise<string> {
  const f = await open(file, constants.O_RDONLY | (constants.O_NONBLOCK ?? 0))
  try {
    if (!(await f.stat()).isFile()) throw new Error('not a file')
    return await f.readFile('utf8')
  } finally { await f.close() }
}

/** By its own note this process is at work. Linux only, where it is certain whose note it is; whatever is unclear is a no. */
export async function notedBusy(pid: number, home: string, proc = '/proc'): Promise<boolean> {
  try {
    // Only this one variable is taken out of its environment.
    const dir = (await readFile(`${proc}/${pid}/environ`, 'utf8')).split('\0').find((l) => l.startsWith('CLAUDE_CONFIG_DIR='))?.slice('CLAUDE_CONFIG_DIR='.length)
    // A relative one belongs to the folder that process was started in, not to the app's.
    if (dir && !path.isAbsolute(dir)) return false
    const s: unknown = JSON.parse(await regular(path.join(dir || path.join(home, '.claude'), 'sessions', `${pid}.json`)))
    if (!isObject(s) || s.pid !== pid || s.status !== 'busy' || typeof s.procStart !== 'string') return false
    // Left behind by another process that had the same number: that one began at another time.
    return (await readFile(`${proc}/${pid}/stat`, 'utf8')).replace(/^.*\)\s+/s, '').split(' ')[19] === s.procStart
  } catch { return false }
}
