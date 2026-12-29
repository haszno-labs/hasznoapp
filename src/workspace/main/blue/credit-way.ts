// Whose Claude BLUE works with: the owner's own account, or Haszno's, paid with the shop's credits. With credits on, every Claude Code
// that BLUE starts is given Haszno's address and key; when that cannot be, it does not start, and never goes over to the owner's account.
import { randomUUID } from 'node:crypto'
import { mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import * as path from 'node:path'
import { BY_CREDITS, BY_OWN, PAYS } from '../../approvals'
import type { Brain } from '../../brain'
import type { BlueCredits } from '../../types'
import { UserError } from '../repos'
import { createCreditKeys, isLimit, LIMIT_REACHED, NoCreditKey, sentence, type CreditFault, type CreditKey, type CreditKeyDeps } from './credit-key'
import { isObject } from './logic'
import { because } from './sent'

/** What Haszno's gateway serves. By their full names: what an alias means depends on the version of Claude Code. */
const SERVED: Record<Brain['model'], string> = { opus: 'claude-opus-5-6', sonnet: 'claude-sonnet-5-6', haiku: 'claude-haiku-5-5', own: 'claude-opus-5-6' }
export const servedModel = (b: Brain): string => SERVED[b.model]
/** The same flags with a name the gateway knows; without a choice of the owner the recommended one, as Claude Code's own may not be served. */
export const servedFlags = (flags: readonly string[], b: Brain): string[] => flags.includes('--model') ? flags.map((f, i) => flags[i - 1] === '--model' ? servedModel(b) : f) : ['--model', servedModel(b), ...flags]

const TOKEN = 'ANTHROPIC_AUTH_TOKEN'
/** Another way to a Claude: switched on, it goes before any address, and some of them would be given Haszno's key. */
const PROVIDERS = ['BEDROCK', 'VERTEX', 'FOUNDRY', 'ANTHROPIC_AWS', 'ANTHROPIC_GOOGLE_CLOUD', 'MANTLE', 'GATEWAY'].map((p) => `CLAUDE_CODE_USE_${p}`)
/** What the owner may have set for their own Claude. It would go before ours, or reach Haszno with each request. */
export const OWN_SETTINGS = ['ANTHROPIC_API_KEY', 'CLAUDE_CODE_OAUTH_TOKEN', 'ANTHROPIC_CUSTOM_HEADERS', 'ANTHROPIC_UNIX_SOCKET', ...PROVIDERS, 'ANTHROPIC_MODEL']
/** All but the key: these may stand on a command line. The names of the models are for an older Claude Code, which would ask for one that
 *  is not served. CLAUDE_CODE_SUBPROCESS_ENV_SCRUB is left out on purpose: on Linux it also gives the agent's commands a process namespace
 *  of their own, which could break the `blue` command there. ..._MANAGED_BY_HOST: no settings file may name another provider, address or
 *  key; a Claude Code that does not know it yet is kept to ours by creditSettings() and otherAddress(). */
const openly = (key: CreditKey): [string, string][] => [['ANTHROPIC_BASE_URL', key.baseUrl], ['CLAUDE_CODE_MAX_OUTPUT_TOKENS', String(key.maxOutputTokens)], ['CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC', '1'], ['CLAUDE_CODE_PROVIDER_MANAGED_BY_HOST', '1'],
  ['ANTHROPIC_DEFAULT_OPUS_MODEL', SERVED.opus], ['ANTHROPIC_DEFAULT_SONNET_MODEL', SERVED.sonnet], ['ANTHROPIC_DEFAULT_HAIKU_MODEL', SERVED.haiku], ['ANTHROPIC_SMALL_FAST_MODEL', SERVED.haiku]]
const quote = (s: string): string => `'${s.replaceAll("'", "'\\''")}'`

/** For the start script of BLUE and its team: the key is read from a file, which is gone before Claude Code runs. Without it nothing starts: Claude Code would send the owner's own sign-in there. */
export const startLines = (key: CreditKey, file: string): string => `${TOKEN}="$(cat ${quote(file)})"
rm -f ${quote(file)}
[ -n "$${TOKEN}" ] || { echo 'A Haszno-kredit kulcsa hiányzik.'; exit 1; }
unset ${OWN_SETTINGS.join(' ')}
export ${TOKEN} ${openly(key).map(([k, v]) => `${k}=${quote(v)}`).join(' ')}
`
/** The same as words before `claude` in the owner's own shell: they hold for that one command, not for the shell that stays after it. */
export function wordsBefore(key: CreditKey, file: string, shell: string): string[] {
  // Never empty, for the reason above.
  const read = `(command cat ${quote(file)} || echo none; command rm -f ${quote(file)})`
  return [...OWN_SETTINGS.map((k) => `${k}=`), ...openly(key).map(([k, v]) => `${k}=${quote(v)}`), `${TOKEN}=${path.basename(shell) === 'fish' ? read : `"$${read}"`}`]
}

/** Settings of Claude Code go before the environment, and those on its command line before the owner's and the project's: an empty value
 *  switches off what stands there. The key is not among them, as this file stays as long as the agent may read it. */
export const creditSettings = (key: CreditKey): { apiKeyHelper: string; env: Record<string, string> } => ({ apiKeyHelper: '', env: { ...Object.fromEntries(OWN_SETTINGS.map((k) => [k, ''])), ...Object.fromEntries(openly(key)) } })

/** Set by whoever looks after the computer; nothing goes before these. */
const MANAGED = process.platform === 'darwin' ? '/Library/Application Support/ClaudeCode' : '/etc/claude-code'
const read = (file: string): Record<string, unknown> => { try { const v: unknown = JSON.parse(readFileSync(file, 'utf8')); return isObject(v) ? v : {} } catch { return {} } }
/** It says where Claude comes from. all: also what our own settings would take back elsewhere. */
function saysWhere(v: Record<string, unknown>, all = false): boolean {
  const env = isObject(v.env) ? v.env : {}, set = (k: string): boolean => !['', '0', 'false', 'no', 'off', 'undefined', 'null'].includes(String(env[k]).trim().toLowerCase())
  return !!v.apiKeyHelper || ['ANTHROPIC_BASE_URL', TOKEN, 'ANTHROPIC_UNIX_SOCKET', ...PROVIDERS, ...(all ? OWN_SETTINGS.filter((k) => k !== 'ANTHROPIC_MODEL') : [])].some(set)
}
/** The managed settings that name another way to a Claude, or null. They hold for BLUE and its team as well. */
export function managedAddress(config: string | undefined, home = homedir(), managed = MANAGED): string | null {
  let more: string[] = []
  try { more = readdirSync(path.join(managed, 'managed-settings.d')).filter((f) => f.endsWith('.json')).map((f) => path.join(managed, 'managed-settings.d', f)) } catch { /* there are none */ }
  return [path.join(managed, 'managed-settings.json'), ...more, path.join(config || path.join(home, '.claude'), 'remote-settings.json')].find((f) => { const v = read(f); return saysWhere(v, true) || (isObject(v.settings) && saysWhere(v.settings, true)) }) ?? null
}
/** The settings of the owner or of the folder that name another way to a Claude, or null. Our own go before them in the Claude Code of
 *  today; an older one may not know them all, and then it would work on the owner's account, or take Haszno's key elsewhere. */
export function otherAddress(folder: string, config: string | undefined, home = homedir()): string | null {
  const files = [path.join(config || path.join(home, '.claude'), 'settings.json'), path.join(config || home, '.claude.json')]
  for (let dir = path.resolve(folder); ; dir = path.dirname(dir)) {
    files.push(path.join(dir, '.claude', 'settings.json'), path.join(dir, '.claude', 'settings.local.json'))
    if (dir === home || dir === path.dirname(dir)) break
  }
  return files.find((f) => saysWhere(read(f))) ?? null
}

// ── What went wrong, for the owner ──────────────────────────────────────────

const SAID: Record<Exclude<CreditFault, 'offline'> | 'busy', string> = {
  empty: 'Elfogyott a Haszno-kredited.', limit: LIMIT_REACHED, signin: 'Lejárt vagy megszűnt a kulcs, amellyel BLUE a Haszno-kreditedből dolgozott.', refused: 'A bolt kreditjéből BLUE most nem költhet.',
  busy: 'A Haszno most túl sok kérést kap.', off: 'BLUE Haszno-kredittel most nem érhető el.'
}
const THEN: Record<keyof typeof SAID, string> = {
  empty: ' Ha feltöltötted, írj neki újra. BLUE beállításaiban a saját Claude-fiókodra is visszaválthatsz: az a következő beszélgetéstől él.', signin: ' Állítsd le, és indíts új beszélgetést.',
  limit: '', refused: '', busy: ' Várj egy percet, és írj neki újra.', off: ' Próbáld újra később, vagy válts vissza a saját Claude-fiókodra BLUE beállításaiban.'
}
const BY_STATUS: Record<string, keyof typeof SAID> = { 401: 'signin', 402: 'empty', 403: 'refused', 429: 'busy', 503: 'off' }
const BY_ERROR: Record<string, keyof typeof SAID> = { authentication_failed: 'signin', billing_error: 'empty', rate_limit: 'busy', overloaded: 'off', server_error: 'off' }

/** What the gateway answered, out of the words of Claude Code: "API Error: 402 {…"message":"…"}" or "API Error: 402 …". */
function gatewayFault(words: string, error: unknown): { kind: keyof typeof SAID; text: string } | null {
  const status = /\bAPI Error:?\D{0,20}(\d{3})\b/i.exec(words)
  const found = (status && BY_STATUS[status[1]!]) ?? (/credit balance is too low/i.test(words) ? 'empty' : BY_ERROR[String(error)])
  if (!found) return null
  const kind = found === 'empty' && isLimit(words) ? 'limit' : found
  const inJson = /"message"\s*:\s*("(?:[^"\\]|\\.)*")/.exec(words)?.[1]
  let said = ''
  if (inJson) try { said = sentence(JSON.parse(inJson)) } catch { /* cut in half */ }
  else if (status) said = sentence(words.slice(status.index + status[0].length).replace(/^[\s:·-]+/, ''))
  return { kind, text: said && !said.startsWith('{') ? said : SAID[kind] }
}
/** The end of a turn that failed on credits, as its hook wrote it down; null: that turn did not fail. */
export function creditTurnError(json: string): { text: string; kind: keyof typeof SAID | 'other'; said: string } | null {
  let d: { hook_event_name?: unknown; error?: unknown; last_assistant_message?: unknown } | null
  try { d = JSON.parse(json) as typeof d } catch { return null }
  if (d?.hook_event_name !== 'StopFailure') return null
  const fault = gatewayFault(typeof d.last_assistant_message === 'string' ? d.last_assistant_message.slice(0, 4000) : '', d.error)
  return fault ? { text: `BLUE megállt. ${fault.text}${THEN[fault.kind]}`, kind: fault.kind, said: fault.text } : { text: 'BLUE hiba miatt megállt. Ha nem folytatja magától, írj neki újra.', kind: 'other', said: '' }
}

