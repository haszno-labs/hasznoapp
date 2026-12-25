import assert from 'node:assert/strict'
import { test } from 'node:test'
import { screenChat, words } from './chat'
import { claudeItems, codexItems } from './record-parse'
import { hideSecrets } from './hide'
import { hideMore } from './secrets'

const S = 'Hunter2-x'
/** S stands for the secret; nothing of it may be left. */
const SECRET = [
  `AWS_SECRET_ACCESS_KEY=wJal/K7M/bPx${S}`, `aws_secret_access_key = ${S}`, `SECRET_KEY=${S}`, `HASZNO_SECRET_KEY=${S}`, `ENCRYPTION_KEY=${S}`, `PRIVATE_KEY=${S}`, `STRIPE_KEY: ${S}`, `APP_KEY="${S}"`,
  `DB_PASS=${S}`, `smtpPass: '${S}'`, `{ user: 'x', pass: "${S}" }`, `PGPASSWORD=${S} psql`, `MYSQL_PWD=${S}`, `PASSWORD_2=${S}`, `clientSecret: "${S}",`, `accessKeyId = ${S}`,
  `curl -u admin:${S} https://a.hu`, `curl --user "admin:két ${S}" https://a.hu`, `sshpass -p ${S} ssh a`, `sshpass -p${S} ssh a`, `mysql -h db -u root -p${S} bolt`, `docker login -u a -p ${S}`, `redis-cli -h a -a ${S}`,
  `psql --password ${S}`, `gh auth login --token ${S}`, `tool --api-key=${S}`, `tool --db-password "két ${S}"`, `machine a.hu login b password ${S}`,
  `Cookie: sid=1; other=${S}`, `-H 'Cookie: sid=1; b=${S}'`, `"Set-Cookie": "sid=${S}"`, `Authorization: ApiKey ${S}`, `-H "Authorization: Digest a b ${S}"`,
  `https://hooks.slack.com/services/T0/B0/${S}`, `https://discord.com/api/webhooks/1/${S}`, `https://api.telegram.org/bot12:${S}/x`, `postgres://u:a/b${S}@db/x`,
  `{\\"password\\":\\"${S}\\"}`, `{"a":"{\\\\\\"token\\\\\\":\\\\\\"két ${S}\\\\\\"}"}`, `password: "two ${S}"`, `password: "a\\" ${S}"`, `password: |\n  ${S}`, `password:\n  ${S}`, `<password>két ${S}</password>`,
  `KEY="-----BEGIN RSA PRIVATE KEY-----\nabc\n${S}\n-----END RSA PRIVATE KEY-----"`, `-----BEGIN PRIVATE KEY-----\nabc\n${S}`, `    12→SECRET_KEY=${S}`, `+DB_PASS=${S}`, `jelszó: ${S}`,
  `define( 'DB_PASSWORD', '${S}' );`, `define('AUTH_KEY', 'két ${S}');`, `define('AUTH_SALT','${S}');`, `$config['db_pass'] = '${S}';`, `$_ENV['DB_PASSWORD'] = '${S}';`, `os.environ["SECRET_KEY"] = "${S}"`, `'password' => '${S}',`,
  `env('DB_PASSWORD', '${S}')`, `env("SECRET_KEY", default="${S}")`, `os.getenv("API_TOKEN", "${S}")`, `os.getenv("API_TOKEN") or "${S}"`, `process.env.API_KEY || '${S}'`, `process.env.API_KEY ?? '${S}'`,
  `- name: DB_PASSWORD\n  value: ${S}`, `- name: DB_PASSWORD\n  value: "két ${S}"`, `{"name":"API_TOKEN","value":"${S}"}`, `{ "name": "STRIPE_KEY", "value": "${S}" }`, `<add key="ApiKey" value="${S}" />`,
  `API key: ${S}`, `Secret access key: ${S}`, `Secret key: ${S}`, `API kulcs: ${S}`, `API-kulcs: ${S}`, `**Password:** ${S}`, `**Password**: ${S}`, `- **API key:** \`${S}\``, `| DB_PASSWORD | ${S} |`, `| \`DB_PASSWORD\` | \`${S}\` |`,
  `_auth = ${S}`, `"auth": "${S}"`, `CREATE USER a PASSWORD '${S}'`, `IDENTIFIED BY '${S}'`, `ENV DB_PASSWORD ${S}`, `const password: string = '${S}'`, `password: str = "${S}"`, `$dbpass = '${S}'`, `curl -su admin:${S} a.hu`,
  `passwords: ["a", "${S}"]`, `API_KEYS=${S},b`, `<Password type="x">${S}</Password>`, `\${DB_PASSWORD:-${S}}`
]
test('what looks like a key or a password does not go out, however it is written', () => {
  for (const line of SECRET) for (const text of [line, `előtte\n${line}\nutána`]) {
    const out = words(text, 4000), screen = screenChat(text).items.map((i) => 'text' in i ? i.text : '').join()
    for (const got of [out, screen]) assert.ok(!got.includes(S) && got.includes('[elrejtve]'), `${line} -> ${got}`)
    if (text !== line && !line.startsWith('-----BEGIN')) assert.match(out, /^előtte\n[^]*\nutána$/, line)
  }
  for (const key of ['sk_test_4eC39HqL', 'ghp_abcdefghijkl', 'xoxb-12-ab', 'AKIAIOSFODNN7EXAMPLE', 'eyJhbGciOiJI.eyJzdWIi.abc', 'MIIEvQIBADANBgkqhkiG9w0BAQEFAASCBKcwggSjAgEAAoIBAQC7+/x1'])
    assert.equal(words(`ez: ${key} volt`, 4000), 'ez: [elrejtve] volt')
})

