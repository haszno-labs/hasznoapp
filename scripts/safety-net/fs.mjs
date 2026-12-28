// Stands for node:fs inside the library: it reads what a command would touch, and nothing else. It cannot write, and its own settings
// files, a project's as much as the user's, are not there for it: a repository must not be able to switch the warning off.
import * as fs from 'node:fs'

const own = (path) => /(?:^|[\\/])\.cc-safety-net(?:[\\/]|$)/i.test(String(path))
const missing = (path) => Object.assign(new Error(`ENOENT: ${path}`), { code: 'ENOENT' })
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
export const accessSync = reads(fs.accessSync), readFileSync = reads(fs.readFileSync), readdirSync = reads(fs.readdirSync), opendirSync = reads(fs.opendirSync)
export const readlinkSync = reads(fs.readlinkSync), realpathSync = Object.assign(reads(fs.realpathSync), { native: reads(fs.realpathSync.native) })
export const openSync = never, closeSync = never, fstatSync = never, fsyncSync = never, mkdirSync = never, renameSync = never, rmdirSync = never, unlinkSync = never, writeFileSync = never
