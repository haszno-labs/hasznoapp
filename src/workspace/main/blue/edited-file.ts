// Which file an edit of a chat belongs to. The phone is told it without the way there: a key that is the same for the same file
// of one chat and means nothing outside this running app, and the bare name of the file's folder.
import { createHash, randomBytes } from 'node:crypto'
import * as path from 'node:path'
import { homeless } from './secrets'

export interface Place { file?: string; folder?: string }
/** cwd: where the agent stood, for a path that is not whole; without it nothing is known of such a one. */
export type PlaceOf = (file: string, cwd?: string) => Place
export const FILE_KEY = /^[0-9a-f]{12}$/

/** By the chat's id. */
export function createPlaces(home: string, secret: Buffer = randomBytes(32)): (chat: string) => PlaceOf {
  // Claude Code keeps things of a project in a folder that has the whole way to it in its name.
  const flat = home.replace(/[^\p{L}\p{N}]/gu, '-')
  return (chat) => (file, cwd) => {
    if (!file || file.length > 4096) return {}
    const whole = /^~[/\\]/.test(file) ? path.join(home, file.slice(2)) : path.isAbsolute(file) ? path.normalize(file) : cwd && path.isAbsolute(cwd) ? path.resolve(cwd, file) : null
    if (!whole) return {}
    const dir = path.dirname(whole), folder = path.basename(dir)
    // The name of a home folder is the name of a person.
    const told = folder && folder !== path.basename(home) && homeless(dir) !== '~' && !folder.includes(flat)
    return { file: createHash('sha256').update(secret).update(`${chat}\0${whole}`).digest('hex').slice(0, 12), ...(told ? { folder } : {}) }
  }
}