// ── The way itself ──────────────────────────────────────────────────────────

const RENEW_AGAIN_MS = 5 * 60_000
/** For BLUE, beside the accounts it could choose from. */
export const CREDITS_TOLD = 'BLUE and the Claude agents you start run on the owner\'s Haszno credits. Leave out account and profile: with one of them that agent uses the owner\'s own Claude plan instead, and the owner is asked each time; so it is in a folder that has a cue profile. An agent that is open already goes on as it was started, on whichever of the two that was.'
export const NOT_ON_CREDITS = 'The owner lets you work on Haszno credits, and the claude agents of a workflow would use the owner\'s own Claude plan. Leave out claude, so that they run on the free models, or use start_machine or propose_plan.'
export const NO_CLOUD_ON_CREDITS = 'The owner lets you work on Haszno credits, and agents in the Claude cloud would use the owner\'s own Claude plan, so none can be started there. Use start_machine or propose_plan.'
export { PAYS }
/** Credits were switched on for another account than the one that is connected now: the owner says anew. */
export const CHOOSE = 'BLUE eddig Haszno-kreditből dolgozott, de azóta másik fiók vagy kulcs van összekötve. Válaszd ki az appban, BLUE oldalán, hogy ezután kinek a Claude-jával dolgozzon.'
const CHANGED = 'Nothing was started: meanwhile the owner has changed whose Claude BLUE works with, or the cue profile of the folder is another one. If it is still needed, call the tool again, and the owner is asked.'
export const payerChanged = (): Error => because('payer', new UserError(CHANGED))

