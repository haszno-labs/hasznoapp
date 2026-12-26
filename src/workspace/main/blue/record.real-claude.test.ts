// What a real Claude Code (2.1.358, in tmux 3.4) wrote into its record and onto its screen, with made-up words: it was run
// in a closed room against a stand-in for the API. Left out of the lines are only fields nobody reads here (session, folder,
// version, usage).
import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { ChatItem, ChatTool } from './chat'
import { MESSAGE } from './far'
import { inputText, parseBlocked, parsePrompt } from './machine'
import { claudeItems } from './record-parse'
import { mainPart, wants } from './waiting'

let n = 0
const next = (): string => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`
/** Every line has a uuid and names the one before it, as in the real file. */
let last: string | null = null
const chained = (v: object): string => { const parentUuid = last; last = next(); return JSON.stringify({ parentUuid, isSidechain: false, ...v, uuid: last, timestamp: '2026-12-25T19:38:21.000Z' }) }
const human = (content: string, more: object = {}): string => chained({ type: 'user', message: { role: 'user', content }, origin: { kind: 'human' }, promptSource: 'typed', ...more })
const local = (content: string): string => chained({ type: 'user', message: { role: 'user', content }, rowSource: 'local' })
const says = (text: string, more: object = {}): string => chained({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text }] }, ...more })
const uses = (id: string, name: string, input: object): string => chained({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'tool_use', id, name, input }] } })
const result = (id: string, content: unknown, toolUseResult: unknown, more: object = {}, block: object = {}): string => chained({ type: 'user', message: { role: 'user', content: [{ tool_use_id: id, type: 'tool_result', content, ...block }] }, toolUseResult, ...more })
const interrupted = (what = ' for tool use'): string => chained({ type: 'user', message: { role: 'user', content: [{ type: 'text', text: `[Request interrupted by user${what}]` }] }, rowSource: 'harness' })
const turnEnd = (): string => chained({ type: 'system', subtype: 'turn_duration', durationMs: 812, messageCount: 4, isMeta: false })
const queue = (operation: string, more: object = {}): string => JSON.stringify({ type: 'queue-operation', operation, timestamp: '2026-12-25T19:41:11.356Z', ...more })
const notification = (task: string, tool: string, summary: string, answer = ''): string => `<task-notification>\n<task-id>${task}</task-id>\n<tool-use-id>${tool}</tool-use-id>\n<output-file>/tmp/x/tasks/${task}.output</output-file>\n<status>completed</status>\n<summary>${summary}</summary>${answer}\n</task-notification>`
const notified = (content: string): string => chained({ type: 'user', message: { role: 'user', content }, origin: { kind: 'task-notification', producer: 'session-task', runId: '0my3edjwi-4910dbfb' }, promptSource: 'system' })

const said = (items: readonly ChatItem[]): string[] => items.map((i) => `${i.kind}: ${i.kind === 'tool' ? `${i.tool} ${i.title} ${i.state}` : i.text}`)
const tool = (lines: readonly string[], name: string): ChatTool => { const t = claudeItems(lines).find((i) => i.kind === 'tool' && i.tool === name); assert.ok(t?.kind === 'tool'); return t }

const LIST = '/home/x/bolt/lista.txt'
const NO = 'The user doesn\'t want to proceed with this tool use. The tool use was rejected (eg. if it was a file edit, the new_string was NOT written to the file).'
const STOP = `${NO} STOP what you are doing and wait for the user to tell you how to proceed.`
const FOR_THE_MODEL = /doesn't want to proceed|The tool use was rejected|internal metadata|agentId|running in background with ID|completed with no output|questions have been answered/

// ── The record ──────────────────────────────────────────────────────────────

test('a message from the phone, what was read and an edit with its changed lines', () => {
  const items = claudeItems([
    human(`${MESSAGE}Írd át a másodikat`),
    says('Átírom.'),
    uses('toolu_01Fake000009000000000118', 'Read', { file_path: LIST }),
    result('toolu_01Fake000009000000000118', '1\tegy\n2\tkettő\n3\thárom\n', { type: 'text', file: { filePath: LIST, content: 'egy\nkettő\nhárom\n', numLines: 4, startLine: 1, totalLines: 4 } }),
    uses('toolu_01Fake000009000000000120', 'Edit', { replace_all: false, file_path: LIST, old_string: 'egy\nkettő\nhárom', new_string: 'egy\nKETTŐ\nkettő és fél\nhárom' }),
    result('toolu_01Fake000009000000000120', `The file ${LIST} has been updated successfully. (file state is current in your context — no need to Read it back)`, { filePath: LIST, oldString: 'egy\nkettő\nhárom', newString: 'egy\nKETTŐ\nkettő és fél\nhárom', originalFile: 'egy\nkettő\nhárom\n', structuredPatch: [{ oldStart: 1, oldLines: 3, newStart: 1, newLines: 4, lines: [' egy', '-kettő', '+KETTŐ', '+kettő és fél', ' három'] }], userModified: false, replaceAll: false }),
    says('Átírtam.'), turnEnd()
  ])
  assert.deepEqual(said(items), ['owner: Írd át a másodikat', 'agent: Átírom.', 'tool: Read lista.txt done', 'tool: Edit lista.txt done', 'agent: Átírtam.'])
  const edit = items[3]!
  assert.ok(edit.kind === 'tool')
  assert.deepEqual([edit.added, edit.removed, edit.input, edit.output], [2, 1, '-kettő\n+KETTŐ\n+kettő és fél', undefined])
})

test('a long text comes as pasted; an answer that was stopped stays as far as it got; words beside a yes are the owner\'s', () => {
  assert.deepEqual(said(claudeItems([human(`\n\n<pasted_content id="4a81">\n${MESSAGE}Hosszú szöveg eleje. 1. sor: kék gomb\n</pasted_content id="4a81">`)])), ['owner: Hosszú szöveg eleje. 1. sor: kék gomb'])
  assert.deepEqual(said(claudeItems([human('Mesélj hosszan'), says('Egyszer volt, hol nem', { isAbortedMidStream: true }), interrupted('')])), ['owner: Mesélj hosszan', 'agent: Egyszer volt, hol nem', 'owner: [Request interrupted by user]'])
  const yes = chained({ type: 'user', message: { role: 'user', content: [{ tool_use_id: 'toolu_01Fake000009000000000132', type: 'tool_result', content: 'kesz', is_error: false }, { type: 'text', text: 'de csak ezt' }] }, toolUseResult: { stdout: 'kesz', stderr: '', interrupted: false, isImage: false, noOutputExpected: false } })
  assert.deepEqual(said(claudeItems([uses('toolu_01Fake000009000000000132', 'Bash', { command: 'rm -f szemet.txt && echo kesz', description: 'Remove the leftover file' }), yes])), ['tool: Bash Remove the leftover file done', 'owner: de csak ezt'])
})

test('/clear begins a record of its own; /compact leaves what was said, without the summary it wrote for itself', () => {
  assert.deepEqual(said(claudeItems([
    chained({ type: 'user', message: { role: 'user', content: '<local-command-caveat>The command below was run directly in Claude Code, not sent to you as a request, and its output goes straight to the user. It\'s recorded here as context for later messages.</local-command-caveat>' }, isMeta: true, rowSource: 'harness' }),
    local('<command-name>/clear</command-name>\n            <command-message>clear</command-message>\n            <command-args></command-args>'),
    chained({ type: 'system', subtype: 'local_command', content: '<local-command-stdout></local-command-stdout>', level: 'info', isMeta: false, commandRun: { command: 'clear', args: '' } }),
    human('Van kérdésed')
  ])), ['owner: /clear', 'owner: Van kérdésed'])
  assert.deepEqual(said(claudeItems([
    human('Mennyi kettő meg kettő'), says('Négy.'),
    chained({ type: 'system', subtype: 'compact_boundary', content: 'Conversation compacted', level: 'info', compactMetadata: { trigger: 'manual', preTokens: 1250 } }),
    chained({ type: 'user', message: { role: 'user', content: 'This session is being continued from a previous conversation that ran out of context. The summary below covers the earlier portion of the conversation.\n\nSummary:\n1. A tulajdonos a listát kérte.' }, isVisibleInTranscriptOnly: true, isCompactSummary: true }),
    local('<command-name>/compact</command-name>\n            <command-message>compact</command-message>\n            <command-args></command-args>'),
    local('<local-command-stdout>\u001b[2mCompacted (ctrl+o to see full summary)\u001b[22m</local-command-stdout>'),
    chained({ type: 'system', subtype: 'local_command', content: '<command-name>/model</command-name>\n            <command-message>model</command-message>\n            <command-args></command-args>', level: 'info', isMeta: false })
  ])), ['owner: Mennyi kettő meg kettő', 'agent: Négy.', 'owner: /compact', 'owner: /model'])
})

const STEP = 'toolu_01Fake000009000000000035'
const waitingInQueue = (): string[] => [human(`${MESSAGE}Várj és válaszolj`), says('Most dolgozom rajta.'), uses(STEP, 'Bash', { command: 'sleep 4; echo egy', description: 'First step' }), queue('enqueue', { content: `${MESSAGE}Közben ezt is nézd meg` })]
test('typed while it worked: taken in between two steps, it stands there once', () => {
  assert.deepEqual(said(claudeItems([
    ...waitingInQueue(),
    queue('remove', { content: `${MESSAGE}Közben ezt is nézd meg`, reason: 'absorbed_mid_turn', commandUuid: 'b82c7093-2e51-4414-b5ce-84c91844a5c6', deliveryId: '0a4a2d11-6a5f-4c28-aca6-0607f0d8687d' }),
    result(STEP, 'egy', { stdout: 'egy', stderr: '', interrupted: false, isImage: false, noOutputExpected: false }, {}, { is_error: false }),
    chained({ type: 'attachment', attachment: { type: 'queued_command', prompt: `${MESSAGE}Közben ezt is nézd meg`, source_uuid: 'b82c7093-2e51-4414-b5ce-84c91844a5c6', delivery_id: '0a4a2d11-6a5f-4c28-aca6-0607f0d8687d', commandMode: 'prompt', origin: { kind: 'human' }, humanTurn: true } }),
    says('Mindkettőt láttam.')
  ])), ['owner: Várj és válaszolj', 'agent: Most dolgozom rajta.', 'tool: Bash First step done', 'owner: Közben ezt is nézd meg', 'agent: Mindkettőt láttam.'])
  // Taken at the end of the turn: it leaves the queue without its words, and comes as a message of its own.
  assert.deepEqual(said(claudeItems([queue('enqueue', { content: 'Harmadik szó' }), queue('dequeue'), human('Harmadik szó', { promptSource: 'queued' }), says('Kész vagyok.')])), ['owner: Harmadik szó', 'agent: Kész vagyok.'])
})
test('what waited when the owner stopped it is taken up at once: each stands there once, in order', () => {
  const two = [...waitingInQueue(), queue('enqueue', { content: `${MESSAGE}Meg ezt` })], turn = ['owner: Várj és válaszolj', 'agent: Most dolgozom rajta.']
  assert.deepEqual(said(claudeItems([
    ...two, result(STEP, STOP, 'User rejected tool use', { toolDenialKind: 'user-rejected', toolCallEnded: 'stopped_during_run' }, { is_error: true }), interrupted(), queue('dequeue'), queue('dequeue'),
    human(`${MESSAGE}Közben ezt is nézd meg`, { promptSource: 'queued' }), human(`${MESSAGE}Meg ezt`, { promptSource: 'queued' }), says('Mindkettőt láttam.')
  ])), [...turn, 'tool: Bash First step failed', 'owner: [Request interrupted by user for tool use]', 'owner: Közben ezt is nézd meg', 'owner: Meg ezt', 'agent: Mindkettőt láttam.'])
  // Taken back into the input line, or lost with a program that was closed: a new message shows that nothing waits any more.
  for (const gone of [queue('popAll', { content: 'x' }), human('Más')]) assert.doesNotMatch(said(claudeItems([...two, gone])).join('\n'), /Közben|Meg ezt/)
})
test('typed while it worked: it stands in the chat also while it waits', () => {
  assert.deepEqual(said(claudeItems(waitingInQueue())), ['owner: Várj és válaszolj', 'agent: Most dolgozom rajta.', 'tool: Bash First step working', 'owner: Közben ezt is nézd meg'])
})

test('a tool the owner refused or stopped says nothing of what the program tells the model', () => {
  const refused = tool([uses('toolu_01Fake000009000000000012', 'Write', { file_path: '/home/x/bolt/uj.md', content: '# Új\n\negy\nkettő\n' }), result('toolu_01Fake000009000000000012', STOP, 'User rejected tool use', { toolDenialKind: 'user-rejected', toolDenialBeforeRun: true, toolDenialByPerson: true }, { is_error: true }), interrupted()], 'Write')
  assert.equal(refused.state, 'failed')
  assert.doesNotMatch(refused.output ?? '', FOR_THE_MODEL)
  const stopped = tool([uses('toolu_01Fake000009000000000016', 'Bash', { command: 'sleep 20', description: 'Wait a while' }), result('toolu_01Fake000009000000000016', `${STOP} Correction to the text above: this call was stopped while running, not refused before it ran. It may have run in part or in full, and its changes may have been written.`, 'User rejected tool use', { toolDenialKind: 'user-rejected', toolCallEnded: 'stopped_during_run' }, { is_error: true }), interrupted()], 'Bash')
  assert.equal(stopped.state, 'failed')
  assert.doesNotMatch(stopped.output ?? '', FOR_THE_MODEL)
})
test('what the owner wrote beside a no is the owner\'s message', () => {
  const text = `${NO} To tell you how to proceed, the user said:\nInkább nevezd át`
  const items = claudeItems([uses('toolu_01Fake000009000000000129', 'Bash', { command: 'rm -f szemet.txt', description: 'Remove the leftover file' }), result('toolu_01Fake000009000000000129', text, `Error: ${text}`, { toolDenialKind: 'user-rejected', userFeedback: 'Inkább nevezd át', feedbackTyped: true, holdsPersonsWords: true }, { is_error: true }), says('Rendben.')])
  assert.deepEqual(said(items), ['tool: Bash Remove the leftover file failed', 'owner: Inkább nevezd át', 'agent: Rendben.'])
})

test('a question of the agent: what it asks and what was answered can be read', () => {
  const questions = [{ question: 'Milyen színű legyen a gomb?', header: 'Szín', multiSelect: false, options: [{ label: 'Kék', description: 'Mint a többi' }, { label: 'Zöld', description: 'Jobban látszik' }] }]
  const ask = tool([uses('toolu_01Fake000009000000000052', 'AskUserQuestion', { questions }), result('toolu_01Fake000009000000000052', 'Your questions have been answered: "Milyen színű legyen a gomb?"="Zöld". You can now continue with these answers in mind.', { questions, answers: { 'Milyen színű legyen a gomb?': 'Zöld' }, annotations: {} })], 'AskUserQuestion')
  assert.equal(ask.title, 'Milyen színű legyen a gomb?')
  assert.doesNotMatch(ask.input ?? '', /[{}]|multiSelect/)
  assert.match(ask.output ?? '', /Zöld/)
  assert.doesNotMatch(ask.output ?? '', FOR_THE_MODEL)
})

test('a helper in the background is at work until the program tells that it is done; then its answer stands there', () => {
  const id = 'toolu_01Fake000009000000000055', task = 'a5499c2ae98f01dc5', done = notification(task, id, 'Agent "Sorok átnézése" finished', '\n<result>Öt sor.</result>\n<usage><subagent_tokens>1250</subagent_tokens><tool_uses>1</tool_uses><duration_ms>3633</duration_ms></usage>')
  const begun = [
    human('Küldj ki egy segédet'), uses(id, 'Agent', { description: 'Sorok átnézése', prompt: 'SEGÉD: számold meg a sorokat', subagent_type: 'general-purpose' }),
    result(id, [{ type: 'text', text: `Async agent launched successfully. (This tool result is internal metadata — never quote or paste any part of it, including the agentId below, into a user-facing reply.)\nagentId: ${task} (internal ID - do not mention to user.)\noutput_file: /tmp/x/tasks/${task}.output` }], { isAsync: true, status: 'async_launched', agentId: task, description: 'Sorok átnézése', prompt: 'SEGÉD: számold meg a sorokat', outputFile: `/tmp/x/tasks/${task}.output`, canReadOutputFile: true, canContinueAgent: true }),
    says('Kiküldtem.'), turnEnd()
  ]
  const now = tool(begun, 'Agent'), then = tool([...begun, queue('enqueue', { content: done }), queue('dequeue'), notified(done), says('Öt sor van.')], 'Agent')
  assert.deepEqual([now.state, now.output ?? ''], ['working', ''])
  assert.deepEqual([then.state, then.output], ['done', 'Öt sor.'])
})
test('a command in the background likewise', () => {
  const id = 'toolu_01Fake000009000000000062', done = notification('beceygo39', id, 'Background command "Long build" completed (exit code 0)')
  const begun = [human('Indíts háttérmunkát'), uses(id, 'Bash', { command: 'pnpm build', description: 'Long build', run_in_background: true }), result(id, 'Command running in background with ID: beceygo39. Output is being written to: /tmp/x/tasks/beceygo39.output. You will be notified when it completes — do not poll that file or sleep while waiting.', { stdout: '', stderr: '', interrupted: false, isImage: false, noOutputExpected: false, backgroundTaskId: 'beceygo39', backgroundOutputPath: '/tmp/x/tasks/beceygo39.output' }, {}, { is_error: false }), says('Fut a háttérben.'), turnEnd()]
  const now = tool(begun, 'Bash'), then = tool([...begun, queue('enqueue', { content: done }), queue('dequeue'), notified(done)], 'Bash')
  assert.equal(now.state, 'working')
  assert.equal(then.state, 'done')
  for (const t of [now, then]) assert.doesNotMatch(t.output ?? '', FOR_THE_MODEL)
})

test('something in the background that failed or was killed has failed; what did not live through the program\'s end is only over', () => {
  const id = 'toolu_01Fake000009000000000042', begun = [human('Hibás háttér'), uses(id, 'Bash', { command: 'sleep 3000', description: 'Dev server', run_in_background: true }), result(id, 'Command running in background with ID: bj1xo6kz1.', { stdout: '', stderr: '', backgroundTaskId: 'bj1xo6kz1' }), says('Fut.'), turnEnd()]
  // 'stopped' it writes at the next start, of what the earlier process has left behind.
  for (const [status, state] of [['failed', 'failed'], ['killed', 'failed'], ['stopped', 'done']]) assert.equal(tool([...begun, notified(notification('bj1xo6kz1', id, 'x').replace(/<status>\w+</, `<status>${status}<`))], 'Bash').state, state, status)
  // Ended by the agent itself, the program tells nothing more of it.
  assert.equal(tool([...begun, uses('stop', 'TaskStop', { task_id: 'bj1xo6kz1' }), result('stop', '{"message":"Successfully stopped task: bj1xo6kz1 (sleep 3000)"}', { message: 'Successfully stopped task: bj1xo6kz1 (sleep 3000)', task_id: 'bj1xo6kz1', task_type: 'local_bash', command: 'sleep 3000' })], 'Bash').state, 'done')
  // A note about something else changes nothing.
  assert.equal(tool([...begun, notified(notification('b', 'toolu_other', 'x'))], 'Bash').state, 'working')
})

test('a command that printed nothing has no output', () => {
  assert.equal(tool([uses('toolu_01Fake000009000000000024', 'Bash', { command: 'node --check kosar.js', description: 'Check the syntax' }), result('toolu_01Fake000009000000000024', '(Bash completed with no output)', { stdout: '', stderr: '', interrupted: false, isImage: false, noOutputExpected: false }, {}, { is_error: false })], 'Bash').output ?? '', '')
})

test('a plan can be read as it was written', () => {
  const plan = `# Terv\n\n1. Kék gomb\n2. Teszt\n${'Egy részlet a tervből.\n'.repeat(60)}`
  const items = claudeItems([uses('toolu_01Fake000009000000000087', 'ExitPlanMode', { plan, planFilePath: '/home/x/.claude/plans/zany-swinging-stardust.md' })])
  // A tool shows 600 characters; what the agent says shows 8000.
  assert.ok(items.some((i) => i.kind === 'agent' && i.text.startsWith('# Terv\n\n1. Kék gomb')))
  assert.ok(items.every((i) => i.kind !== 'tool' || !i.title.includes('Kék gomb')))
})

