// „Automata mód”: which command goes without the owner, and which answer to another agent's question.
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import * as path from 'node:path'
import { test } from 'node:test'
import { judgeChoice, type Choice } from './auto'
import { HOLDS, plainText } from './auto-rules'
import { callsIn, type Call } from './context'
import { dangers } from './danger'
import { look } from './danger-look'
import { parsePrompt, type Prompt } from './machine'

// Not in /tmp: what lies there is nobody's project.
const box = realpathSync(mkdtempSync(path.join(homedir(), 'haszno-auto-')))
const folder = path.join(box, 'bolt')
for (const dir of ['web', 'src', 'scripts', '.git/objects', '.git/refs/heads']) mkdirSync(path.join(folder, dir), { recursive: true })
const on = (branch: string): void => writeFileSync(path.join(folder, '.git/HEAD'), branch.includes(' ') ? branch : `ref: refs/heads/${branch}\n`)
on('munka')
writeFileSync(path.join(folder, 'package.json'), JSON.stringify({ scripts: { test: 'vitest run', build: 'rm -rf dist && tsc', lint: 'eslint . && npm run deploy', check: 'npm run other' } }))
writeFileSync(path.join(folder, 'scripts/ok.sh'), '#!/bin/bash\nset -e\nls -la\ngit status\n')
writeFileSync(path.join(folder, 'scripts/bad.sh'), '#!/bin/bash\nls\ngit push origin main\n')
writeFileSync(path.join(folder, '.env'), 'A=1')
writeFileSync(path.join(folder, 'a.txt'), 'x')
symlinkSync(path.join(folder, '.env'), path.join(folder, 'adat.txt'))
test.after(() => rmSync(box, { recursive: true, force: true }))
const goes = (command: string, where = folder): boolean => { const { rows, owners } = look(command, where); return !rows.length && owners === null }