test('a value in the next line of a command, or the one for when nothing is there, does not go out either', () => {
  for (const line of [
    ...['tool --password', 'tool --token', 'tool --client-secret', 'redis-cli -h a -a', 'redis-cli \\\n  -a', 'sshpass -p', 'docker login -u a -p', 'docker login \\\n  -p', 'mongosh -u a -p', 'zip -P', 'zip -r \\\n  -P', 'SECRET_KEY =', 'APP_KEY =', 'ENV A_TOKEN'].flatMap((c) => [`${c} \\\n  ${S}`, `${c} \\\n"két ${S}"`]),
    ...['curl -u', 'curl https://a.hu \\\n  -u', 'curl --user', 'curl --user=', 'wget --user'].flatMap((c) => [`${c} \\\n  anna:${S}`, `${c} \\\n  "anna:${S}"`]),
    `curl -H "Authorization: Bearer \\\n  ${S}"`, `curl -H "Authorization: \\\n  Bearer ${S}"`, `x: Bearer \\\n  ${S}`, `sshpass -p\\\n${S} ssh a`, `mysql -u a -p\\\n${S} bolt`, `7z a \\\n  -p${S} a.7z`, `tool --password \\\r\n  ${S}`, `tool --password \\ ${S}`, `│ tool --password \\\n│   ${S}`, `+tool --password \\\n+  ${S}`, `12→tool --password \\\n13→  ${S}`, `f({cmd:"tool --password \\\\\\n  ${S}"})`,
    `SECRET_KEY = env("SECRET_KEY", default="${S}")`, `SECRET_KEY = env("SECRET_KEY", "két ${S}")`, `APP_KEY = env("APP_KEY", default="${S}")`, `'password' => env('DB_PASSWORD', '${S}'),`, `SECRET_KEY = config("SECRET_KEY", cast=str, default="${S}")`, `SECRET_KEY = os.environ.get(\n    "SECRET_KEY",\n    "${S}",\n)`, `jwtSecret: config.get("jwt", { default: "${S}" })`, `{"a":"SECRET_KEY = env(\\"SECRET_KEY\\", default=\\"${S}\\")"}`,
    `const token = process.env.TOKEN || "${S}"`, `const token: string = process.env.A ?? process.env.B ?? '${S}'`, `token = os.getenv("A") or "${S}"`, `token = os.getenv("A") \\\n    or "${S}"`, `token = a if a else "${S}"`, `password: process.env.PW ? process.env.PW : "${S}"`, `$password = getenv("PW") ?: "${S}";`, `token = ENV.fetch("TOKEN") { "${S}" }`,
    // The next line has a name of its own.
    `password = \\\n    env("DB_PASSWORD", "${S}")`, `token = \\\nSECRET_KEY = ${S}`, `TOKEN= \\\nBearer ${S}`
  ]) assert.ok(!words(line, 4000).includes(S) && words(line, 4000).includes('[elrejtve]'), `${line} -> ${words(line, 4000)}`)
  assert.equal(words('SECRET_KEY = env("SECRET_KEY", default="titok")', 4000), 'SECRET_KEY = [elrejtve] default="[elrejtve]")')
  assert.equal(words('tool --password \\\n  titok \\\n  --host a', 4000), 'tool --password \\\n  [elrejtve] \\\n  --host a')
  // What stands there is no value: the name of a database or a file, the next option, where the secret is kept, an empty text.
  for (const text of ['mysql -h a -p \\\n  bolt', 'unzip -p \\\n  a.zip', '7z a -p \\\n  a.7z', 'tool --password \\\n  --host a', 'tool --token \\\n  "$API_TOKEN"', 'curl -u \\\n  "$API_TOKEN" x', 'curl -s \\\n  https://a.hu \\\n  -o b', 'docker run \\\n  -p 80:80 \\\n  nginx']) assert.equal(words(text, 4000), text)
  for (const [text, shown] of [['token = process.env.TOKEN || ""', '|| ""'], ['if (token === a) return b || "Nincs"', '"Nincs"'], ['{ token: a, "name": "x" }', '"name": "x"'], ['token = h("name", "utf8")', '"utf8"'], ['Password: yes or "no"', '"no"']] as const) assert.ok(words(text, 4000).includes(shown), words(text, 4000))
})