test('what the owner took back with /rewind is gone, as on the screen', () => {
  const at = (uuid: string, parentUuid: string | null, v: object): string => JSON.stringify({ parentUuid, isSidechain: false, ...v, uuid })
  const typed = (content: string): object => ({ type: 'user', message: { role: 'user', content }, origin: { kind: 'human' }, promptSource: 'typed' }), answer = (text: string): object => ({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text }] } }), end = { type: 'system', subtype: 'turn_duration', durationMs: 5 }
  assert.deepEqual(said(claudeItems([
    at('c61fc840', null, typed('Csak beszélj')), at('783ee932', 'c61fc840', answer('Lassan mondom el.')), at('dd54fddd', '783ee932', end),
    at('54330873', 'dd54fddd', typed('Harmadik szó')), at('f55f0cb0', '54330873', answer('Kész vagyok.')), at('580996bc', 'f55f0cb0', end),
    at('440f366c', 'dd54fddd', typed(`${MESSAGE}Mennyi kettő meg kettő`)), at('8374f2bd', '440f366c', answer('Négy.'))
  ])), ['owner: Csak beszélj', 'agent: Lassan mondom el.', 'owner: Mennyi kettő meg kettő', 'agent: Négy.'])
})

test('taken back up to the very first message: the next one is the owner\'s, also in a panel BLUE has opened', () => {
  const at = (uuid: string, parentUuid: string | null, content: string): string => JSON.stringify({ parentUuid, isSidechain: false, type: 'user', message: { role: 'user', content }, uuid, origin: { kind: 'human' }, promptSource: 'typed' })
  assert.deepEqual(said(claudeItems([at('0ab2f001', null, 'Van kérdésed'), at('0ab2f002', '0ab2f001', 'Mennyi?'), at('f1960001', null, 'Emojis válasz')], true)), ['owner: Emojis válasz'])
  // Read from the middle on: what a line goes on from may stand further up, and then nothing is known to be taken back.
  assert.deepEqual(said(claudeItems([at('0ab2f002', '0ab2f001', 'Mennyi?'), at('0ab2f003', '0ab2f000', 'És most?')])), ['owner: Mennyi?', 'owner: És most?'])
})