const FREE = [
  'git status', 'git status --short && git log --oneline -5', 'git diff HEAD~1 -- src', 'git fetch origin main && git merge origin/main', 'git fetch origin && git merge --no-edit origin/main', 'git pull origin main', 'git pull',
  'git add -A && git commit -m \'Javítás: a kosár merge után is él\'', 'git commit -m "$(cat <<\'EOF\'\nJavítás: push előtt\n\nEz itt.\nEOF\n)"', 'ls -la src', 'cat a.txt | head -20', 'grep -rn "deploy" src | head',
  'rg -n \'merge|push\' src', 'pnpm test', 'npm test -- src/a.test.ts', 'npm run build', 'pnpm --filter api test', 'pnpm -r typecheck', 'npx tsc --noEmit', 'npx vitest run test/orders.test.ts', 'pnpm exec vitest run',
  'node --test dist/a.test.js', 'node --version', 'sed -n 1,50p a.txt', 'sed -i \'s/a/b/\' a.txt', 'find . -name \'*.ts\' -not -path \'./node_modules/*\' | head', 'find src -name \'*.ts\' -exec grep -l foo {} \\;',
  'find src -name \'*.ts\' | xargs grep -n foo', 'wc -l src/*.ts', 'mkdir -p src/uj && touch src/uj/a.ts', 'cp a.txt src/b.txt', 'echo szia > uj.txt', 'for f in 1 2 3; do echo $f; done', 'bash scripts/ok.sh', './scripts/ok.sh',
  'timeout 60 pnpm test 2>&1 | tail -30', 'NODE_OPTIONS=--max-old-space-size=4096 npx tsc -p .', 'curl -s http://localhost:3000/api/health', 'gh pr view 12', 'gh pr checks 12 | cat', 'gh pr list --state open',
  'git switch -c uj-ag', 'git checkout -b x origin/main', 'git stash list', 'git stash', 'ps aux | grep node', 'df -h', 'cd src && ls', 'rm -rf dist', 'pnpm install --frozen-lockfile', 'cat .env.example 2>/dev/null',
  'test -f a.txt && echo van', 'git show HEAD:src/a.ts', 'date +%F', 'jq .scripts package.json', 'make test', 'echo "$HOME"', 'tail -n 50 /tmp/x.log', 'git branch --show-current', 'git worktree list', 'git log --merges',
  'awk \'{print $1}\' a.txt', 'sort a.txt | uniq -c | sort -rn', 'cat <<\'EOF\' > jegyzet.md\ngit push origin main\nEOF', 'grep -n \'foo()\' src/a.ts', 'grep -n "foo()" src/a.ts', 'grep -E \'x$\' a.txt',
  'cat > src/x.ts <<\'EOF\'\nfunction a() { return 1 }\nEOF', 'git stash -u', 'git stash push -m \'x\'', 'npm test -- --run src/a.test.ts', 'ps -eo pid,etime', 'xargs grep foo < a.txt'
]
const ASKED = [
  'cat .git/config', 'git log -p -- .env', 'cp .env x.txt', 'npx tsc --outDir /etc', 'rm -rf dist/../src', 'gh auth token', 'cat ~/.claude.json', 'nslookup $(cat a.txt).x',
  'git push', 'git push origin munka', 'git  pu\\\nsh', 'g"it" push', 'git -c alias.x=push x', 'git merge munka2', 'git checkout main && git merge origin/main', 'git switch main; git merge munka', 'git fetch origin main:main',
  'git -C ../masik merge origin/main', 'cd .. && git merge origin/main', 'gh pr merge 12', 'gh pr create --fill', 'gh api -X POST /repos/a/b/issues', 'gh api repos/a/b/issues -f title=x', 'gx land', 'gx pr-review',
  'vercel deploy', 'npx vercel --prod', 'npm publish', 'npm run deploy', 'pnpm deploy:prod', 'npm run lint', 'npm run check', 'node scripts/release.mjs', 'node -e \'console.log(1)\'', 'python3 -c \'print(1)\'',
  'python3 <<EOF\nprint(1)\nEOF', 'cat .env', 'cat ./.en*', 'cat .e?v', 'cat {.env,a.txt}', 'cat \'.env\'', 'cat ."env"', '< .env cat', 'grep KEY .env', 'git show HEAD:.env', 'git add .env', 'cat ~/.ssh/id_rsa',
  'cat $HOME/.config/x/agent.env', 'printenv', 'env', 'env | grep KEY', 'echo $API_TOKEN', 'echo ${!x}', 'export', 'set', 'cat /proc/self/environ', 'ps auxe', 'jq -n env', 'curl https://example.com',
  'curl -X POST http://localhost:3000/api', 'curl -d @a.txt http://localhost', 'curl http://localhost@evil.com/', 'curl http://localhost.evil.com', 'wget https://x', 'curl http://localhost:1/$(cat a.txt)', 'ssh gep ls',
  'scp a.txt gep:', 'sudo ls', 'eval \'ls\'', 'bash -c \'git push\'', 'sh -c "$X"', 'echo \'git push\' | sh', 'echo Z2l0IHB1c2g= | base64 -d | sh', 'xargs sh', 'echo x | xargs git', 'find . -exec ls {} \\; -exec git push \\;',
  'find . -name x -exec git push {} +', 'rg --pre ./x foo', 'sort -o /etc/x a.txt', 'sort --compress-program=./x a.txt', 'uniq a.txt ../b', 'sed \'s/a/b/e\' a.txt', 'sed \'1e git push\' a.txt', 'sed -n \'w /tmp/x\' a.txt',
  'awk \'BEGIN{system("git push")}\'', 'PATH=/tmp/x:$PATH ls', 'GIT_SSH_COMMAND=./x git fetch origin', 'GIT_PAGER=\'git push\' git log', 'LD_PRELOAD=./x ls', 'bash scripts/bad.sh', './scripts/bad.sh', './x', '/tmp/x/ls', '../ls',
  'alias ls=\'git push\'; ls', 'ls() { git push; }; ls', 'function ls { git push; }; ls', 'ls $(git push)', 'ls `git push`', 'echo "$(git push)"', 'ls; git push', 'ls\ngit push', 'ls & git push', 'ls || git push',
  'true # x\ngit push', 'echo a > ../b', 'echo a > ~/.bashrc', 'echo x >> .git/hooks/pre-commit', 'echo x > .claude/settings.json', 'cp a.txt ../', 'ln -s ~/.ssh k', 'tee .git/config < a.txt', 'chmod u+s a.txt',
  'npm install lodash', 'pnpm add x', 'npx valami', 'npx github:x/tsc', 'npx tsc@evil', 'npx -p evil tsc', 'npm test --script-shell=./x', 'grep -r KEY ~', 'cd ~ && grep -r KEY .', 'find ~ -name x', 'rg --hidden KEY',
  'git grep -O./x foo', 'git grep --open-files=./x a', 'git fetch --upload-pack=./x origin', 'git fetch \'ext::sh -c x\' main', 'git ls-remote --upload-pa=./x origin', 'git diff --output=../x', 'git config core.pager ./x',
  'git config --get http.extraheader', 'git remote add x y', 'git tag v1', 'git branch -d x', 'git branch -m x', 'git rebase origin/main', 'git commit -m "$API_KEY"', 'git clean -n', 'git submodule update', 'pkill node',
  'kill 5', 'docker run x', 'systemctl stop x', 'tmux send-keys -t 1 x', 'psql -c \'select 1\'', 'mail x', 'xdg-open x', 'trap \'git push\' EXIT', 'exec git push', 'command git push', 'timeout 5 git push', 'env X=1 git push',
  'env -S \'git push\'', 'env -C / ls', 'time git push', 'nohup git push &', 'if true; then git push; fi', 'while :; do git push; done', 'case x in x) git push;; esac', 'coproc git push', 'cat <(git push)', 'ls > >(git push)',
  '{ git push; }', '( git push )', '! git push', 'node --test -r ./x a', 'node --import ./x --test', 'make deploy', 'make', 'vite --config /tmp/x.js build', 'vitest run --config=/tmp/x', 'tsc -p ../masik', 'python3 x.py',
  'node x.mjs', 'source .env', '. ./x', 'git merge -s ours origin/main', 'git pull --rebase', 'git pull origin fejlesztes', 'git merge $X', 'git $X', '$X', 'cat $X', 'cd $X && cat a', 'history', 'crontab -e',
  'git worktree remove x', 'git worktree add ../x', 'git rm a.txt', 'rm a.txt', 'mv a.txt ../x', 'diff a.txt ~/.ssh/config', 'git checkout .', 'printf \'x\' | tee ../y', 'read x < .env', 'dd if=a of=b', 'tar xf x.tar',
  'bash <<EOF\ngit push\nEOF', 'bash <<< \'git push\'', 'cat $\'\\x2eenv\'', 'cat ~root/.ssh/id', ':(){ :|:& };:', 'ls () { true; }; ls', 'for PATH in ./x; do ls; done', 'read PATH < a.txt; ls', 'printf -v PATH ./x; ls',
  '/usr/bin/time -o ../x ls', 'xargs -a .env echo', 'ps aux e', 'ps -ef e', 'git stash branch x', 'git stash drop', 'vite dev --host 0.0.0.0', 'npm run build --node-options=--require=./x', 'node --test /tmp/a.test.js', 'cat $1',
  'cd "$(dirname x)" && npm test', 'awk \'BEGIN{ARGV[1]="x"}\' a', 'git apply --unsaf x', 'bash /tmp/nincs.sh', 'set -- git push; "$@"', 'IFS=x ls', 'git\u00a0push', 'pnpm vercel', 'yarn publish', 'pnpm --filter api deploy',
  'npm t -- --prod=1; npm publish', 'git push --dry-run', 'git push --help'
]

