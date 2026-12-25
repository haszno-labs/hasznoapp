import assert from 'node:assert/strict'
import test from 'node:test'
import { createRepos } from './repos'

const origin = 'https://haszno.example'
const repo = (id: number, fullName: string) => ({ id, fullName, role: 'other' })

function server(answers: Record<string, () => Response | Promise<Response>>) {
  const calls: { key: string; body: unknown; init: RequestInit }[] = []
  const sessionFetch = (async (url: string, init: RequestInit) => {
    const key = `${init.method} ${url.replace(origin + '/api/shop/code-repos/my', '')}`
    calls.push({ key, body: init.body ? JSON.parse(String(init.body)) : undefined, init })
    return answers[key]!()
  }) as unknown as typeof fetch
  return { calls, sessionFetch }
}

const lists = {
  'GET ': () => Response.json({ githubConnected: true, repos: [repo(1, 'me/shop')] }),
  'GET /available': () => Response.json({ repos: [{ fullName: 'Me/Shop' }, { fullName: 'me/app' }, { fullName: 'bad name' }] })
}

test('lists the linked repositories and the ones that can still be linked', async () => {
  const { calls, sessionFetch } = server(lists)
  const repos = createRepos(origin, sessionFetch, () => {})
  await Promise.all([repos.load(), repos.load()])
  assert.equal(calls.length, 2)
  assert.equal(repos.view().phase, 'ready')
  assert.deepEqual(repos.view().linked, [{ id: 1, fullName: 'me/shop' }])
  assert.deepEqual(repos.view().available, [{ fullName: 'me/app' }])
  assert.equal(repos.context(), '')
  repos.toggle(1)
  repos.toggle(99)
  assert.match(repos.context(), /me\/shop \(repoId: 1\)/)
  repos.toggle(1)
  assert.match(repos.context(), /levette/)
  assert.equal(repos.context(), '')
})

test('a passing server error keeps what is attached; losing the right to see it does not', async () => {
  let status = 200
  const { sessionFetch } = server({ ...lists, 'GET ': () => status === 200 ? lists['GET ']() : Response.json({}, { status }) })
  const repos = createRepos(origin, sessionFetch, () => {})
  await repos.load()
  repos.toggle(1)
  status = 502
  await repos.load()
  assert.deepEqual([repos.view().phase, repos.view().attached], ['ready', [1]])
  assert.notEqual(repos.view().message, '')
  status = 403
  await repos.load()
  assert.deepEqual([repos.view().phase, repos.view().attached, repos.view().linked], ['error', [], []])
})

test('another conversation brings its own repositories, also when the list comes later', async () => {
  let up = false
  const { sessionFetch } = server({ ...lists, 'GET ': () => up ? lists['GET ']() : Response.json({}, { status: 502 }) })
  const repos = createRepos(origin, sessionFetch, () => {})
  repos.restore([1, 9])
  await repos.load()
  assert.deepEqual(repos.attached(), [1, 9])
  up = true
  await repos.load()
  assert.deepEqual([repos.attached(), repos.view().attached], [[1], [1]])
  repos.restore([])
  assert.deepEqual(repos.attached(), [])

  // Nothing of it is linked any more: what the owner links next is not taken off again.
  let linked: unknown[] = []
  const later = createRepos(origin, server({
    ...lists, 'GET ': () => Response.json({ githubConnected: true, repos: linked }),
    'POST ': () => { linked = [repo(2, 'me/app')]; return Response.json(linked[0], { status: 201 }) }
  }).sessionFetch, () => {})
  later.restore([1])
  await later.load()
  await later.link('me/app')
  await later.load()
  assert.deepEqual([later.attached(), later.view().attached], [[2], [2]])
  repos.restore([1])
  assert.deepEqual(repos.view().attached, [1])
})

test('a linking whose answer was lost shows up as linked', async () => {
  let linked = false
  const { sessionFetch } = server({
    ...lists,
    'GET ': () => Response.json({ githubConnected: true, repos: linked ? [repo(1, 'me/shop'), repo(2, 'me/app')] : [repo(1, 'me/shop')] }),
    'POST ': () => { linked = true; return Promise.reject(new Error('timeout')) }
  })
  const repos = createRepos(origin, sessionFetch, () => {})
  await repos.load()
  await repos.link('me/app')
  assert.deepEqual(repos.view().linked.map(({ id }) => id), [1, 2])
  assert.equal(repos.view().message, '')
})