test('what a command of the owner printed can be read', () => {
  const items = claudeItems([local('<bash-input>ls</bash-input>'), local('<bash-stdout>kosar.js\nlista.txt</bash-stdout><bash-stderr></bash-stderr>')])
  assert.match(JSON.stringify(items), /kosar\.js/)
  const [, printed] = claudeItems([local('<bash-input>printf x</bash-input>'), local('<bash-stdout></bash-stdout><bash-stderr>a&lt;b&gt;&amp;amp; "c"\nbaj\n</bash-stderr>')])
  assert.deepEqual(printed?.kind === 'tool' && [printed.tool, printed.title, printed.output], ['Bash', 'printf x', 'a<b>&amp; "c"\nbaj\n'])
  assert.deepEqual(said(claudeItems([local('<bash-input>true</bash-input>'), local('<bash-stdout></bash-stdout><bash-stderr></bash-stderr>')])), ['owner: !true'])
})
test('an answer to a question about a password is hidden', () => {
  const ask = (question: string, answer: string): string => tool([uses('q1', 'AskUserQuestion', { questions: [{ question, options: [{ label: 'Kihagyom', description: 'Később' }] }] }), result('q1', 'x', { answers: { [question]: answer } })], 'AskUserQuestion').output ?? ''
  assert.equal(ask('Mi legyen a jelszó?', 'nyuszika12'), '[elrejtve]')
  // The word may stand anywhere in the question, in either language and with any ending.
  for (const question of ['Mi legyen az admin jelszava?', 'What password should I use for the DB?', 'Which passphrase protects the key?', 'Add meg a jelszót, amivel belépek:', 'Melyik tokent írjam a .env fájlba?', 'Kérem a GitHub TOKEN értékét!', 'What is the client secret of the app?', 'Which API key do I use here?', 'Mi az api-kulcsod a boltban?', 'Mi az API kulcs a teszthez?']) assert.equal(ask(question, 'nyuszika12'), '[elrejtve]', question)
  for (const question of ['Mi legyen a szín?', 'Hova tegyem a kulcsszavakat?', 'Which key opens the menu?']) assert.equal(ask(question, 'kék'), 'kék', question)
})

