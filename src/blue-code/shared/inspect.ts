import { constants } from 'node:fs'
import { lstat, open, opendir, realpath } from 'node:fs/promises'
import * as path from 'node:path'
import { hideSecrets } from './hide'
import { commandFolder } from './folder'

const hidden = /^(?:\.|node_modules$|credentials(?:\.|$)|secrets?(?:\.|$)|id_(?:rsa|ed25519))|\.(?:pem|key|p12|pfx|asar)$|[\p{Cc}\p{Cf}\\:]/iu
const MAX = 512 * 1024, PAGE = 12000
export const visibleProjectFile = (file: string): boolean => file.split('/').every((s) => !!s && !hidden.test(s))

export function projectFolder(folder: unknown): string {
  if (typeof folder !== 'string' || /[\p{Cc}\p{Cf}]/u.test(folder) || hideSecrets(folder) !== folder) throw new Error()
  const root = commandFolder(folder)
  const relative = path.relative(commandFolder('~'), root)
  if (!relative || relative.split(path.sep).some((s) => hidden.test(s))) throw new Error()
  return root
}

/** No shell, links or special files. Redact the whole text before paging it. */
export async function inspect(root: string, file: unknown = '', part: unknown = 1) {
  if (typeof file !== 'string' || typeof part !== 'number' || !Number.isSafeInteger(part) || part < 1) throw new Error()
  const names = file === '' || file === '.' ? [] : file.split('/')
  if (names.length && !visibleProjectFile(file)) throw new Error()
  const target = path.join(root, ...names)
  if (await realpath(target) !== target) throw new Error()
  const before = await lstat(target)
  if (before.isDirectory()) {
    const entries: string[] = []
    for await (const e of await opendir(target)) {
      if ((!e.isFile() && !e.isDirectory()) || hidden.test(e.name) || hideSecrets(e.name) !== e.name) continue
      entries.push(e.name + (e.isDirectory() ? '/' : ''))
      if (entries.length === 5000) break
    }
    if (await realpath(target) !== target) throw new Error()
    entries.sort()
    return { entries: entries.slice((part - 1) * 100, part * 100), more: entries.length > part * 100, capped: entries.length === 5000 }
  }
  if (!before.isFile() || before.size > MAX || before.nlink !== 1) throw new Error()
  const handle = await open(target, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {
    const stat = await handle.stat()
    if (stat.ino !== before.ino || stat.dev !== before.dev || await realpath(target) !== target) throw new Error()
    const bytes = Buffer.alloc(before.size)
    if ((await handle.read(bytes)).bytesRead !== before.size || bytes.includes(0)) throw new Error()
    const words = hideSecrets(new TextDecoder('utf-8', { fatal: true }).decode(bytes))
    return { text: words.slice((part - 1) * PAGE, part * PAGE), more: words.length > part * PAGE }
  } finally { await handle.close() }
}
