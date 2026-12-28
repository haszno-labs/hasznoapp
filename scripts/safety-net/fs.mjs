// Stands for node:fs inside the library: it reads what a command would touch, and nothing else. It cannot write, and its own settings
// files, a project's as much as the user's, are not there for it: a repository must not be able to switch the warning off. It opens short
// ordinary files only: a pipe or a device that a project puts in the way of git's own files would never come to an end.
import * as fs from 'node:fs'

const FILE_MAX = 1024 * 1024
/** Outside .git it reads scripts, and grows slow on long ones (danger-rules.ts says of those that they were not read). */
const SCRIPT_MAX = 16 * 1024
const own = (path) => /(?:^|[\\/])\.cc-safety-net(?:[\\/]|$)/i.test(String(path))
const failed = (code, path) => Object.assign(new Error(`${code}: ${path}`), { code })
const missing = (path) => failed('ENOENT', path)
const reads = (read) => (path, ...rest) => {
  if (own(path)) throw missing(path)
  return read(path, ...rest)
}
const looks = (look) => (path, options) => {
  if (!own(path)) return look(path, options)
  if (options?.throwIfNoEntry === false) return undefined
  throw missing(path)
}
const never = () => { throw new Error('The command check writes nothing.') }

export const { constants } = fs
export const existsSync = (path) => !own(path) && fs.existsSync(path)
export const statSync = looks(fs.statSync), lstatSync = looks(fs.lstatSync)
export const accessSync = reads(fs.accessSync), readdirSync = reads(fs.readdirSync), opendirSync = reads(fs.opendirSync)
export const readlinkSync = reads(fs.readlinkSync), realpathSync = Object.assign(reads(fs.realpathSync), { native: reads(fs.realpathSync.native) })
export const readFileSync = reads((path, options) => {
  if (typeof path !== 'string') throw failed('EINVAL', 'not a path')
  const max = /(?:^|[\\/])(?:\.git|commondir|gitdir|HEAD|config)(?:[\\/]|$)/.test(path) ? FILE_MAX : SCRIPT_MAX
  // Not waiting for a pipe that took the file's place a moment ago.
  if (!fs.statSync(path).isFile()) throw failed('EINVAL', path)
  const at = fs.openSync(path, fs.constants.O_RDONLY | (fs.constants.O_NONBLOCK ?? 0))
  try {
    const now = fs.fstatSync(at)
    if (!now.isFile()) throw failed('EINVAL', path)
    if (now.size > max) throw failed('EFBIG', path)
    const all = Buffer.alloc(max + 1), n = fs.readSync(at, all, 0, all.length, 0)
    if (n > max) throw failed('EFBIG', path)
    const encoding = typeof options === 'string' ? options : options?.encoding
    return encoding ? all.toString(encoding, 0, n) : all.subarray(0, n)
  } finally { fs.closeSync(at) }
})
export const openSync = never, closeSync = never, fstatSync = never, fsyncSync = never, mkdirSync = never, renameSync = never, rmdirSync = never, unlinkSync = never, writeFileSync = never