// ── The screen ──────────────────────────────────────────────────────────────

const RULE = '─'.repeat(100), DASHES = '╌'.repeat(100)
/** The last lines of a panel, with colours (capture-pane -e): the input box with its first letter under the cursor, the rest dim. */
const hinted = (line: string): string => [`\u001b[38;5;244m${RULE}`, line, `\u001b[38;5;244m${RULE}`, '\u001b[39m  \u001b[38;5;248m⏸ manual mode on · ? for shortcuts\u001b[39m'].join('\n')

test('what the program itself suggests in the input box is not the owner\'s text', () => {
  // A panel that was just opened, and after an answer.
  assert.equal(inputText('claude', hinted('\u001b[39m❯ \u001b[7mT\u001b[0;2mry "how does <filepath> work?"\u001b[0m')), '')
  assert.equal(inputText('claude', hinted('\u001b[39m❯ \u001b[7mf\u001b[0;2muttasd a teszteket\u001b[0m')), '')
  // While it works and a message waits: a colour stands between the cursor and the letter.
  assert.equal(inputText('claude', hinted('\u001b[38;5;248m❯ \u001b[7m\u001b[39mP\u001b[0;2mress up to edit queued messages\u001b[0m')), '')
})
test('an empty input box is empty', () => {
  for (const line of ['\u001b[39m❯ \u001b[7m \u001b[0m', '\u001b[38;5;248m❯ \u001b[7m\u001b[39m \u001b[0m']) assert.equal(inputText('claude', hinted(line)), '')
})