test('linking works only from the list, marks the origin and attaches the repository', async () => {
  const { calls, sessionFetch } = server({ ...lists, 'POST ': () => Response.json(repo(2, 'me/app'), { status: 201 }) })
  const repos = createRepos(origin, sessionFetch, () => {})
  await repos.load()
  await repos.link('stranger/repo')
  assert.equal(calls.length, 2)
  await repos.link('me/app')
  assert.deepEqual(calls[2]!.body, { repo: 'me/app' })
  assert.equal((calls[2]!.init.headers as Record<string, string>).Origin, origin)
  assert.deepEqual(repos.view().attached, [2])
  assert.deepEqual(repos.view().available, [])
  assert.match(repos.context(), /me\/app \(repoId: 2\)/)
})

test('a list still being read does not lose the repository linked meanwhile', async () => {
  const { sessionFetch } = server({ ...lists, 'POST ': () => Response.json(repo(2, 'me/app'), { status: 201 }) })
  const repos = createRepos(origin, sessionFetch, () => {})
  await repos.load()
  await Promise.all([repos.load(), repos.link('me/app')])
  assert.deepEqual(repos.view().linked.map(({ id }) => id), [1, 2])
  assert.deepEqual(repos.view().attached, [2])
})

test('a repository whose GitHub Actions could run is linked only after the owner accepts exactly that', async () => {
  let accepted = false
  const { calls, sessionFetch } = server({ ...lists, 'POST ': () => accepted
    ? Response.json(repo(2, 'me/app'), { status: 201 })
    : Response.json({ error: 'x', code: 'ci_risk_ack_required', risks: ['deploy.yml'], fingerprint: 'f1' }, { status: 409 }) })
  const repos = createRepos(origin, sessionFetch, () => {})
  await repos.load()
  await repos.link('me/app', true)
  assert.equal(calls.length, 2)
  await repos.link('me/app')
  assert.deepEqual(repos.view().risk, { fullName: 'me/app', risks: ['deploy.yml'], fingerprint: 'f1' })
  assert.equal(repos.view().linked.length, 1)
  accepted = true
  await repos.link('me/app', true)
  assert.deepEqual(calls.at(-1)!.body, { repo: 'me/app', ciRiskAcknowledged: true, ciRiskFingerprint: 'f1' })
  assert.equal(repos.view().risk, null)
  assert.deepEqual(repos.view().attached, [2])
})

test('says what is wrong: no GitHub, not the owner, offline', async () => {
  const phase = async (answers: Parameters<typeof server>[0]) => {
    const repos = createRepos(origin, server(answers).sessionFetch, () => {})
    await repos.load()
    return [repos.view().phase, repos.view().message]
  }
  assert.deepEqual(await phase({ 'GET ': () => Response.json({ githubConnected: false, repos: [] }) }), ['no-github', ''])
  assert.deepEqual(await phase({ ...lists, 'GET /available': () => Response.json({ code: 'github_token_invalid' }, { status: 409 }) }), ['no-github', ''])
  assert.deepEqual(await phase({ 'GET ': () => Response.json({ error: 'Csak a tulajdonos.' }, { status: 403 }) }), ['error', 'Csak a tulajdonos.'])
  assert.equal((await phase({ 'GET ': () => Promise.reject(new Error('offline')) }))[0], 'error')
})

test('a refused linking says why and leaves the repository in the list', async () => {
  const { sessionFetch } = server({ ...lists, 'POST ': () => Response.json({ error: 'Nincs írási jog.' }, { status: 403 }) })
  const repos = createRepos(origin, sessionFetch, () => {})
  await repos.load()
  await repos.link('me/app')
  assert.equal(repos.view().message, 'Nincs írási jog.')
  assert.deepEqual(repos.view().available, [{ fullName: 'me/app' }])
  assert.equal(repos.view().linking, null)
})

test('a second try during the reload after a failed one is not overwritten', async () => {
  let tries = 0
  const { sessionFetch } = server({ ...lists, 'POST ': () => ++tries === 1
    ? Response.json({ error: 'Most nem megy.' }, { status: 502 })
    : Response.json(repo(2, 'me/app'), { status: 201 }) })
  let second: Promise<void> | undefined
  const repos = createRepos(origin, sessionFetch, () => {
    if (tries === 1 && !repos.view().linking) second ??= Promise.resolve().then(() => repos.link('me/app'))
  })
  await repos.load()
  await repos.link('me/app')
  await second
  assert.equal(tries, 2)
  assert.deepEqual(repos.view().linked.map(({ id }) => id), [1, 2])
  assert.equal(repos.view().message, '')
})

test('an answer that arrives after an account switch is dropped', async () => {
  let answer!: (value: Response) => void
  const { sessionFetch } = server({ ...lists, 'GET ': () => new Promise<Response>((resolve) => { answer = resolve }) })
  const repos = createRepos(origin, sessionFetch, () => {})
  const pending = repos.load()
  repos.reset()
  answer(lists['GET ']())
  await pending
  assert.deepEqual(repos.view().linked, [])
})
