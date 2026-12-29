import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'

const unix = { skip: process.platform === 'win32' }

function fixture(t: TestContext) {
  const home = mkdtempSync(join(tmpdir(), 'blue-test-'))
  t.after(() => rmSync(home, { recursive: true, force: true }))
  const bin = join(home, 'bin'), local = join(home, '.local', 'bin')
  mkdirSync(bin)
  mkdirSync(local, { recursive: true })
  // Only these programs exist for the runner. No real server, Docker or user session.
  for (const name of ['sh', 'nice', 'sed', 'sleep', 'ps']) {
    const file = '/bin/' + name
    symlinkSync(existsSync(file) ? file : '/usr/bin/' + name, join(bin, name))
  }
  symlinkSync(join(process.cwd(), 'assets', 'blue-cli.sh'), join(bin, 'blue'))
  const env: NodeJS.ProcessEnv = { HOME: home, PATH: bin, HASZNO_BLUE_SOCKET: join(home, 'control.sock'), XDG_CONFIG_HOME: home }
  const save = (name: string, value: string) => writeFileSync(join(home, name), value, { mode: 0o700 })
  save('app', `${process.execPath}\n${join(__dirname, '../../../blue-code/main.js')}\n\n`)
  const fake = () => {
    save('bin/git', '#!/bin/sh\ncase "$1" in rev-parse) echo "$BELOW" ;; cat-file) case "$3" in HEAD:./) exit "${MISSING:-0}" ;; esac; [ "$3" = "HEAD:$LOCK" ] ;; *) echo "$DIRTY"; exit "${UNKNOWN:-0}" ;; esac\n')
    save('.local/bin/hasznoserver', `#!/bin/sh
if [ "$1 $2" = "status --json" ]; then echo '{}'; exit "\${STATUS:-0}"; fi
printf '%s\\n' "$@"
exit "\${RESULT:-0}"
`)
  }
  const blue = (...args: string[]) => new Promise<{ code: number; out: string; err: string }>((done) => {
    const child = execFile('/bin/sh', [join(bin, 'blue'), 'test', ...args], { cwd: home, env, timeout: 10000 },
      (e, out, err) => done({ code: e ? Number(e.code) : 0, out, err }))
    child.stderr?.setEncoding('utf8').on('data', (text: string) => {
      if (text.includes('várok')) save('waiting', '')
    })
  })
  return { home, fake, save, env, blue }
}

test('blue test works without an app socket and explains each local choice', unix, async (t) => {
  const { blue, home, env, fake } = fixture(t)
  const here = await blue('echo "$PWD"; exit 7')
  assert.equal(here.code, 7)
  assert.match(here.out, /blue-test-/)
  assert.match(here.err, /nincs hasznoserver/)
  fake()
  assert.match((await blue('true')).err, /nincs beállítva/)
  env.HASZNOSERVER_SSH = 'example'
  env.STATUS = '1'
  assert.match((await blue('true')).err, /nem válaszol/)
  env.STATUS = '2'
  assert.match((await blue('true')).err, /nincs beállítva/)
  rmSync(join(home, 'app'))
  assert.equal((await blue('true')).code, 3)
})

test('the saved server gets one argument and its result is final', unix, async (t) => {
  const { blue, home, fake, env, save } = fixture(t)
  fake()
  mkdirSync(join(home, 'hasznoserver'))
  save('hasznoserver/host', 'example')
  for (const code of [0, 2, 8, 96]) {
    env.RESULT = String(code)
    const result = await blue('--db', 'echo local; exit 5')
    assert.equal(result.code, code)
    assert.equal(result.out, 'check\n--db\necho local; exit 5\n')
  }
  env.RESULT = '0'
  env.BELOW = 'web/'
  assert.equal((await blue('pnpm test')).out, 'check\ncd web && pnpm test\n')
  env.BELOW = "a b/it's/"
  assert.equal((await blue('true')).out, `check\ncd 'a b/it'\\''s' && true\n`)
  assert.equal((await blue('true; false')).out, `check\ncd 'a b/it'\\''s' || exit 96; true; false\n`)
  env.BELOW = ' web/'
  assert.equal((await blue('true')).out, `check\ncd ' web' && true\n`)
  env.BELOW = '-web/'
  assert.equal((await blue('true')).out, 'check\ncd ./-web && true\n')
  env.MISSING = '128'
  const missing = await blue('true')
  assert.deepEqual([missing.code, missing.out], [96, ''])
  env.UNKNOWN = '128'
  const unknown = await blue('echo local')
  assert.deepEqual([unknown.code, unknown.out], [96, ''])
  delete env.UNKNOWN
  env.DIRTY = '1'
  const dirty = await blue('echo local')
  assert.deepEqual([dirty.code, dirty.out], [2, ''])
  assert.match(dirty.err, /commit/)
})