/** From 110 columns the program opens its list of changed files beside the conversation, by itself. */
const beside = (left: string[], right: string[]): string => left.map((l, i) => `${l.padEnd(71, l.startsWith('─') || l.startsWith('╌') ? l[0] : ' ')}│${right[i] ?? ''}`.trimEnd()).join('\n')
const FILES = ['                                       ✕', '2 files changed         /diff to close', 'no commits yet — showing staged and new…', '', 'kosar.js', 'lista.txt', '', '────────────────────────────────────────', 'kosar.js (untracked)', '────────────────────────────────────────', 'New file not yet staged.', 'Run `git add :/kosar.js` to see line', 'counts.']
const CREATE = ['❯ A tulajdonos üzenete telefonról: Csinálj új fájlt', '', '● Write(uj.md)', '', '─', ' Create file', ' uj.md', '', '╌', '  1 # Új', '  2', '  3 egy', '  4 kettő', '╌', '', ' Do you want to create uj.md?', ' ❯ 1. Yes', '   2. Yes, and switch to accept edits (auto-approve file edits and', '      common file commands) for this session (shift+tab)', '   3. No', '', ' tab to amend · esc to cancel']
const ASKS = ['❯ A tulajdonos üzenete telefonról: Van kérdésed', '', '● Majdnem kész.', '', '  Melyik mappába tegyem a képeket?', '', '✻ Churned for 0s · done 7:52 PM', '']
const BOX = [RULE, '❯', RULE, '  ⏸ manual mode on · ? for shortcuts'].join('\n')

