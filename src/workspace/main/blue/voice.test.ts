import assert from 'node:assert/strict'
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import * as path from 'node:path'
import { test } from 'node:test'
import { createVoice, runProgram, speakable, SPEAK_MAX, VOICE_TIMEOUT, wavFile, wavSamples, type Runner, type RunOptions, type Voice } from './voice'

const speech = (seconds = 1): Buffer => wavFile(Buffer.alloc(Math.round(seconds * 32_000)))

interface Call { file: string; args: string[]; options: RunOptions }
interface Box { root: string; home: string; tmp: string; calls: Call[]; killed: number; voice: Voice }
type Answer = (call: Call) => Promise<string>

async function box(o: { programs?: string[]; ggml?: string[]; pt?: string[]; answer?: Answer }, check: (b: Box) => Promise<void>): Promise<void> {
  const root = mkdtempSync(path.join(tmpdir(), 'hv-'))
  const home = path.join(root, 'home'), tmp = path.join(root, 'tmp')
  for (const dir of [tmp, path.join(home, '.cache', 'whisper.cpp'), path.join(home, '.cache', 'whisper')]) mkdirSync(dir, { recursive: true })
  for (const name of o.ggml ?? []) writeFileSync(path.join(home, '.cache', 'whisper.cpp', name), 'model')
  for (const name of o.pt ?? []) writeFileSync(path.join(home, '.cache', 'whisper', name), 'model')
  const calls: Call[] = []
  const b = { root, home, tmp, calls, killed: 0 } as Box
  const run: Runner = (file, args, options) => {
    const call = { file, args, options }
    calls.push(call)
    return { done: (o.answer ?? (async () => ' Szia BLUE.\n'))(call), kill: () => { b.killed++ } }
  }
  b.voice = createVoice({
    find: async (name) => (o.programs ?? []).includes(name) ? path.join(root, 'bin', name) : null,
    run, home, tmp, platform: 'linux', env: { PATH: `relative${path.delimiter}${path.join(root, 'sys')}`, SECRET_TOKEN: 'x' }, systemDirs: []
  })
  try { await check(b) } finally { rmSync(root, { recursive: true, force: true }) }
}

test('the recording is a private temp file, read by whisper-cli in Hungarian, and deleted', () => {
  let seen = ''
  return box({
    programs: ['whisper-cli'], ggml: ['ggml-base.bin', 'ggml-small.bin', 'ggml-small.en.bin', 'ggml-silero-v5.bin'],
    answer: async ({ args }) => {
      seen = args.at(-1)!
      assert.equal(readFileSync(seen).length, 44 + 32_000)
      if (process.platform !== 'win32') assert.equal(statSync(seen).mode & 0o777, 0o600)
      return ' Szia BLUE, nézd meg a kosarat. [BLANK_AUDIO]\n'
    }
  }, async ({ voice, calls, tmp, home, root }) => {
    assert.deepEqual(await voice.transcribe(speech()), { ok: true, text: 'Szia BLUE, nézd meg a kosarat.' })
    const [call] = calls
    assert.equal(call.args[call.args.indexOf('-m') + 1], path.join(home, '.cache', 'whisper.cpp', 'ggml-small.bin'))
    assert.equal(call.args[call.args.indexOf('-l') + 1], 'hu')
    assert.equal(call.options.timeout, VOICE_TIMEOUT)
    assert.equal(call.options.env.SECRET_TOKEN, undefined)
    assert.equal(call.options.env.PATH, [path.join(root, 'bin'), path.join(root, 'sys')].join(path.delimiter))
    assert.equal(existsSync(seen), false)
    assert.deepEqual(readdirSync(tmp), [])
  })
})

test('openai whisper gets the model as a file, so it cannot download, and its text file is read', () => box({
  programs: ['whisper', 'ffmpeg'], pt: ['small.pt', 'tiny.en.pt'],
  answer: async ({ args }) => {
    writeFileSync(path.join(args[args.indexOf('--output_dir') + 1], 'speech.txt'), 'Mennyi a mai forgalom?\n')
    return ''
  }
}, async ({ voice, calls, home, tmp }) => {
  assert.deepEqual(await voice.transcribe(speech()), { ok: true, text: 'Mennyi a mai forgalom?' })
  assert.equal(calls[0].args[calls[0].args.indexOf('--model') + 1], path.join(home, '.cache', 'whisper', 'small.pt'))
  assert.deepEqual(readdirSync(tmp), [])
}))

test('old recordings left by a crash are removed at the start, and nothing else', () => {
  const root = mkdtempSync(path.join(tmpdir(), 'hv-'))
  const old = new Date(Date.now() - 2 * 3_600_000)
  const make = (name: string, at?: Date): string => {
    const dir = path.join(root, name)
    mkdirSync(dir)
    writeFileSync(path.join(dir, 'speech.wav'), 'x')
    if (at) utimesSync(dir, at, at)
    return dir
  }
  try {
    const left = make('haszno-voice-abc', old)
    const young = make('haszno-voice-new')
    const other = make('other-voice', old)
    const file = path.join(root, 'haszno-voice-file')
    writeFileSync(file, 'x')
    utimesSync(file, old, old)
    const link = path.join(root, 'haszno-voice-link')
    if (process.platform !== 'win32') symlinkSync(other, link)
    createVoice({ find: async () => null, tmp: root })
    assert.equal(existsSync(left), false)
    for (const kept of [young, path.join(other, 'speech.wav'), file]) assert.equal(existsSync(kept), true)
    if (process.platform !== 'win32') assert.equal(lstatSync(link).isSymbolicLink(), true)
  } finally { rmSync(root, { recursive: true, force: true }) }
})