test('a key in the next line may end in equals signs or begin with a dash', () => {
  for (const key of ['gCUdrzFMfXPoHZM148HKuQ==', 'abcdefghijklmnopqrstuvwxyzABCDEFGH1=', '-Zq7tR2mXw9LkPv4', '-aBcDeFgHiJkLmNoPqRs'])
    for (const [before, after] of [['docker login -u a --password', 'registry.hu'], ['tool --token', '--host a'], ['x: Bearer', ''], ['TOKEN=', ''], ['redis-cli -a', 'ping'], ['sshpass -p', 'ssh a']] as const) {
      const text = `${before} \\\n  ${key}${after ? ` \\\n  ${after}` : ''}`
      assert.ok(!hideSecrets(text).includes(key), hideSecrets(text))
      assert.ok(!words(text, 4000).includes(key), words(text, 4000))
    }
  for (const text of ['tool --password \\\n  --host a', 'tool --password \\\n  -o b', 'tool --token \\\n  -Xmx2g a', 'curl -s \\\n  -o b https://a.hu']) assert.equal(hideSecrets(text), text)
})

test('ordinary words stay as they are', () => {
  for (const text of ['# pass 284\n# fail 1', 'pass: 284, fail: 1', '12 passed, 3 tokens left', 'max_tokens: 4096', 'A jelszó megváltozott, minden teszt átment.', 'bypass: true', 'monkey: banana', 'git push -u origin main', 'docker run -p 80:80 nginx',
    'src/workspace/main/blue/chat.ts:12:const a = 1', 'https://haszno.com/app/blue?tab=1', 'cookie-k és süti', 'if (a === b) return c', 'name: haszno\nvalue: 12', '| név | ár |', 'author: "Anna"', 'A kulcs a lábtörlő alatt van.', 'const auth = useAuth()', '3f2a1bc fix: the key of the list'])
    assert.equal(words(text, 4000), text)
})

test('nothing says whose computer it is', () => {
  for (const text of ['gcc -I/home/jane/project/include', 'gcc -L/Users/jane/lib', '{"a":"x\\n/home/jane/b"}', 'C:\\Users\\jane\\b.ts', '/home/jane/My Project/a.ts', '/home/jane', '"C:\\\\Users\\\\jane\\\\b"']) assert.ok(!words(text, 4000).includes('jane'), text)
})

