// An edit is an offer, not permission. Only the desktop approval callback may apply it.
import { createHash, randomUUID } from 'node:crypto'
import { chmodSync, closeSync, openSync, existsSync, linkSync, lstatSync, readFileSync, realpathSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import * as path from 'node:path'
import { createSafeGit } from './collide'
import type { CodeWrite } from './control'
import { hideSecrets } from './hide'
import { projectFolder, visibleProjectFile } from './inspect'

type FileState = { body: string | null; mode: number }
type Edit = { file: string; before: FileState; after: FileState; from: string; to: string }
const MAX = 512 * 1024
const fail = (why: string): never => { throw new Error(why) }
const changed = 'A fájl vagy az ág közben megváltozott. Nem írtam felül.'
const safe = (s: string) => !/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/.test(s) && hideSecrets(s) === s

function read(root: string, file: string): FileState {
  if (projectFolder(root) !== root || !visibleProjectFile(file) || !safe(file) || file.length > 400 || file.trim() !== file || /[\r\n\t]/.test(file)) return fail('Nem szerkeszthető útvonal.')
  const target = path.join(root, file)
  if (realpathSync(path.dirname(target)) !== path.dirname(target)) return fail('Hivatkozott mappa.')
  for (let dir = path.dirname(target); dir !== root; dir = path.dirname(dir)) {
    if (dir === path.dirname(dir) || existsSync(path.join(dir, '.git'))) return fail('Beágyazott projekt. Külön nyisd meg a saját mappáját.')
  }
  const s = lstatSync(target, { throwIfNoEntry: false })
  if (!s) return { body: null, mode: 0o644 }
  if (!s.isFile() || s.nlink !== 1 || s.size > MAX || realpathSync(target) !== target) return fail('Csak kis, normál szövegfájl szerkeszthető.')
  const body = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(readFileSync(target))
  if (!safe(body)) return fail('Nem szerkeszthető tartalom vagy érzékeny adat.')
  return { body, mode: s.mode & 0o777 }
}

async function branch(root: string): Promise<string> {
  const git = createSafeGit({ git: 'git', env: process.env })
  let dir = root
  while (!existsSync(path.join(dir, '.git'))) {
    if (path.dirname(dir) === dir) return ''
    dir = path.dirname(dir)
  }
  const name = (await git.run(root, ['symbolic-ref', '--short', 'HEAD'])).trim()
  const upstream = (await git.run(root, ['symbolic-ref', '--quiet', '--short', 'refs/remotes/origin/HEAD'], { ok: [1, 128] })).trim()
  if (!name || upstream === 'origin/' + name || /^(main|master|dev|develop|production)$/i.test(name)) return fail('Védett ág. Először nyiss külön munkaágat, majd abban dolgozz.')
  return name
}

function save(root: string, edit: Edit, back: boolean) {
  const { file } = edit, expected = back ? edit.after : edit.before, next = back ? edit.before : edit.after
  const verify = () => {
    const now = read(root, file)
    if (now.body !== expected.body || now.mode !== expected.mode) fail(changed)
  }
  verify()
  const target = path.join(root, file)
  if (next.body === null) return unlinkSync(target) // only undoing BLUE's own creation
  const temp = path.join(path.dirname(target), '.blue-' + randomUUID())
  const fd = openSync(temp, 'wx', 0o600)
  try {
    try { writeFileSync(fd, next.body) } finally { closeSync(fd) }
    chmodSync(temp, next.mode)
    verify()
    if (expected.body === null) linkSync(temp, target)
    else { renameSync(temp, target); return }
  } catch (e) { unlinkSync(temp); throw e }
  unlinkSync(temp)
}

/** What the terminal may commit as BLUE's own: only files that were really written, each with its content before and after. */
const TOLD = 64
const hash = (body: string | null): string | null => body === null ? null : createHash('sha256').update(body).digest('hex')

export function projectEdits(root: string) {
  let written: CodeWrite[] = []
  const wrote = (edit: Edit, back: boolean): void => {
    const [was, is] = back ? [edit.after, edit.before] : [edit.before, edit.after]
    written = [...written, { id: randomUUID(), folder: root, file: edit.file, was: hash(was.body), is: hash(is.body), ...(back ? { back: true as const } : {}) }].slice(-TOLD)
  }
  const lanes = new Map<string, ReturnType<typeof branchEdits>>()
  let current: ReturnType<typeof branchEdits> | undefined
  return {
    async prepare(args: Record<string, unknown>) {
      const on = await branch(root)
      let lane = lanes.get(on)
      if (!lane) {
        if (lanes.size >= 4) return fail('Négy ág után kezdj új beszélgetést.')
        lane = branchEdits(root, on, wrote)
        lanes.set(on, lane)
      }
      current = lane
      return lane.prepare(args)
    },
    written: () => written,
    stats: () => current?.stats() ?? { files: 0, added: 0, removed: 0 }
  }
}

function branchEdits(root: string, on: string, wrote: (edit: Edit, back: boolean) => void) {
  const edits: Edit[] = [], marks = new Map<string, number>()
  let revision = 0
  function checkRoom(before: FileState) {
    if (edits.length >= 32) fail('Az ág 32 szerkesztési helye betelt. Kezdj új beszélgetést vagy vonj vissza egy módosítást.')
    if (edits.reduce((n, e) => n + (e.before.body?.length ?? 0), before.body?.length ?? 0) > 2000000) fail('A visszavonási tár megtelt. Kezdj új beszélgetést.')
  }
  const prepare = (args: Record<string, unknown>) => {
    const version = revision
    const name = typeof args.name === 'string' ? args.name : ''
    if (args.action === 'checkpoint') {
      if (!/^[\p{L}\d_-]{1,48}$/u.test(name) || marks.has(name) || marks.size >= 32) return fail('Adj új, rövid nevet a mentési pontnak.')
      marks.set(name, edits.length)
      return { note: 'Mentési pont ebben a beszélgetésben: ' + name }
    }
    const back = args.action === 'undo' || args.action === 'restore'
    const stop = args.action === 'restore' ? marks.get(name) : edits.length - 1
    let edit: Edit
    if (back) {
      if (stop === undefined || stop < 0 || stop >= edits.length) return fail('Nincs ilyen mentési pont vagy visszavonható módosítás.')
      edit = edits[edits.length - 1]!
    } else {
      const { path: file, before: from, after: to } = args
      if (args.action !== 'edit' || typeof file !== 'string' || typeof from !== 'string' || typeof to !== 'string' ||
          from === to || from.length + to.length > 12000) return fail('Egy pontos, legfeljebb 12 000 karakteres cserét adj meg.')
      const before = read(root, file)
      checkRoom(before)
      let body = to
      if (before.body !== null) {
        const at = before.body.indexOf(from)
        if ((!from && before.body) || at < 0 || at !== before.body.lastIndexOf(from)) return fail('A részletnek pontosan egyszer kell szerepelnie.')
        body = before.body.slice(0, at) + to + before.body.slice(at + from.length)
      } else if (from) return fail('Nincs ilyen fájl.')
      if (!safe(body) || Buffer.byteLength(body) > MAX) return fail('Túl nagy vagy érzékeny tartalom.')
      edit = { file, before, after: { body, mode: before.mode }, from, to }
    }
    const details = [{ label: 'Mappa', value: root }, { label: 'Ág', value: on || 'nincs Git' }, { label: 'Fájl', value: edit.file },
      { label: 'Előtte', value: JSON.stringify(back ? edit.to : edit.from) }, { label: 'Utána', value: JSON.stringify(back ? edit.from : edit.to) }]
    const title = back ? edit.before.body === null ? 'Létrehozott fájl törlése' : 'Szerkesztés visszavonása' : edit.before.body === null ? 'Új fájl' : 'Fájl szerkesztése'
    return { title, details, apply: async (holds: () => boolean) => {
      if (await branch(root) !== on || !holds() || (back && revision !== version)) return fail(changed)
      if (!back) checkRoom(edit.before)
      save(root, edit, back)
      wrote(edit, back)
      revision++
      if (back) {
        edits.pop()
        for (const [k, pos] of marks) if (pos > edits.length) marks.delete(k)
      } else edits.push(edit)
      const left = back ? edits.length - stop! : 0
      return 'Kész: ' + edit.file + (left ? '. A mentési pontig még ' + left + ' lépés van. Ismételd meg a restore hívást ugyanazzal a névvel.' : '')
    } }
  }
  // Counts of applied replacement fragments, not a git diff or changes made by others.
  const stats = () => {
    const lines = (s: string) => s ? s.replace(/\n$/, '').split('\n').length : 0
    return { files: new Set(edits.map(e => e.file)).size,
      added: edits.reduce((n, e) => n + lines(e.to), 0), removed: edits.reduce((n, e) => n + lines(e.from), 0) }
  }
  return { prepare, stats }
}
