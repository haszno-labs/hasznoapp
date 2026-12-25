import assert from 'node:assert/strict'
import { test } from 'node:test'
import { screenChat, words } from './chat'
import { claudeItems, codexItems } from './record-parse'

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
  const PARTS = ['<system-reminder ', '<system-reminder>', '</system-reminder ', '<image ', '<pasted_content ', '<command-args>', '<command-name>/', '<oai-mem-citation>', 'password', 'secret-', 'secret_key', 'secret1', 'token1', 'api_key', 'x_KEY1', 'pass:"', 'password:  ', 'password: \\', 'sk-', 'zip -', 'curl -u ', '<a_', 'AbC1', '--a-', '-----BEGIN PRIVATE KEY', '-----BEGIN PRIVATE KEY-----', '://a:', 'mysql ', 'login a ', ' -u "a:', 'cookie:', 'password:\\"', 'password:"\\', 'password: |\n', '/home/', 'aB3/', 'eyJaaaaaaaa.', 'eyJ-', 'name:', 'key="', 'name: a_', '$a', 'ENV a_', 'password ', 'pass|', 'token: a<', "'password',", 'identified ', ' -aau ', '**', 'password:[', '<password a', '\\', ' ', '\n', '"']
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
})