test('what is missing is said in Hungarian and nothing is run', async () => {
  const cases: [Parameters<typeof box>[0], RegExp][] = [
    [{}, /whisper-cli/],
    [{ programs: ['whisper-cli'], ggml: ['ggml-base.en.bin'] }, /magyarul is értő modell/],
    [{ programs: ['whisper', 'ffmpeg'], pt: ['base.en.pt'] }, /nincs letöltött modellje/],
    [{ programs: ['whisper'], pt: ['base.pt'] }, /ffmpeg/]
  ]
  for (const [setup, expected] of cases) {
    await box(setup, async ({ voice, calls }) => {
      const status = await voice.status()
      assert.equal(status.ok, false)
      const res = await voice.transcribe(speech())
      assert.equal(res.ok, false)
      assert.match(res.ok ? '' : res.message, expected)
      assert.equal(calls.length, 0)
    })
  }
})

test('one at a time, and dispose kills the child and removes the recording', () => {
  let finish: (t: string) => void = () => undefined
  let started: () => void = () => undefined
  const running = new Promise<void>((ok) => { started = ok })
  return box({ programs: ['whisper-cli'], ggml: ['ggml-base.bin'], answer: () => new Promise((ok) => { finish = ok; started() }) }, async (b) => {
    const first = b.voice.transcribe(speech())
    const second = await b.voice.transcribe(speech())
    assert.equal(second.ok, false)
    await running
    assert.equal(readdirSync(b.tmp).length, 1)
    b.voice.dispose()
    assert.equal(b.killed, 1)
    assert.deepEqual(readdirSync(b.tmp), [])
    finish('késő')
    await first
    assert.equal(b.calls.length, 1)
  })
})

test('a failed or killed recogniser leaves no file and the next one can start', () => box({
  programs: ['whisper-cli'], ggml: ['ggml-base.bin'],
  answer: async () => { throw Object.assign(new Error('timeout'), { killed: true }) }
}, async ({ voice, tmp, calls }) => {
  const res = await voice.transcribe(speech())
  assert.match(res.ok ? '' : res.message, /túl sokáig/)
  assert.deepEqual(readdirSync(tmp), [])
  await voice.transcribe(speech())
  assert.equal(calls.length, 2)
}))

test('only a short 16 kHz mono 16 bit WAV is taken', () => {
  assert.equal(wavSamples(speech(60)).ok, true)
  assert.equal(wavSamples(speech(60.01)).ok, false)
  assert.equal(wavSamples(speech(0.1)).ok, false)
  assert.equal(wavSamples('RIFF').ok, false)
  assert.equal(wavSamples(Buffer.alloc(32_044)).ok, false)
  const stereo = speech()
  stereo.writeUInt16LE(2, 22)
  assert.equal(wavSamples(stereo).ok, false)
  const fast = speech()
  fast.writeUInt32LE(44_100, 24)
  assert.equal(wavSamples(fast).ok, false)
  const lying = speech()
  lying.writeUInt32LE(999_999, 40)
  assert.equal(wavSamples(lying).ok, false)
  assert.equal(wavSamples(new Uint8Array(speech())).ok, true)
})

test('the real runner passes arguments without a shell and keeps the env it was given', async () => {
  const env: Record<string, string> = { ONLY: 'this', ...(process.env.SystemRoot ? { SystemRoot: process.env.SystemRoot } : {}) }
  const out = await runProgram(process.execPath, ['-e', 'process.stdout.write(process.argv[1] + " " + process.env.ONLY + " " + process.env.HOME)', '$(echo no); &'], { cwd: tmpdir(), env, timeout: 30_000 }).done
  assert.equal(out, '$(echo no); & this undefined')
})

test('what is read aloud has no code, no links, no secrets and at most 400 characters', () => {
  const said = speakable('## Kész\n\n- A **kosár** javítva, lásd [a lapot](https://pelda.hu/kosar).\n```ts\nconst rejtett = 1\n```\nFuttasd: `npm test`, vagy nézd: www.pelda.hu és src/app/cart.ts\n| a | b |\ntoken=abc123')
  assert.match(said, /^Kész\. A kosár javítva, lásd a lapot\./)
  for (const no of [/http/, /www/, /const/, /npm/, /src/, /\|/, /\*/, /#/, /abc123/]) assert.doesNotMatch(said, no)
  assert.equal(speakable('Előtte.\n```\nsosem zárt kód'), 'Előtte.')
  const long = speakable('Ez egy mondat a boltról. '.repeat(40))
  assert.ok(long.length <= SPEAK_MAX && long.endsWith('boltról.'))
  const unbroken = speakable('szó '.repeat(300))
  assert.ok(unbroken.length <= SPEAK_MAX && unbroken.endsWith('…'))
  assert.equal(speakable(null), '')
})