test('the Claude cloud takes what would wait or run here, and never runs it twice', unix, async (t) => {
  const { blue, home, fake, env, save } = fixture(t)
  assert.equal((await blue('cloud', 'on')).code, 3)
  save('bin/fcc-worker', `#!/bin/sh
printf '%s\\n' cloud "$@"
echo "\${SAID:-[fcc-cloud] abc exit=\${RESULT:-0} (5 s in the cloud, USAGE output=1)}" >&2
exit "\${RESULT:-0}"
`)
  fake()
  assert.match((await blue('echo here')).out, /^here$/m)
  const on = await blue('cloud', 'on')
  assert.match(on.out, /nyilvános repóban bárki láthatja[^]*\(on\)/)
  env.RESULT = '7'
  env.BELOW = 'web/'
  const cloud = await blue('pnpm test')
  assert.deepEqual([cloud.code, cloud.out], [7, 'cloud\ntest\ncd web && pnpm test\n'])
  // A code without the line that names it is no result: not begun runs here, begun does not run again.
  env.SAID = '[fcc-cloud] no place now: 6 tests run already'
  assert.equal((await blue('exit 4')).code, 4)
  for (env.SAID of ['[fcc-cloud] abc has begun there', '[fcc-cloud] abc runs in https://claude.ai/code/session_1']) {
    assert.equal((await blue('exit 4')).code, 96)
  }
  delete env.SAID
  // The packages come first there, and only there.
  env.LOCK = 'pnpm-lock.yaml'
  assert.match((await blue('pnpm test')).out, /^cloud\ntest\n\(cd \. && pnpm install --frozen-lockfile\) [^\n]* exit 96; }; cd web && pnpm test\n$/)
  env.LOCK = 'web/package-lock.json'
  assert.match((await blue('pnpm test')).out, /^cloud\ntest\n\(cd web && npm ci [^\n]* exit 96; }; cd web && pnpm test\n$/)
  delete env.LOCK
  // The starter itself was killed: nobody knows how far it got.
  save('bin/fcc-worker.kept', readFileSync(join(home, 'bin/fcc-worker'), 'utf8'))
  save('bin/fcc-worker', '#!/bin/sh\nkill -9 $$\n')
  assert.equal((await blue('exit 4')).code, 96)
  save('bin/fcc-worker', readFileSync(join(home, 'bin/fcc-worker.kept'), 'utf8'))
  // Without a commit it runs here; where that is off, it says why not.
  env.DIRTY = '1'
  assert.equal((await blue('exit 4')).code, 4)
  await blue('local', 'off')
  const dirty = await blue('exit 4')
  assert.deepEqual([dirty.code, dirty.out], [2, ''])
  delete env.DIRTY
  assert.equal((await blue('exit 4')).code, 7)
  assert.equal((await blue('--db', 'exit 4')).code, 96)
  // The owner's server comes first, unless others wait there.
  env.HASZNOSERVER_SSH = 'example'
  assert.match((await blue('true')).out, /^check\n/)
  for (const line of ['{"places":2,"running":[{},{}],"waiting":[]}', '{"places":2,"running":[{}],"waiting":[{}]}']) {
    save('.local/bin/hasznoserver', `#!/bin/sh\nif [ "$1" = status ]; then echo '${line}'; exit 0; fi\nprintf '%s\\n' "$@"\n`)
    assert.match((await blue('true')).out, /^cloud\n/)
    env.SAID = 'no session'
    assert.match((await blue('true')).out, /^cloud\ntest\n[^]*check\n/)
    delete env.SAID
  }
  await blue('cloud', 'off')
  assert.match((await blue('true')).out, /^check\n/)
  assert.ok(existsSync(join(home, 'test-local-off')))
})

test('local off persists and still allows a server', unix, async (t) => {
  const { blue, fake, env } = fixture(t)
  assert.match((await blue('local')).out, /\(on\)/)
  await blue('local', 'off')
  assert.match((await blue('local')).out, /\(off\)/)
  assert.equal((await blue('exit 4')).code, 96)
  fake()
  env.HASZNOSERVER_SSH = 'example'
  assert.equal((await blue('exit 4')).code, 0)
  env.STATUS = '1'
  assert.equal((await blue('exit 4')).code, 96)
  await blue('local', 'on')
  assert.equal((await blue('exit 4')).code, 4)
})

test('the default command runs the project script with its own manager', unix, async (t) => {
  const { blue, home, fake, env, save } = fixture(t)
  fake()
  env.HASZNOSERVER_SSH = 'example'
  assert.equal((await blue()).code, 2)
  save('package.json', '{"scripts":{"test":"echo no test specified"}}')
  assert.equal((await blue()).code, 2)
  save('package.json', '{"scripts":{"test":"exit 0"}}')
  for (const [file, command] of [['package-lock.json', 'npm test'], ['pnpm-lock.yaml', 'pnpm test'], ['bun.lockb', 'bun run test'], ['yarn.lock', 'yarn test']] as const) {
    save(file, '')
    assert.equal((await blue()).out, 'check\n' + command + '\n')
    rmSync(join(home, file))
  }
})