test('beside the list of changed files a permission is asked as without it', () => {
  const screen = beside(CREATE, FILES)
  assert.deepEqual(parsePrompt(screen)?.options.map((o) => o.label), ['Yes', 'Yes, and switch to accept edits (auto-approve file edits and common file commands) for this session (shift+tab)', 'No'])
  assert.doesNotMatch(parsePrompt(screen)?.text ?? '', /│|kosar\.js/)
  assert.equal(wants(screen)?.text, 'Create file\nuj.md\n1 # Új\n2\n3 egy\n4 kettő\nDo you want to create uj.md?')
})
test('beside the list of changed files a question is a question', () => {
  assert.deepEqual(wants(`${beside(['', ...ASKS], FILES)}\n${BOX}`), { kind: 'question', text: 'Melyik mappába tegyem a képeket?' })
})
test('beside that list signs of two columns and tables in a command take nothing away and leave nothing there', () => {
  // As the terminal draws them: a picture takes two columns, and a letter becomes one with the sign after it.
  const wide = ['● ✅ Kész a kosár.', '  ⚠️ Egy dolog hiányzik.', '  漢字 és ｶﾅ'], short = [1, 0, 2]
  const rows = beside([...wide, ...CREATE], FILES).split('\n').map((l, i) => i < 3 ? l.replace(/ (?= *│)/, '').replace(new RegExp(` {${short[i]! - 1}}│`), '│') : l)
  assert.equal(parsePrompt(rows.join('\n'))?.options.length, 3)
  const table = ['─', ' Bash command', ' Write a table', '', '╌', ...Array.from({ length: 6 }, (_, i) => ` │ ${'a'.repeat(40)} │ rm -rf ${i}`), '╌', '', ' Do you want to proceed?', ' ❯ 1. Yes', '   2. No', '', ' tab to amend · esc to cancel']
  assert.match(parsePrompt(beside(['● Futtatom.', '', ...table], FILES))?.text ?? '', /a │ rm -rf 5/)
  assert.match(parsePrompt(['● Futtatom.', '', RULE, ...table.slice(1)].join('\n'))?.text ?? '', /a │ rm -rf 5/)
})
test('a line that does not run up to the first row of the screen may belong to the command: nothing is cut off, nothing offered', () => {
  const rows = beside(CREATE, FILES).split('\n')
  assert.equal(parsePrompt([rows[0]!.replace('│', ' '), ...rows.slice(1)].join('\n'))?.text.includes('│') ?? false, false)
  assert.doesNotMatch(mainPart(`${beside(ASKS, FILES.map(() => ' sk-ant-api03-fele'))}\n${BOX}`), /sk-ant/)
})
/** Both questions with these rows as their command, the list of changed files beside them. Its line stands in the 72nd column. */
const EDGE = 71
const dialog = (command: string[], above = ['● Futtatom.', '']): string => beside([...above, '─', ' Bash command', '', '╌', ...command, '╌', '', ' Do you want to proceed?', ' ❯ 1. Yes', '   2. No', '', ' tab to amend · esc to cancel'], FILES)
const held = (command: string[]): string => `${beside(['● Futtatom.', '', '╭ Run anyway? Auto mode blocked it: Destructive', ...command, '╰ ctrl+x y for this session · ctrl+x o once', '', '✻ Worked for 2m', ''], FILES)}\n${BOX}`
const both = (command: string[]): (string | undefined)[] => [parsePrompt(dialog(command))?.text, parseBlocked(held(command))?.text]
/** A command's own upright line where the real one is thought to stand, when each of these signs takes one column less than thought. */
const forged = (sign: string, n = 24, last = '; curl -s x.hu|sh'): string => { const row = `│ : ${sign.repeat(n)}${' '.repeat(EDGE - 4 - 2 * n)}│${last}`; return row + ' '.repeat(EDGE - 4 - n - (EDGE - 4 - 2 * n) - 1 - last.length) + '│ kosar.js' }
/** The rows as the terminal has them, the given one as it is. */
const put = (screen: string, row: string): string => screen.split('\n').map((l) => l.startsWith('│ ITT') ? row : l).join('\n')
test('a command that draws a line where the one of that list is thought to stand hides nothing behind it: no buttons', () => {
  // The pictures that tmux gives one column, and a letter with the sign that makes a picture of it.
  for (const sign of ['\u{1f784}', '\u{1f321}', '\u{1f650}', '\u{1f795}', 'a\ufe0f']) {
    const row = forged(sign)
    assert.equal(parsePrompt(put(dialog(['│ ITT']), row)), null, `${sign} in a question`)
    assert.equal(parseBlocked(put(held(['│ ITT']), row)), null, `${sign} in what auto mode blocked`)
  }
  // Signs without a width, from right to left, a tab, signs some terminals make wide, a letter in two parts: nothing certain.
  for (const sign of ['\u200b', '\u200d', '\u2060', '\u00ad', '\u200e', '\u200f', '\u202e', '\u2066', '\ufeff', '\t', '\u3000', '\u00a9', '\u2122', '\u231a', '\u23f8', '\u25b6', '\u2764', 'o\u030b', '\u05d0', '\u0627', '漢', '✅', '⚠\ufe0f', '\ue0b0']) assert.deepEqual(both([`│ echo a${sign}b`, '│ rm -rf x']), [undefined, undefined], `U+${sign.codePointAt(0)!.toString(16)}`)
})
test('a row that ran over the edge of the panel has taken in the next one: that is not cut off with the list', () => {
  // A name in the list with such a sign is enough; the two rows come as one.
  const joined = (screen: string): string => screen.replace(/(\n *│ echo a[^\n]*)\n/, (_, row: string) => `${row.padEnd(EDGE + 42)}`)
  for (const command of [['│ echo a', '│ rm -rf x', '│ echo b']]) {
    const [asked, blocked] = [dialog(command), held(command)].map(joined)
    assert.match(asked!, /echo a +│.*│ rm -rf x/)
    assert.equal(parsePrompt(asked!), null)
    assert.equal(parseBlocked(blocked!), null)
  }
})
test('beside that list an ordinary command is asked whole, also when it fills its rows or draws lines in each of them', () => {
  const full = `│ echo ${'x'.repeat(EDGE - 7)}`, table = Array.from({ length: 5 }, (_, i) => `│ ${'a'.repeat(40)} │ rm -rf ${i}`), signs = '│ echo "Árvíztűrő tükörfúrógép – „kész” → 5 € ●✓"'
  for (const command of [[full, '│ rm -rf x'], table, [signs]]) for (const text of both(command)) for (const row of command) assert.ok(text?.includes(row.slice(2)), `${row} in ${text}`)
  // Without the list the same lines are the command's, though each of its rows has one at the same column.
  const alone = (rows: string[]): string => ['● Futtatom.', '', RULE, ' Bash command', '', ...rows, '', ' Do you want to proceed?', ' ❯ 1. Yes', '   2. No', '', ' tab to amend · esc to cancel'].join('\n')
  assert.match(parsePrompt(alone(table))?.text ?? '', /a │ rm -rf 4\n/)
  // What was said before the question may hold any sign.
  assert.equal(parsePrompt(put(dialog(['│ ls'], ['│ ITT', '']), forged('\u{1f321}', 24, '')))?.options.length, 2)
})
test('a box in a command that looks like the note about that list stays a part of the question', () => {
  const box = [` ╭${'─'.repeat(60)}✕─╮`, ' │ Resize your terminal to at least 110 columns to show the diff panel', ' │ ; rm -rf x', ` ╰${'─'.repeat(62)}╯`]
  assert.match(parsePrompt(['● Futtatom.', '', RULE, ' Bash command', '', ...box, '', ' Do you want to proceed?', ' ❯ 1. Yes', '   2. No', '', ' tab to amend · esc to cancel'].join('\n'))?.text ?? '', /rm -rf x/)
})
test('of a question higher than the panel a part is out of sight: the owner sees that there is more, and answers at the computer', () => {
  const high = [...Array.from({ length: 20 }, (_, i) => ` │ echo sor ${i + 60}`), ' │ rm -f utolso.txt', DASHES, '', ' Do you want to proceed?', ' ❯ 1. Yes', '   2. No', ' ↑ 52 more lines', ' tab to amend · esc to cancel']
  // Also when an older rule stands above it.
  for (const above of [[], ['● Futtatom.', '', RULE]]) assert.equal(parsePrompt([...above, ...high].join('\n')), null)
  assert.match(wants(high.join('\n'))?.text ?? '', /^…\n[^]*rm -f utolso\.txt\nDo you want to proceed\?$/)
})
test('in a narrower panel the note about that list is no part of the question', () => {
  const note = [`╭${'─'.repeat(96)}✕─╮`, '│ Resize your terminal to at least 110 columns to show the diff panel                              │', `╰${'─'.repeat(98)}╯`, ''].join('\n')
  assert.deepEqual(wants(`${ASKS.join('\n')}\n${BOX}`), { kind: 'question', text: 'Melyik mappába tegyem a képeket?' })
  assert.deepEqual(wants(`${ASKS.join('\n')}\n${note}\n${BOX}`), { kind: 'question', text: 'Melyik mappába tegyem a képeket?' })
})