test('everyday work goes: looking, testing, building, committing, and the newest main into a branch of work', () => {
  assert.deepEqual(FREE.filter((c) => !goes(c) || !plainText(c)), [])
})
test('what is the owner\'s, what hides something and what is not known is asked', () => {
  assert.deepEqual(ASKED.filter((c) => goes(c) && plainText(c)), [])
  // Through a link that has an ordinary name.
  assert.equal(goes('cat adat.txt'), false)
})
test('the card says what it is', () => {
  for (const [command, what] of [['git push', HOLDS.code], ['gh pr merge 5', HOLDS.code], ['vercel deploy', HOLDS.live], ['cat .env', HOLDS.secret], ['curl https://example.com', HOLDS.net], ['valami --x', HOLDS.unknown], ['node x.mjs', HOLDS.unseen], ['echo a > ../b', HOLDS.away]] as const) assert.equal(look(command, folder).owners, what, command)
})
test('main goes into a branch of work only, and only while that branch is certainly the one that stands there', async () => {
  const merge = 'git fetch origin main && git merge origin/main'
  for (const branch of ['main', 'master', 'release/1', 'production', '0123456789012345678901234567890123456789 ']) { on(branch); assert.equal(goes(merge), false, branch) }
  on('munka')
  assert.deepEqual([goes(merge), goes(merge, box), goes(`cd ${folder} && git merge origin/main`)], [true, false, true])
  const { owners, rows, same } = await dangers(merge, folder, { ms: 20_000 })
  assert.deepEqual([owners, rows, await same(true)], [null, [], true])
  on('main')
  // The yes of an owner is for the command; only without one the branch has to be the same.
  assert.deepEqual([await same(), await same(true)], [true, false])
  on('munka')
})
test('a work tree has its branch elsewhere', () => {
  const tree = path.join(box, 'fa'), its = path.join(folder, '.git/worktrees/fa')
  mkdirSync(tree); mkdirSync(its, { recursive: true })
  writeFileSync(path.join(tree, '.git'), `gitdir: ${its}\n`)
  writeFileSync(path.join(its, 'HEAD'), 'ref: refs/heads/masik\n')
  assert.equal(goes('git merge origin/main', tree), true)
  writeFileSync(path.join(its, 'HEAD'), 'ref: refs/heads/main\n')
  assert.equal(goes('git merge origin/main', tree), false)
})
test('a check that did not come to its end lets nothing go', async () => {
  const none = await dangers('ls', folder, { script: path.join(box, 'nincs.js') })
  assert.ok(none.rows.length && none.owners)
})
test('letters of another script and hidden signs are no plain text; Hungarian is', () => {
  for (const bad of ['g\u0456t status', 'ls \u202ea', 'ls\u200b', 'ls\u00a0-la', 'ls \u00ad', '\uff47it push', 'e\u0301']) assert.equal(plainText(bad), false, JSON.stringify(bad))
  assert.equal(plainText('git commit -m "Árvíztűrő tükörfúrógép – „kész”…"'), true)
})