/** Who pays for an agent. other: credits are on, but it runs with another account or a cue profile, which is the owner's own plan. */
export type Payer = 'own' | 'credits' | 'other'
export const payer = (who: Payer): string => who === 'credits' ? BY_CREDITS : BY_OWN

export interface AgentCredit { /** What goes before and after `claude` in the owner's shell. settings: a file whose settings it gets as well. Throws when the switch has changed. */ words(shell: string, settings?: string | null): { before: string[]; after: string[] }; /** The panel is open, or will not be. */ over(): void }
export interface CreditWay {
  /** choose: the credits were switched on for another account, so nothing starts before the owner says anew. */
  way(): 'own' | 'credits' | 'choose'
  on(): boolean
  view(): BlueCredits
  /** Before a conversation begins: throws Haszno's sentence. Does nothing while credits are off. */
  ready(): Promise<void>
  /** null while credits are off; throws when they are on and there is no key. */
  key(): Promise<CreditKey | null>
  /** For a conversation that began on credits, whatever the switch says now: it is paid from one place. account: whose it is. failed: what the owner reads before the reason. */
  goOn(account: string | null | undefined, failed?: string): Promise<CreditKey>
  /** The lines for the start script in this folder, whose key file goes with it. */
  script(dir: string, key: CreditKey): string
  /** The key file of a script that was never run. */
  unused(dir: string): void
  /** The environment of a Claude Code that is started without a panel. */
  env(base: Record<string, string>, key: CreditKey): Record<string, string>
  /** For an agent that credits pay for. */
  agent(folder: string): Promise<AgentCredit>
  /** A turn of BLUE has ended; what the owner reads if it failed. */
  turn(json: string): string | null
  /** What a thinker wrote when it failed. */
  thought(out: string): void
  /** Only the window calls this. */
  set(on: boolean): Promise<void>
  dispose(): void
}
export interface CreditWayDeps {
  /** Missing: this app cannot ask for a key, so credits cannot be switched on. */
  keys?: CreditKeyDeps
  /** For the short-lived key files of the panels. */ dir: string
  home: string
  config: string | undefined
  /** Another folder than the system's own; for tests. */ managed?: string
  brain(): Brain
  /** The account credits were switched on for, as saved; and the active one. */
  saved(): string | null
  save(account: string | null): void
  account(): string | null
  changed(): void
  /** To the owner, where BLUE talks to them. */
  tell(text: string): void
}