const claude = (blocks: unknown[], type = 'assistant'): string => JSON.stringify({ type, uuid: 'u', message: { content: blocks } })
test('a key in the title of a step is hidden too, also where the title is cut', () => {
  const key = `ghp_${'aB3'.repeat(12)}`
  const [codex] = codexItems([JSON.stringify({ type: 'response_item', payload: { type: 'custom_tool_call', call_id: 'c', name: 'exec', input: `${'x '.repeat(90)}${key} y` } })])
  assert.ok(codex?.kind === 'tool')
  assert.ok(!words(codex.title, 200).includes('aB3'), codex.title)
  // A field that says what it is, with a value that does not.
  const [step] = claudeItems([claude([{ type: 'tool_use', id: 't', name: 'mcp__x__login', input: { password: 'két szó', user: 'anna' } }])])
  assert.ok(step?.kind === 'tool')
  assert.deepEqual([step.title, step.input], ['anna', 'password: [elrejtve]\nuser: anna'])
})

test('no text can hold up the app', { timeout: 60_000 }, () => {
  const many = (part: string): string => part.repeat(Math.ceil(400_000 / part.length))
  const PARTS = ['<system-reminder ', '<system-reminder>', '</system-reminder ', '<image ', '<pasted_content ', '<command-args>', '<command-name>/', '<oai-mem-citation>', 'password', 'secret-', 'secret_key', 'secret1', 'token1', 'api_key', 'x_KEY1', 'pass:"', 'password:  ', 'password: \\', 'sk-', 'zip -', 'zip \\\n', '--token \\\n', '--token \\ ', ' -u \\\n', 'token=a||', 'token=f("a",', 'token=a ? b : ', 'curl -u ', '<a_', 'AbC1', '--a-', '-----BEGIN PRIVATE KEY', '-----BEGIN PRIVATE KEY-----', '://a:', 'mysql ', 'login a ', ' -u "a:', 'cookie:', 'password:\\"', 'password:"\\', 'password: |\n', '/home/', 'aB3/', 'eyJaaaaaaaa.', 'eyJ-', 'name:', 'key="', 'name: a_', '$a', 'ENV a_', 'password ', 'pass|', 'token: a<', "'password',", 'identified ', ' -aau ', '**', 'password:[', '<password a', '\\', ' ', '\n', '"']
  let slowest = { ms: 0, part: '' }
  for (const part of PARTS) {
    const text = many(part), at = performance.now()
    claudeItems([claude([{ type: 'text', text: `<command-name>/a</command-name>${text}` }], 'user'), claude([{ type: 'tool_use', id: 't', name: 'Bash', input: { command: 'x' } }]), claude([{ type: 'tool_result', tool_use_id: 't', content: text }], 'user')])
    codexItems([JSON.stringify({ type: 'response_item', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text }] } })])
    words(text, 8000)
    screenChat(text.slice(0, 20_000))
    const ms = performance.now() - at
    if (ms > slowest.ms) slowest = { ms, part }
  }
  assert.ok(slowest.ms < 1500, `${slowest.part}: ${Math.round(slowest.ms)} ms`)
  // One long run of the same sign behind a name, longer than a chat gives it at once.
  for (const part of ['token = ', 'token: ', 'token:a=', 'token=a||', 'token=f("a",', 'token=a or ', 'token=a ? b ', '"password"', '"password",', 'password', 'name: X_TOKEN', 'getenv("TOKEN")', '--password ', '--password \\\n', 'curl -u \\\n', 'Bearer \\\n', 'cookie: '])
    for (const sign of [' ', '\n', '\\', '\\\n', '?', '(', 'a||', 'a.']) {
      const at = performance.now()
      hideMore(`${part}${sign.repeat(60_000 / sign.length)}`)
      assert.ok(performance.now() - at < 1500, `${JSON.stringify([part, sign])}: ${Math.round(performance.now() - at)} ms`)
    }
})