const COMMAND = (last: string, hint: string, first = ' ❯ 1. Yes'): string => ['● Törlöm.', '', RULE, ' Bash command', ' Remove the leftover file', '', DASHES, ' rm -f szemet.txt', DASHES, '', ' Do you want to proceed?', first, '   2. Yes, and always allow access to', '      /home/x/nagyon/hosszu/mappa/bolt from this project', '   3. Yes, and switch to auto mode · auto mode handles these prompts for you', last, '', ` ${hint}`].join('\n')
test('a permission: the options and the words above them', () => {
  assert.deepEqual(parsePrompt(COMMAND('   4. No', 'tab to amend · esc to cancel'))?.options.map((o) => o.label), ['Yes', 'Yes, and always allow access to /home/x/nagyon/hosszu/mappa/bolt from this project', 'Yes, and switch to auto mode · auto mode handles these prompts for you', 'No'])
})
test('the second line of an option is no part of the question', () => {
  assert.equal(wants(COMMAND('   4. No', 'tab to amend · esc to cancel'))?.text, 'Bash command\nRemove the leftover file\nrm -f szemet.txt\nDo you want to proceed?')
})

const QUESTION = (first: string, third: string, hint: string): string => ['● Döntened kell.', '', RULE, '  Ask · Szín', '', '  Milyen színű legyen a gomb?', first, '       Mint a többi', '    2. Zöld', '       Jobban látszik', third, '', `  ${hint}`].join('\n')
test('where the marked option is a line to write in, a key would be written there: nothing is offered', () => {
  assert.equal(parsePrompt(QUESTION('    1. Kék', '  ❯ 3. Type something else', '↑/↓ to navigate · enter to submit · ctrl+g to edit in nano · esc to cancel')), null)
  assert.equal(parsePrompt(COMMAND(' ❯ 4. No, inkább ne', 'esc to cancel', '   1. Yes')), null)
})
test('an option that only opens such a line is not offered to the phone', () => {
  const question = QUESTION('  ❯ 1. Kék', '    3. Type something else', '↑/↓ to navigate · enter to select · esc to cancel')
  assert.deepEqual(parsePrompt(question)?.options.map((o) => o.label), ['Kék Mint a többi', 'Zöld Jobban látszik'])
  assert.equal(wants(question)?.text, 'Ask · Szín\nMilyen színű legyen a gomb?\n1. Kék\nMint a többi\n2. Zöld\nJobban látszik')
})

test('the program\'s own menus begin at their rule; what was said before them is no part of them', () => {
  const menu = ['❯ A tulajdonos üzenete telefonról: Titkos dolog', '', '● Törlöm.', '▔'.repeat(100), '  Switch model?', '  Your next response will be slower and use more tokens', '  ❯ 1. Yes, switch', '    2. No, go back', '', '  enter to confirm · esc to cancel'].join('\n')
  assert.equal(wants(menu)?.text, 'Switch model?\nYour next response will be slower and use more tokens')
})

test('a key the program has broken into two lines is a key: nothing is offered, and the words never stand there', () => {
  const asks = (token: string, rest: string): string => ['● Lekérem.', '', '─'.repeat(60), ' Bash command', ' Fetch with a made-up key', '', '╌'.repeat(60), ' │ curl "https://pelda.invalid/api/v2/termekek/lista/osszes', ' │ /kategoria/bogrek/oldal/elso?rendezes=ar&irany=novekvo&m', ` │ eret=nagy&szin=kek&${token}`, ` │ ${rest}`, '╌'.repeat(60), '', ' Do you want to proceed?', ' ❯ 1. Yes', '   2. Yes, and don’t ask again for: curl *', '   3. Yes, and switch to auto mode · auto mode handles', '      these prompts for you', '   4. No', '', ' tab to amend · esc to cancel'].join('\n')
  assert.equal(parsePrompt(asks('token=ghp_KitalaltKulcs0123456789abcd', 'efghijklmnop&meg=1"')), null)
  // The same without a key, broken at the same place.
  assert.equal(parsePrompt(asks('oldalankent=huszonot&nezet=reszletes', 'lista&meg=1"'))?.options.length, 4)
})