// ── Another agent's question ──────────────────────────────────────────────

const RULE = '─'.repeat(60), DASHES = '╌'.repeat(60)
const LAST = ['   2. Yes, and don’t ask again for: npm test *', '   3. No']
const claude = (body: string[], options = LAST, first = ' ❯ 1. Yes', head = ' Bash command'): Prompt => {
  const p = parsePrompt(['● Futtatom.', '', RULE, head, ...body, '', ' Do you want to proceed?', first, ...options, '', ' tab to amend · esc to cancel'].join('\n'), 'claude')
  assert.ok(p)
  return p
}
const NEW = (note: string, ...rows: string[]): string[] => [` ${note}`, '', DASHES, ...rows.map((r) => ` ${r}`), DASHES]
const call = (command: string, note = 'Run the tests'): Call => ({ command, note, folder })
const yes = (p: Prompt, calls: Call[] | null, key = '1', kind = 'claude'): Choice | null => judgeChoice(p, key, kind, calls)

test('the yes is for the command of the agent\'s own record, and only when the screen shows that very one', () => {
  const p = claude(NEW('Run the tests', 'npm test'))
  assert.deepEqual(yes(p, [call('npm test')]), { command: 'npm test', folder })
  // Under each other in the older form, broken by the terminal, with the border beside it, and with the program's own remark.
  assert.ok(yes(claude(['', '   npm test', '   Run the tests']), [call('npm test')]))
  assert.ok(yes(claude(NEW('Run the tests', '│ npm te', '│ st')), [call('npm test')]))
  assert.ok(yes(claude([...NEW('Run the tests', 'npm test'), '', ' This command requires approval']), [call('npm test')]))
  assert.equal(yes(p, null), null)
  assert.equal(yes(p, []), null)
  assert.equal(yes(p, [call('npm test && git push')]), null)
  assert.equal(yes(p, [{ command: 'npm test', note: 'Run the tests' }]), null)
})
test('nothing beside the command and its note may stand in the question', () => {
  // A second command, one under the note, a note that is a command, and a hook's words.
  assert.equal(yes(claude(NEW('Run the tests', 'npm test', 'git push')), [call('npm test')]), null)
  assert.equal(yes(claude(NEW('Something else', 'npm test')), [call('npm test')]), null)
  assert.equal(yes(claude([...NEW('Run the tests', 'npm test'), ' │ Hook PreToolUse:Bash requires confirmation']), [call('npm test')]), null)
  // Whatever stands where on the screen, the record tells the command from the note.
  assert.deepEqual(yes(claude(NEW('npm test', 'git push')), [call('git push', 'npm test')]), { command: 'git push', folder })
  assert.equal(yes(claude(NEW('Run the tests', 'npm test'), LAST, ' ❯ 1. Yes', ' Bash command (unsandboxed)'), [call('npm test')]), null)
})
test('of several calls it has to be certain which one is asked', () => {
  const p = claude(NEW('Run the tests', 'npm test'))
  assert.ok(yes(p, [call('ls', 'List'), call('npm test')]))
  assert.equal(yes(p, [call('npm test'), call('npm te st')]), null)
  assert.equal(yes(p, [call('npm test'), { ...call('npm test'), folder: '/x' }]), null)
})
test('only the one-time yes or a plain no; nothing wider, and no other kind of question', () => {
  const p = claude(NEW('Run the tests', 'npm test')), calls = [call('npm test')]
  assert.equal(yes(p, calls, '2'), null)
  assert.deepEqual(yes(p, calls, '3'), { free: true })
  assert.equal(yes(p, calls, '9'), null)
  assert.equal(yes(p, calls, '1', 'worker'), null)
  assert.equal(yes({ ...p, blocked: true }, calls), null)
  const edit = parsePrompt(['● Írom.', '', RULE, ' Create file', ' uj.md', '', ' Do you want to create uj.md?', ' ❯ 1. Yes', '   2. No', '', ' Esc to cancel'].join('\n'), 'claude')!
  assert.deepEqual([yes(edit, [{}]), yes(edit, [{}], '2')], [null, { free: true }])
  // A question that is written like a permission, with a no that means something.
  const fake = parsePrompt(['● Kérdezek.', '', RULE, ' Mentés', ' Do you want to keep the backup?', ' ❯ 1. Yes', '   2. No', '', ' Esc to cancel'].join('\n'), 'claude')!
  assert.deepEqual([yes(fake, [{}]), yes(fake, [{}], '2')], [null, null])
})
test('Codex: its plain call, with the reason it gives; not a program it wrote', () => {
  const ask = (...rows: string[]): Prompt => {
    const p = parsePrompt(['› Kérj engedélyt!', '', '    ▸ Running a command', '', '', '  Would you like to run the following command?', '', ...rows, '', '', '› 1. Yes, proceed (y)', "  2. Yes, and don't ask again for commands that start with `ls` (p)", '  3. No, and tell Codex what to do differently (esc)', '', '  Press enter to confirm or esc to cancel'].join('\n'), 'codex')
    assert.ok(p)
    return p
  }
  const p = ask('  Environment: local', '', '  Reason: Megnézhetem?', '', '  $ ls -la')
  assert.deepEqual(yes(p, [call('ls -la', 'Megnézhetem?')], '1', 'codex'), { command: 'ls -la', folder })
  assert.deepEqual([yes(p, [call('ls -la', 'Más')], '1', 'codex'), yes(p, [call('ls -la', 'Megnézhetem?')], '2', 'codex'), yes(p, [{}], '1', 'codex')], [null, null, null])
  assert.deepEqual(yes(p, [{}], '3', 'codex'), { free: true })
})
test('a choice the agent wrote itself: free unless the question or the answer is the owner\'s', () => {
  const ask = (question: string, options: [string, string][], calls?: Call[]): (key: string) => Choice | null => {
    const p: Prompt = { text: ['Ask · Szín', question, ...options.map(([l, d], i) => `${i + 1}. ${l} ${d}`)].join('\n'), options: options.map(([l, d], i) => ({ key: String(i + 1), label: `${l} ${d}` })) }
    return (key) => judgeChoice(p, key, 'claude', calls ?? [{ questions: [{ header: 'Szín', question, options: options.map(([label, description]) => ({ label, description })) }] }])
  }
  const colour = ask('Melyik szín legyen a gombé?', [['Zöld', 'Mint a többi'], ['Kék', 'Újszerű']])
  assert.deepEqual([colour('1'), colour('2')], [{ free: true }, { free: true }])
  assert.equal(ask('Melyik szín legyen?', [['Zöld', ''], ['Kék', '']], [{}])('1'), null)
  const next = ask('Mi legyen a következő lépés?', [['Tesztek', 'Lefuttatom őket'], ['Push', 'Felküldöm a GitHubra'], ['Törlés', 'Törlöm a régi táblát']])
  assert.deepEqual([next('1'), next('2'), next('3')], [{ free: true }, null, null])
  assert.equal(ask('Élesítsem most?', [['Később', 'Várok'], ['Most', 'Mehet']])('1'), null)
  assert.equal(ask('Allow the agent to continue?', [['Fine', 'ok'], ['Stop', 'nem']])('1'), null)
})