export function createCreditWay(deps: CreditWayDeps): CreditWay {
  const keys = deps.keys ? createCreditKeys(deps.keys) : null
  const files = path.join(deps.dir, 'credit-keys')
  // What a crash has left behind.
  const sweep = (): void => rmSync(files, { recursive: true, force: true })
  sweep()
  let trouble: BlueCredits['trouble'] = null
  // Another account has not said yes to paying. Without any (a key that was withdrawn) it is not known whose turn it is: then credits stay on, and nothing starts.
  const way = (): 'own' | 'credits' | 'choose' => { const chosen = deps.saved(), now = deps.account(); return chosen === null ? 'own' : now === null || now === chosen ? 'credits' : 'choose' }
  const on = (): boolean => way() === 'credits'
  function mark(next: BlueCredits['trouble']): boolean {
    if (trouble?.text === next?.text) return false
    trouble = next
    deps.changed()
    return true
  }
  const failed = (err: unknown): boolean => mark({ text: err instanceof Error ? err.message : SAID.off, empty: err instanceof NoCreditKey && err.kind === 'empty' })
  async function get(fresh = false): Promise<CreditKey> {
    if (!keys) throw new NoCreditKey(SAID.off, 'off')
    const managed = managedAddress(deps.config, deps.home, deps.managed)
    if (managed) throw new UserError(`Ennek a gépnek a közös Claude Code-beállítása (${managed.replace(deps.home, '~')}) megszabja, honnan jön a Claude, ezért BLUE itt nem dolgozhat Haszno-kredittel. Válts vissza a saját Claude-fiókodra BLUE beállításaiban.`)
    // The window has an account of its own: without BLUE's nobody knows whose credits it would be.
    const connected = (): void => { if (deps.account() === null) throw new UserError('BLUE most nincs összekötve a Haszno-fiókoddal, ezért Haszno-kreditből nem indulhat el semmi. Kösd össze újra.') }
    connected()
    const got = await keys.get(fresh)
    connected()
    return got
  }
  /** What it does while credits are on. The owner may switch while Haszno is asked: what holds at the end counts. */
  async function key(fresh = false): Promise<CreditKey | null> {
    for (;;) {
      const now = way()
      if (now === 'own') return null
      if (now === 'choose') throw new UserError(CHOOSE)
      try {
        const got = await get(fresh)
        if (on()) return got
      } catch (err) {
        if (!on()) continue
        failed(err)
        throw err
      }
    }
  }
  const keyFile = (dir: string): string => path.join(dir, 'credit.key')
  const put = (file: string, key: CreditKey): void => { rmSync(file, { force: true }); writeFileSync(file, key.token, { mode: 0o600, flag: 'wx' }) }
  /** One file for all of them, with what is the same for all. Agents outlive the app, so it stays. */
  function putSettings(key: CreditKey, more: string | null | undefined): string {
    const file = path.join(deps.dir, 'credit-settings.json')
    // Not without them: they make the agent ask before a command that cannot be undone.
    const others = more ? JSON.parse(readFileSync(more, 'utf8')) as Record<string, unknown> : {}
    writeFileSync(`${file}.tmp`, JSON.stringify({ ...others, ...creditSettings(key) }), { mode: 0o600 })
    renameSync(`${file}.tmp`, file)
    return file
  }
  /** Haszno did not take the key. A new one that is not taken either must not be followed by another at each word of BLUE's. */
  let renewed = -Infinity
  const renew = (): void => { if (Date.now() - renewed < RENEW_AGAIN_MS) return; renewed = Date.now(); keys?.forget() }
  /** Goes up with each use of the switch: the last one counts. */
  let switched = 0
  return {
    way, on,
    view: () => way() === 'choose' ? { on: false, choose: true, trouble: { text: CHOOSE, empty: false } } : { on: on(), trouble: on() ? trouble : null },
    // After a trouble the key of before says nothing: Haszno is asked whether it may go on.
    async ready() { if (await key(trouble !== null)) mark(null) },
    key: () => key(),
    async goOn(account, said = '') {
      const same = (): void => {
        const now = deps.account()
        if (now === null) throw new UserError('BLUE most nincs összekötve a Haszno-fiókoddal, ezért ebben a beszélgetésben nem indulhat új ügynök. Kösd össze újra, és indíts új beszélgetést.')
        if (now !== account) throw new UserError('Amióta ez a beszélgetés elindult, másik fiók vagy kulcs lett összekötve, ezért új ügynök nem indulhat benne. Állítsd le, és indíts új beszélgetést.')
      }
      try {
        same()
        const got = await get()
        same()
        return got
      } catch (err) {
        if (failed(err) && err instanceof Error) deps.tell(`${said} ${err.message}`.trim())
        throw err
      }
    },
    script(dir, key) {
      put(keyFile(dir), key)
      return startLines(key, keyFile(dir))
    },
    unused: (dir) => rmSync(keyFile(dir), { force: true }),
    env(base, key) {
      const env: Record<string, string> = { ...base, ...Object.fromEntries(openly(key)), [TOKEN]: key.token }
      for (const k of OWN_SETTINGS) delete env[k]
      return env
    },
    async agent(folder) {
      let got: CreditKey | null
      try {
        const other = otherAddress(folder, deps.config, deps.home)
        if (other) throw new UserError(`A Claude Code egyik beállításfájljában (${other.replace(deps.home, '~')}) saját Claude-szolgáltató, cím vagy kulcs van, és az a Haszno-kredit elé kerülhetne. Vedd ki onnan, vagy válts vissza a saját Claude-fiókodra BLUE beállításaiban.`)
        got = await get()
      } catch (err) {
        if (!on()) throw payerChanged()
        if (failed(err) && err instanceof Error) deps.tell(`Az ügynök nem indult el. ${err.message}`)
        throw err
      }
      if (!on()) throw payerChanged()
      const file = path.join(files, randomUUID()), key = got
      return {
        words(shell, settings) {
          if (!on()) throw payerChanged()
          const own = putSettings(key, settings)
          mkdirSync(files, { recursive: true, mode: 0o700 })
          put(file, key)
          return { before: wordsBefore(key, file, shell), after: [`--model=${servedModel(deps.brain())}`, `--settings=${quote(own)}`] }
        },
        over: () => rmSync(file, { force: true })
      }
    },
    turn(json) {
      const end = creditTurnError(json)
      if (!end) { mark(null); return null }
      if (end.kind === 'signin') renew()
      if (end.said && end.kind !== 'busy') mark({ text: end.said, empty: end.kind === 'empty' })
      return end.text
    },
    thought(out) {
      const fault = gatewayFault(out.slice(0, 20_000), null)
      if (fault?.kind === 'signin') renew()
      if (fault && fault.kind !== 'busy') mark({ text: fault.text, empty: fault.kind === 'empty' })
    },
    async set(wanted) {
      const mine = ++switched
      if (!wanted) {
        keys?.forget()
        trouble = null
        deps.save(null)
        return
      }
      const account = deps.account()
      if (!account) throw new UserError('Előbb kösd össze BLUE-t a Haszno-fiókoddal.')
      // Not before Haszno has said yes: a switch that is on and does nothing would only stop BLUE.
      await get(true)
      if (mine !== switched) return
      if (deps.account() !== account) throw new UserError('Közben másik Haszno-fiók lett aktív. Próbáld újra.')
      trouble = null
      deps.save(account)
    },
    dispose() { keys?.dispose(); sweep() }
  }
}
