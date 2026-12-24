// Speaking to BLUE with what is already on the owner's computer: openai "whisper" or whisper.cpp "whisper-cli" with a model
// that is already there. No outside service and no download. What was heard is only text for the composer: nothing here
// starts, sends or approves anything.
import { execFile, type ChildProcess } from 'node:child_process'
import { lstatSync, readdirSync, rmSync, statSync } from 'node:fs'
import { mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { constants as osConstants, cpus, homedir, setPriority, tmpdir } from 'node:os'
import * as path from 'node:path'
import { cleanText, noFiles, oneLine, visible } from './logic'
import { hideSecrets } from './machine'

export const VOICE_SECONDS_MAX = 60
export const VOICE_TIMEOUT = 90_000
export const SPEAK_MAX = 400
const RATE = 16_000
const DATA_MAX = VOICE_SECONDS_MAX * RATE * 2
/** A header may carry a few extra chunks; anything far bigger is not one minute of speech. */
const WAV_MAX = DATA_MAX + 4096
/** A quarter of a second. */
const DATA_MIN = RATE / 2
const TEXT_MAX = 2000

export type VoiceEngine = 'whisper-cli' | 'whisper'
export type VoiceStatus = { ok: true; engine: VoiceEngine } | { ok: false; message: string }
export type VoiceResult = { ok: true; text: string } | { ok: false; message: string }
export interface RunOptions { cwd: string; env: Record<string, string>; timeout: number }
export type Runner = (file: string, args: string[], options: RunOptions) => { done: Promise<string>; kill(): void }
export interface VoiceDeps {
  find(name: string): Promise<string | null>
  run?: Runner
  env?: NodeJS.ProcessEnv
  home?: string
  tmp?: string
  platform?: NodeJS.Platform
  /** Where whisper.cpp models may lie beside the usual folders of the home. */
  systemDirs?: string[]
  log?(what: string, err: unknown): void
}
export interface Voice {
  status(): Promise<VoiceStatus>
  /** bytes: a WAV file, 16 kHz, mono, 16 bit, at most 60 seconds. */
  transcribe(bytes: unknown): Promise<VoiceResult>
  dispose(): void
}

export const runProgram: Runner = (file, args, o) => {
  const started: { child?: ChildProcess } = {}
  const done = new Promise<string>((ok, fail) => {
    started.child = execFile(file, args, { cwd: o.cwd, env: o.env, timeout: o.timeout, killSignal: 'SIGKILL', maxBuffer: 1_000_000, windowsHide: true, encoding: 'utf8' },
      (err, stdout) => err ? fail(err) : ok(String(stdout)))
  })
  // The owner is working on this computer meanwhile.
  const pid = started.child?.pid
  try { if (pid) setPriority(pid, osConstants.priority.PRIORITY_LOW) } catch { /* it has already ended */ }
  return { done, kill: () => void started.child?.kill('SIGKILL') }
}

/** The sound samples of a fitting WAV file, or why it is not one. The decoder gets a header of our own, nothing else of the file. */
export function wavSamples(bytes: unknown): { ok: true; data: Buffer } | { ok: false; message: string } {
  const bad = (message: string): { ok: false; message: string } => ({ ok: false, message })
  const unreadable = 'A felvétel formátuma nem megfelelő.'
  const long = `A felvétel legfeljebb ${VOICE_SECONDS_MAX} másodperc lehet.`
  if (!(bytes instanceof Uint8Array)) return bad(unreadable)
  if (bytes.byteLength > WAV_MAX) return bad(long)
  const b = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (b.length < 44 || b.toString('latin1', 0, 4) !== 'RIFF' || b.toString('latin1', 8, 12) !== 'WAVE') return bad(unreadable)
  let fits = false
  for (let at = 12; at + 8 <= b.length;) {
    const id = b.toString('latin1', at, at + 4)
    const size = b.readUInt32LE(at + 4)
    const from = at + 8
    if (from + size > b.length) return bad(unreadable)
    if (id === 'fmt ') {
      fits = size >= 16 && b.readUInt16LE(from) === 1 && b.readUInt16LE(from + 2) === 1 && b.readUInt32LE(from + 4) === RATE && b.readUInt16LE(from + 14) === 16
    } else if (id === 'data') {
      if (!fits || size % 2) return bad(unreadable)
      if (size > DATA_MAX) return bad(long)
      if (size < DATA_MIN) return bad('A felvétel túl rövid.')
      return { ok: true, data: b.subarray(from, from + size) }
    }
    at = from + size + size % 2
  }
  return bad(unreadable)
}

export function wavFile(data: Buffer): Buffer {
  const h = Buffer.alloc(44)
  h.write('RIFF', 0, 'latin1')
  h.writeUInt32LE(36 + data.length, 4)
  h.write('WAVEfmt ', 8, 'latin1')
  h.writeUInt32LE(16, 16)
  h.writeUInt16LE(1, 20)
  h.writeUInt16LE(1, 22)
  h.writeUInt32LE(RATE, 24)
  h.writeUInt32LE(RATE * 2, 28)
  h.writeUInt16LE(2, 32)
  h.writeUInt16LE(16, 34)
  h.write('data', 36, 'latin1')
  h.writeUInt32LE(data.length, 40)
  return Buffer.concat([h, data])
}

const isFile = (file: string): boolean => {
  try { const s = statSync(file); return s.isFile() && s.size > 0 } catch { return false }
}
const names = (dir: string): string[] => {
  try { return readdirSync(dir).sort() } catch { return [] }
}
const LEFT_AFTER = 3_600_000
/** A crash or a forced quit can leave a recording behind. Only our own folders, old enough that nothing still writes there. */
function removeLeftovers(tmp: string, log: VoiceDeps['log']): void {
  const uid = process.getuid?.()
  for (const name of names(tmp)) {
    if (!name.startsWith('haszno-voice-')) continue
    const dir = path.join(tmp, name)
    try {
      // lstat: a link is not followed.
      const s = lstatSync(dir)
      if (s.isDirectory() && (uid === undefined || s.uid === uid) && Date.now() - s.mtimeMs > LEFT_AFTER) rmSync(dir, { recursive: true, force: true })
    } catch (err) { log?.('blue: voice', err) }
  }
}

/** Good enough for Hungarian and still quick on a processor comes first. */
const SIZES = ['small', 'base', 'large-v3-turbo', 'medium', 'tiny', 'large-v3', 'large-v2', 'large-v1', 'large']
// Only models that know Hungarian: not the ".en" ones, not the voice detector, not Homebrew's test stubs.
const GGML = /^ggml-(tiny|base|small|medium|large(?:-v[123])?(?:-turbo)?)(?:-q\d+(?:_\d)?)?\.bin$/

function ggmlModel(dirs: string[]): string | null {
  let best: { file: string; rank: number } | null = null
  for (const dir of dirs) {
    for (const name of names(dir)) {
      const m = GGML.exec(name)
      const rank = m ? SIZES.indexOf(m[1]) : -1
      const file = path.join(dir, name)
      if (rank >= 0 && (!best || rank < best.rank) && isFile(file)) best = { file, rank }
    }
  }
  return best?.file ?? null
}

interface Ready { engine: VoiceEngine; file: string; model: string; ffmpeg: string | null }

const NOTHING = 'A beszédfelismeréshez a gépeden kell lennie egy felismerőnek: a whisper.cpp („whisper-cli”) vagy az OpenAI „whisper” programnak. A Haszno semmit nem tölt le magától.'
const NO_GGML = 'A „whisper-cli” megvan, de nincs hozzá letöltött, magyarul is értő modell. Tölts le egyet (például ggml-small.bin) a ~/.cache/whisper.cpp mappába.'
const NO_PT = 'A „whisper” megvan, de még nincs letöltött modellje. Futtasd egyszer kézzel (például: whisper valami.wav --model small --language hu), az letölti.'
const NO_FFMPEG = 'A „whisper” programnak az „ffmpeg” is kell, de az nincs a gépeden.'

export function createVoice(deps: VoiceDeps): Voice {
  const run = deps.run ?? runProgram
  const env = deps.env ?? process.env
  const home = deps.home ?? homedir()
  const platform = deps.platform ?? process.platform
  const find = (name: string): Promise<string | null> => deps.find(platform === 'win32' ? `${name}.exe` : name)
  const systemDirs = deps.systemDirs ?? (platform === 'win32' ? [] : ['/usr/local/share/whisper.cpp/models', '/usr/share/whisper.cpp/models', '/usr/local/share/whisper-cpp', '/opt/homebrew/share/whisper-cpp'])
  let busy = false
  let disposed = false
  let job: { dir: string; kill?(): void } | null = null
  removeLeftovers(deps.tmp ?? tmpdir(), deps.log)

  async function recogniser(): Promise<Ready | { message: string }> {
    const missing: string[] = []
    const cli = await find('whisper-cli')
    if (cli) {
      const own = env.HASZNO_WHISPER_MODEL
      const model = own && path.isAbsolute(own) && isFile(own) ? own : ggmlModel([
        path.join(home, '.cache', 'whisper.cpp'), path.join(home, '.local', 'share', 'whisper.cpp', 'models'), path.join(home, 'whisper.cpp', 'models'), ...systemDirs
      ])
      if (model) return { engine: 'whisper-cli', file: cli, model, ffmpeg: null }
      missing.push(NO_GGML)
    }
    const whisper = await find('whisper')
    if (whisper) {
      const cache = path.join(env.XDG_CACHE_HOME || path.join(home, '.cache'), 'whisper')
      const model = SIZES.map((s) => path.join(cache, `${s}.pt`)).find(isFile)
      const ffmpeg = await find('ffmpeg')
      if (model && ffmpeg) return { engine: 'whisper', file: whisper, model, ffmpeg }
      if (!model) missing.push(NO_PT)
      if (!ffmpeg) missing.push(NO_FFMPEG)
    }
    return { message: missing.join(' ') || NOTHING }
  }

  function childEnv(r: Ready, dir: string): Record<string, string> {
    const inherited = (env.PATH ?? env.Path ?? '').split(path.delimiter).filter((p) => path.isAbsolute(p))
    const out: Record<string, string> = {
      PATH: [...new Set([path.dirname(r.file), ...(r.ffmpeg ? [path.dirname(r.ffmpeg)] : []), ...inherited])].join(path.delimiter),
      HOME: home, TMPDIR: dir, TEMP: dir, TMP: dir, PYTHONUTF8: '1', PYTHONIOENCODING: 'utf-8'
    }
    for (const key of ['USERPROFILE', 'SystemRoot', 'APPDATA', 'LOCALAPPDATA', 'LANG']) if (env[key]) out[key] = env[key]!
    return out
  }

  async function heard(r: Ready, data: Buffer): Promise<string> {
    const dir = await mkdtemp(path.join(deps.tmp ?? tmpdir(), 'haszno-voice-'))
    const mine: { dir: string; kill?(): void } = { dir }
    job = mine
    try {
      const wav = path.join(dir, 'speech.wav')
      await writeFile(wav, wavFile(data), { mode: 0o600, flag: 'wx' })
      if (disposed) throw new Error('closing')
      // The model is always named by its file: a name would make "whisper" download it.
      const args = r.engine === 'whisper-cli'
        ? ['-m', r.model, '-l', 'hu', '-t', String(Math.max(1, Math.floor(cpus().length / 2))), '-nt', '-np', '-f', wav]
        : [wav, '--model', r.model, '--language', 'hu', '--task', 'transcribe', '--output_format', 'txt', '--output_dir', dir, '--fp16', 'False', '--verbose', 'False']
      const child = run(r.file, args, { cwd: dir, env: childEnv(r, dir), timeout: VOICE_TIMEOUT })
      mine.kill = child.kill
      const stdout = await child.done
      return r.engine === 'whisper-cli' ? stdout : await readFile(path.join(dir, 'speech.txt'), 'utf8')
    } finally {
      job = null
      remove(dir)
    }
  }
  function remove(dir: string): void {
    try { rmSync(dir, { recursive: true, force: true, maxRetries: 5 }) } catch (err) { deps.log?.('blue: voice', err) }
  }

  return {
    async status() {
      const r = await recogniser()
      return 'message' in r ? { ok: false, message: r.message } : { ok: true, engine: r.engine }
    },
    async transcribe(bytes) {
      if (disposed) return { ok: false, message: 'A program épp bezárul.' }
      if (busy) return { ok: false, message: 'Még az előző felvételt írom le. Várj egy kicsit.' }
      const wav = wavSamples(bytes)
      if (!wav.ok) return wav
      busy = true
      try {
        const r = await recogniser()
        if ('message' in r) return { ok: false, message: r.message }
        const raw = await heard(r, wav.data)
        // "[BLANK_AUDIO]", "(zene)": the recogniser's notes about noise, not words.
        const said = noFiles(oneLine(visible(cleanText(raw.replace(/\[[^\]\n]*\]|\([^)\n]*\)|\*[^*\n]*\*/g, ' '), TEXT_MAX))))
          .replace(/\s+/g, ' ').replace(/^[\s/!#]+/, '').trim()
        return said ? { ok: true, text: said } : { ok: false, message: 'Nem hallottam érthető beszédet.' }
      } catch (err) {
        deps.log?.('blue: voice', err)
        const slow = (err as { killed?: boolean } | null)?.killed === true
        return { ok: false, message: slow ? 'A leírás túl sokáig tartott, ezért leállítottam. Próbáld rövidebben.' : 'A felvételt nem sikerült leírni.' }
      } finally { busy = false }
    },
    dispose() {
      disposed = true
      job?.kill?.()
      // Now, not when the child has ended: the app may be gone by then.
      if (job) remove(job.dir)
    }
  }
}

/** A short text of an answer that can be read aloud: no code, no links, no markup, at most 400 characters. */
export function speakable(answer: unknown): string {
  if (typeof answer !== 'string') return ''
  const text = hideSecrets(visible(answer.slice(0, 20_000).replace(/\r\n?/g, '\n')))
    .replace(/^[ \t]*(```|~~~)[^]*?(?:^[ \t]*\1[^\n]*$|(?![^]))/gm, ' ')
    .replace(/```[^]*?(?:```|$)/g, ' ')
    .replace(/`[^`\n]*`/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/<[^>\n]*>/g, ' ')
    .replace(/\b[a-z][a-z0-9+.-]*:\/\/\S+|\bmailto:\S+|\bwww\.\S+|\b[\w-]+(?:\.[\w-]+)*\.[a-z]{2,}\/\S*/gi, ' ')
    .replace(/(?:[\w.~-]*[/\\]){2,}[\w.-]*/g, ' ')
    .replace(/\[elrejtve\]/g, 'rejtett adat')
    .split('\n')
    // Tables, indented code and lines of signs only.
    .filter((l) => !/^\s*\|/.test(l) && !/^(?: {4}|\t)(?!\s*(?:[-*+•]|\d+[.)])\s)/.test(l) && /[\p{L}\p{N}]/u.test(l))
    .map((l) => l.replace(/^\s*(?:#{1,6}|>|[-*+•]|\d+[.)](?=\s))\s*/, '').replace(/[*~]+|__/g, '').trim())
    .filter(Boolean)
    .map((l) => /[.!?:;,…]$/.test(l) ? l : `${l}.`)
    .join(' ')
    .replace(/\(\s*\)/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/ (?=[.,!?;:])/g, '')
    .trim()
  if (text.length <= SPEAK_MAX) return text
  const cut = text.slice(0, SPEAK_MAX)
  const sentence = /^[^]*[.!?…](?=\s)/.exec(cut)?.[0]
  if (sentence && sentence.length >= SPEAK_MAX / 3) return sentence
  return `${cut.slice(0, SPEAK_MAX - 1).replace(/\s+\S*$/, '')}…`
}