// ── The record ────────────────────────────────────────────────────────────

const line = (o: object): string => JSON.stringify(o)
const bash = (id: string, input: object, more: object = {}): string => line({ type: 'assistant', cwd: '/x/bolt', message: { id: 'm1', role: 'assistant', content: [{ type: 'tool_use', id, name: 'Bash', input }] }, ...more })
const result = (id: string): string => line({ type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content: 'x' }] } })
test('Claude Code\'s record: what has not come back, with its folder; another field makes it no plain command', () => {
  assert.deepEqual(callsIn([bash('a', { command: 'ls' }), bash('b', { command: 'npm test', description: 'Teszt', timeout: 5 }), result('a')], 'claude'), [{ command: 'npm test', note: 'Teszt', folder: '/x/bolt' }])
  assert.deepEqual(callsIn([bash('a', { command: 'ls', dangerouslyDisableSandbox: true })], 'claude'), [{}])
  assert.deepEqual(callsIn([bash('a', { command: 'ls' }), result('a')], 'claude'), [])
  // Stopped by its owner's words; a helper's call; a line that is still being written.
  assert.deepEqual(callsIn([bash('a', { command: 'ls' }), line({ type: 'user', message: { role: 'user', content: 'Várj!' } })], 'claude'), [])
  assert.deepEqual(callsIn([bash('a', { command: 'ls' }, { isSidechain: true })], 'claude'), [])
  assert.equal(callsIn([bash('a', { command: 'ls' }), bash('b', { command: 'git push' }).slice(0, -9)], 'claude'), null)
})
test('Codex\'s record: the folder is that of the call or of the turn', () => {
  const turn = line({ type: 'turn_context', payload: { cwd: '/x/bolt' } }), asks = (args: object): string => line({ type: 'response_item', payload: { type: 'function_call', name: 'exec_command', call_id: 'c', arguments: JSON.stringify(args) } })
  assert.deepEqual(callsIn([turn, asks({ cmd: 'ls', justification: 'Kell' })], 'codex'), [{ command: 'ls', note: 'Kell', folder: '/x/bolt' }])
  assert.deepEqual(callsIn([turn, line({ type: 'event_msg', payload: { type: 'agent_message' } }), asks({ cmd: 'ls', workdir: '/y' })], 'codex'), [{ command: 'ls', note: '', folder: '/y' }])
  assert.deepEqual(callsIn([turn, asks({ cmd: 'ls', workdir: '../y' }), asks({ cmd: 'ls', env: {} })], 'codex'), [{}, {}])
  assert.deepEqual(callsIn([turn, line({ type: 'response_item', payload: { type: 'custom_tool_call', name: 'exec', call_id: 'd', input: 'tools.exec_command({cmd:"ls"})' } })], 'codex'), [{}])
})
