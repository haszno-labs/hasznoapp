import { realpathSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import * as path from 'node:path'
import { as } from './sent'

/** Where a command may start: a real folder, the owner's home or inside it, and none of the hidden ones there. */
export function commandFolder(folder: string, home = homedir()): string {
  try { return ownFolder(folder, home) } catch (err) { return as('folder')(err) }
}
function ownFolder(folder: string, home: string): string {
  const top = realpathSync(home)
  const asked = folder === '~' ? top : folder.startsWith('~/') ? path.join(top, folder.slice(2)) : folder
  if (!path.isAbsolute(asked)) throw new Error('Give the folder as an absolute path or starting with ~/.')
  let real: string
  try { real = realpathSync(asked) } catch { throw new Error('There is no such folder.') }
  const inside = path.relative(top, real)
  if (!statSync(real).isDirectory() || inside === '..' || inside.startsWith(`..${path.sep}`) || path.isAbsolute(inside)) throw new Error('A command may only start in a folder inside the owner\'s home.')
  if (inside.split(path.sep).some((part) => part.startsWith('.'))) throw new Error('A command may not start in a hidden folder, such as .ssh or .config.')
  if (real !== path.normalize(asked).replace(/(.)\/+$/, '$1')) throw new Error(`That folder is a link. Give the real one: ${real}`)
  return real
}