test('a dead holder is reclaimed, nested calls run directly and a second caller waits', unix, async (t) => {
  const { blue, home } = fixture(t)
  const lock = join(home, '.cache', 'haszno', 'blue-test')
  mkdirSync(lock, { recursive: true })
  writeFileSync(join(lock, '99999999-dead'), '')
  assert.equal((await blue('true')).code, 0)
  // After a restart of the computer its number is another program's.
  mkdirSync(lock, { recursive: true })
  writeFileSync(join(lock, `${process.pid}-dead`), '')
  const first = blue('echo start > order; sh "$HOME/bin/blue" test "echo nested >> order"; n=0; while [ ! -f waiting ] && [ "$n" -lt 50 ]; do sleep 0.1; n=$((n+1)); done; echo end >> order')
  const file = join(home, 'order')
  for (let i = 0; i < 100 && !existsSync(file); i++) await sleep(25)
  const second = await blue('echo next >> order')
  assert.equal((await first).code, 0)
  assert.match(second.err, /várok/)
  assert.equal(readFileSync(file, 'utf8'), 'start\nnested\nend\nnext\n')
})

test('the command of a killed runner keeps its place until it ends', unix, async (t) => {
  const { blue, home, env } = fixture(t)
  const file = join(home, 'order')
  const child = execFile('/bin/sh', [join(home, 'bin', 'blue'), 'test', 'echo start > order; sleep 2; echo end >> order'], { cwd: home, env }, () => {})
  for (let i = 0; i < 200 && !existsSync(file); i++) await sleep(25)
  await sleep(200)
  child.kill('SIGKILL')
  const next = await blue('echo next >> order')
  assert.match(next.err, /várok/)
  assert.equal(readFileSync(file, 'utf8'), 'start\nend\nnext\n')
})

test('what an ended command left running does not go on beside the next one', unix, async (t) => {
  const { blue, home } = fixture(t)
  assert.equal((await blue('sleep 30 & echo $! > pid; exit 6')).code, 6)
  assert.throws(() => process.kill(Number(readFileSync(join(home, 'pid'), 'utf8')), 0))
})

test('a killed local command and missing Docker give no result', unix, async (t) => {
  const { blue, save, home } = fixture(t)
  assert.equal((await blue('kill -KILL $$')).code, 96)
  assert.equal((await blue('--db', 'exit 1')).code, 96)
  save('bin/docker', '#!/bin/sh\ncase "$1" in port) echo 127.0.0.1:4567 ;; ps) echo old1 old2 ;; rm) echo "$@" >> cleanup ;; esac\n')
  const db = await blue('--db', 'test "$DATABASE_URL" = "$TEST_DATABASE_ADMIN_URL" && echo "$DATABASE_URL"')
  assert.match(db.out, /:4567\/postgres/)
  // Those of a killed runner go before, its own afterwards.
  assert.match(readFileSync(join(home, 'cleanup'), 'utf8'), /^rm -f old1 old2\nrm -f blue-test-[\w-]+\n$/)
  // A test within a test leaves the database of the outer one alone.
  save('cleanup', '')
  assert.equal((await blue('--db', 'sh "$HOME/bin/blue" test --db "exit 0"')).code, 0)
  assert.match(readFileSync(join(home, 'cleanup'), 'utf8'), /^rm -f old1 old2\n(rm -f blue-test-[\w-]+\n){2}$/)
})

test('a stopped command cleans up after itself, and nothing of it is left', unix, async (t) => {
  const { home, env } = fixture(t)
  const child = execFile('/bin/sh', [join(home, 'bin', 'blue'), 'test', 'sh -c \'trap "echo clean > cleaned; exit 0" TERM; echo $$ > pid; while :; do sleep 0.1; done\' & wait'], { cwd: home, env, timeout: 15000 })
  const over = new Promise<number | null>((done) => child.once('exit', done))
  const pid = join(home, 'pid')
  for (let i = 0; i < 200 && !(existsSync(pid) && readFileSync(pid, 'utf8').trim()); i++) await sleep(25)
  child.kill('SIGINT')
  assert.equal(await over, 96)
  assert.equal(readFileSync(join(home, 'cleaned'), 'utf8'), 'clean\n')
  assert.throws(() => process.kill(Number(readFileSync(pid, 'utf8')), 0))
})

test('the command sees no keyboard, and the options of node that it was called with', unix, async (t) => {
  const { blue, env } = fixture(t)
  env.NODE_OPTIONS = '--max-old-space-size=3000'
  const seen = await blue('test -t 0 && echo keyboard; read x || echo nothing; echo "$NODE_OPTIONS"')
  assert.equal(seen.out, 'nothing\n--max-old-space-size=3000\n')
})