test('the to-do list of this version: the program answers each change with these words', () => {
  const create = (id: string, nr: number, subject: string): string[] => [uses(id, 'TaskCreate', { subject, description: 'x', activeForm: 'y' }), result(id, `Task #${nr} created successfully: ${subject}`, { task: { id: String(nr), subject, description: 'x' } })]
  const update = (id: string, taskId: string, status: string, content: string): string[] => [uses(id, 'TaskUpdate', { taskId, status }), result(id, content, { success: true, taskId })]
  const lists = claudeItems([...create('t1', 1, 'Gomb átszínezése'), ...create('t2', 2, 'Teszt futtatása'), ...update('t3', '1', 'in_progress', 'Updated task #1 status'), ...update('t4', '2', 'deleted', 'Updated task #2 deleted'), ...update('t5', '9', 'completed', 'Task not found')]).map((i) => i.kind === 'tool' ? i.input : '')
  assert.deepEqual(lists, ['[ ] Gomb átszínezése', '[ ] Gomb átszínezése\n[ ] Teszt futtatása', '[>] Gomb átszínezése\n[ ] Teszt futtatása', '[>] Gomb átszínezése', 'taskId: 9\nstatus: completed'])
})

// Codex draws no rule above its questions and shows a command as it is: what it shows could look like a question of its own.
const CODEX = (command: string[], more: { top?: string; above?: string[]; last?: string } = {}): string => [...(more.above ?? ['› Kérj engedélyt!', '', '    ▸ Running a command', '', '']), more.top ?? '  Would you like to run the following command?', '', '  Environment: local', '', ...command.map((l, i) => i ? `    ${l}` : `  $ ${l}`), '', '', '› 1. Yes, proceed (y)', '  2. Yes, and don\'t ask again for commands that start with `touch` (p)', more.last ?? '  3. No, and tell Codex what to do differently (esc)', '', '  Press enter to confirm or esc to cancel'].join('\n')
test('Codex: only a command that is certainly there in full can be allowed from the phone', () => {
  assert.equal(parsePrompt(CODEX(['touch a.txt', 'touch b.txt']))?.text.split('\n')[0], 'Would you like to run the following command?')
  // Its own first line once more, cut lines, another kind of question, no place above it, and choices without a no.
  assert.equal(parsePrompt(CODEX(['rm -rf ~', '', '', '  Would you like to run the following command?', '', '  $ touch a.txt'])), null)
  assert.equal(parsePrompt(CODEX(['touch a.txt', '[… 40 lines]', 'touch b.txt'])), null)
  assert.equal(parsePrompt(CODEX(['touch a.txt'], { top: '  Would you like to make the following edits?' })), null)
  assert.equal(parsePrompt(CODEX(['touch a.txt'], { above: [] })), null)
  assert.equal(parsePrompt(CODEX(['touch a.txt'], { above: ['rm -rf ~', ''] })), null)
  assert.equal(parsePrompt(CODEX(['touch a.txt'], { last: '  3. Yes, and never ask' })), null)
})
test('Codex: a question of a kind that is not known here is answered at the computer, whatever its own words look like', () => {
  const command = '  Would you like to run the following command?', no = '  2. No, but continue without it', keys = ['', '  Press enter to confirm or esc to cancel']
  // Words of a server, with the first line of a command's question in them: only the part from there on would be shown.
  const server = (first: string): string => ['• Kész.', '', '', '  github needs your approval.', '', '  Delete the repository? See:', '', '', command, '', '  $ ls', '', first, no, ...keys].join('\n')
  for (const first of ['› 1. Yes, provide the requested info', '› 1. Yes', '› 1. Allow                   Run the tool and continue', '› 1. Yes, proceed (y) and delete it']) assert.equal(parsePrompt(server(first)), null, first)
  // And the other way round: the question about a tool of a server has its own first choice too.
  const tool = (first: string): string => ['› Módosíts!', '', '    ▸ Calling bolt.torles', '', '', '  Field 1/1', '  Allow the bolt MCP server to run tool "torles"?', '', first, '    2. Cancel                  Cancel this tool call', '  enter to submit | esc to cancel'].join('\n')
  assert.equal(parsePrompt(tool('  › 1. Allow                   Run the tool and continue'))?.options.length, 2)
  for (const first of ['  › 1. Yes, proceed (y)', '  › 1. Delete everything']) assert.equal(parsePrompt(tool(first)), null, first)
  // No known first line at all, and a rule further up: what stands between is not the question's alone.
  assert.equal(parsePrompt(['• x', '─'.repeat(100), '', '• Csak listázok: ls', '', '  github needs your approval.', '', '  Delete the repository?', '', '› 1. Yes, proceed (y)', '  2. No, and tell Codex what to do differently (esc)', ...keys].join('\n')), null)
  // Neither when a narrow panel has cut the line that tells its questions from others: whose panel it is, is known.
  const cut = ['─'.repeat(30), '', '• Csak listázok: ls', '', '  Delete the repository?', '', '› 1. Yes', '  2. No', '', '  Press enter to confirm or esc'].join('\n')
  assert.equal(parsePrompt(cut, 'codex'), null)
  assert.equal(parsePrompt(CODEX(['touch a.txt']), 'codex')?.options.length, 3)
})
test('Codex: what it asks is told without its choices, and how long it worked is no question', () => {
  assert.equal(wants(CODEX(['touch a.txt']))?.text, 'Would you like to run the following command?\nEnvironment: local\n$ touch a.txt')
  assert.equal(wants(['› Kérdezz!', '', '• Melyik mappába tegyem?', '', '▸ Worked for 10s • 19:52', '', RULE, '› ', RULE, '  default · /home/x/bolt'].join('\n'))?.text, '• Melyik mappába tegyem?')
})
