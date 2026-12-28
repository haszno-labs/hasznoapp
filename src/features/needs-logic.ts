// „Mi hiányzik?”: what BLUE needs on this computer, a line for each, with what to do about it. Pure: the state is read
// in needs.ts. The app installs nothing by itself, it only shows the command.
import { ADS_SETUP_HINT, CLI_UPDATE_HINT, type AdsInfo } from './agent/ads-logic'
import { KEY_TROUBLE, missing } from '../workspace/renderer/blue/model'
import type { BlueState } from '../workspace/types'
import { knowsFailure } from '../workspace/main/blue/turn-errors'

export const MANAGERS = ['brew', 'apt-get', 'dnf', 'pacman', 'zypper'] as const
export type Manager = (typeof MANAGERS)[number]
/** On a Mac only Homebrew counts, on Linux the system's own comes first: Homebrew may be there beside it. */
export const managersFor = (platform: NodeJS.Platform): readonly Manager[] =>
  platform === 'darwin' ? ['brew'] : platform === 'linux' ? ['apt-get', 'dnf', 'pacman', 'zypper', 'brew'] : []

const INSTALL: Record<Manager, string> = {
  brew: 'brew install', 'apt-get': 'sudo apt install', dnf: 'sudo dnf install', pacman: 'sudo pacman -S', zypper: 'sudo zypper install'
}
export function installCommand(manager: Manager | null, program: 'tmux' | 'gh'): string | undefined {
  return manager ? `${INSTALL[manager]} ${program === 'gh' && manager === 'pacman' ? 'github-cli' : program}` : undefined
}
export const CLAUDE_INSTALL = 'curl -fsSL https://claude.ai/install.sh | bash'
export const EGO_PAGE = 'https://github.com/opencue/agenticbrowser'

/** signIn: the sign-in page of haszno.com; connect: the key of this computer; ego: the page of ego-browser; server: the guide of the Hasznoserver. */
export type NeedAction = 'signIn' | 'connect' | 'ego' | 'server'
export interface NeedRow {
  id: string
  title: string
  /** todo: BLUE does not start without it. extra: it does, something else is missing then. unsure: it could not be told. */
  state: 'ok' | 'todo' | 'extra' | 'unsure'
  text: string
  command?: string
  action?: { id: NeedAction; label: string }
}
export interface NeedsView { title: string; lead: string; needed: NeedRow[]; extras: NeedRow[] }

export interface NeedsInput {
  platform: NodeJS.Platform
  manager: Manager | null
  blue: BlueState
  /** Signed in to haszno.com in the app; null: no answer. */
  haszno: boolean | null
  claude: { version: string | null; signedIn: boolean | null }
  gh: { found: boolean; signedIn: boolean | null }
  /** An own Hasznoserver is set up. */
  server: boolean
  ego: boolean
  adapter: { found: boolean; version?: string; installHint: string; loginHint: string }
  ads: AdsInfo
}

/** What `claude auth status --json` says; null: nothing that can be read. */
export function claudeSignedIn(out: string): boolean | null {
  try {
    const v = (JSON.parse(out) as { loggedIn?: unknown } | null)?.loggedIn
    return typeof v === 'boolean' ? v : null
  } catch { return null }
}
/** `gh auth status` ends with 0 when signed in; else only its own words tell being signed out from being offline. */
export const ghSignedIn = (code: number | null, out: string): boolean | null => code === 0 ? true : /not logged in(?:to)?\b/i.test(out) ? false : null

function tmuxRow({ blue, manager, platform }: NeedsInput): NeedRow {
  const row = { id: 'tmux', title: 'tmux' }
  if (blue.tmux) return { ...row, state: 'ok', text: 'Megvan. Ebben futnak a csapat paneljei.' }
  const command = installCommand(manager, 'tmux')
  return { ...row, state: 'todo', command, text: `Ebben futnak a csapat paneljei. ${command ? 'Ezzel telepítheted a terminálban:' : platform === 'darwin'
    ? 'Előbb a Homebrew kell hozzá (brew.sh), utána ez a parancs: brew install tmux' : 'Telepítsd a rendszered csomagkezelőjével, a csomag neve: tmux.'}` }
}

function claudeRows({ blue, claude }: NeedsInput): NeedRow[] {
  const row = { id: 'claude', title: 'Claude Code' }
  if (!blue.claude) return [{ ...row, state: 'todo', command: CLAUDE_INSTALL, text: `BLUE és a csapata ezzel dolgozik, ${blue.credits?.on ? 'Haszno-kreditből' : 'a saját Claude-előfizetéseddel vagy Haszno-kreditből'}. Így telepítheted a terminálban:` }]
  const { version, signedIn } = claude
  return [
    version === null ? { ...row, state: 'unsure', text: 'Megvan, de nem mondta meg a verzióját.' }
      : knowsFailure(version) ? { ...row, state: 'ok', text: `Megvan, ${version}.` }
      : { ...row, state: 'extra', command: 'claude update', text: `Megvan, de régi (${version}). Ezzel BLUE nem veszi észre, ha a Claude hibával megáll. Így frissítheted:` },
    signedIn ? { id: 'claude-login', title: 'Belépés a Claude Code-ba', state: 'ok', text: 'Be vagy lépve.' }
      : blue.credits?.on ? { id: 'claude-login', title: 'Belépés a Claude Code-ba', state: 'ok', text: 'Nem kell hozzá: BLUE Haszno-kredittel dolgozik.' }
      : { id: 'claude-login', title: 'Belépés a Claude Code-ba', state: signedIn === null ? 'unsure' : 'todo', command: 'claude auth login',
        text: signedIn === null ? 'Nem derült ki, be vagy-e lépve. Ha BLUE nem indul el, lépj be ezzel:' : 'Nem vagy belépve. Ezzel tudsz, a böngésződben:' }
  ]
}

function keyRow({ blue, haszno }: NeedsInput): NeedRow {
  const row = { id: 'key', title: 'Haszno-kulcs' }
  if (haszno === false) return { ...row, state: 'todo', text: 'Előbb lépj be a Hasznóba. A kulcsot utána egy kattintással kapja meg a géped.', action: { id: 'signIn', label: 'Belépés' } }
  // The words of BLUE's own first screen; tmux and Claude Code have their own lines here.
  const need = missing({ ...blue, supported: true, tmux: true, claude: true })
  if (need) return { ...row, state: 'todo', text: `${need.title}. ${need.text}`, action: { id: 'connect', label: need.connect ?? 'Összekötés' } }
  const trouble = blue.keyTrouble && KEY_TROUBLE[blue.keyTrouble]
  if (trouble) return { ...row, state: 'unsure', text: trouble, action: { id: 'connect', label: 'Összekötés újra' } }
  return { ...row, state: 'ok', text: 'Megvan, írási joggal. Ezen a gépen, titkosítva marad.' }
}

function adapterRow({ adapter, platform }: NeedsInput): NeedRow {
  const row = { id: 'adapter', title: 'BLUE oldalsó panelje (claude-agent-acp)' }
  if (adapter.found) return { ...row, state: 'ok', text: `Megvan${adapter.version ? `, ${adapter.version}` : ''}.${platform === 'win32' ? ` Ha a panel Claude-belépést kér: ${adapter.loginHint}` : ''}` }
  return { ...row, state: platform === 'win32' ? 'todo' : 'extra', command: adapter.installHint, text: 'A főablak oldalsó csevegéséhez kell. Node.js mellett ezzel telepítheted:' }
}

function adsRow({ ads }: NeedsInput): NeedRow {
  const row = { id: 'ads', title: 'haszno parancs (Google Ads)' }
  switch (ads.state) {
    case 'ready': return { ...row, state: 'ok', text: `Megvan${ads.version ? `, ${ads.version}` : ''}, a Google Ads be van állítva.` }
    case 'old-cli': return { ...row, state: 'extra', command: CLI_UPDATE_HINT, text: `Megvan, de régi (${ads.version ?? '?'}). A hirdetésekhez frissítsd:` }
    case 'not-configured': return { ...row, state: 'extra', command: ADS_SETUP_HINT, text: 'Megvan, de a Google Ads még nincs beállítva. Ezzel tudod:' }
    default: return { ...row, state: 'extra', command: CLI_UPDATE_HINT, text: 'Csak a Google Ads-hirdetéseidhez kell. Node.js mellett ezzel telepítheted:' }
  }
}

function extraRows(i: NeedsInput): NeedRow[] {
  const gh = { id: 'gh', title: 'GitHub CLI (gh)' }, command = installCommand(i.manager, 'gh')
  return [
    adapterRow(i),
    !i.gh.found ? { ...gh, state: 'extra', command, text: `Ezzel látja BLUE a GitHub-repóidat és a pull requesteket. ${command ? 'Így telepítheted:' : 'A telepítése: cli.github.com'}` }
      : i.gh.signedIn ? { ...gh, state: 'ok', text: 'Megvan, be vagy lépve.' }
      : { ...gh, state: i.gh.signedIn === null ? 'unsure' : 'extra', command: 'gh auth login', text: i.gh.signedIn === null ? 'Megvan, de nem derült ki, be vagy-e lépve. Belépni ezzel tudsz:' : 'Megvan, de nem vagy belépve. Ezzel tudsz:' },
    i.ego ? { id: 'ego', title: 'Ügynökböngésző (ego-browser)', state: 'ok', text: 'Megvan.' }
      : { id: 'ego', title: 'Ügynökböngésző (ego-browser)', state: 'extra', text: 'Ebben nyitnak meg az ügynökök weboldalakat. A telepítés lépései az oldalán vannak.', action: { id: 'ego', label: 'Telepítési útmutató' } },
    adsRow(i),
    i.server ? { id: 'server', title: 'Hasznoserver', state: 'ok', text: 'Be van állítva: a blue test ott futtat, ha elérhető.' }
      : { id: 'server', title: 'Hasznoserver', state: 'ok', text: 'Nincs beállítva. Nélküle a tesztek ezen a gépen futnak, hacsak ki nem kapcsoltad.', action: { id: 'server', label: 'Saját szerver beállítása' } }
  ]
}

export function describeNeeds(i: NeedsInput): NeedsView {
  if (!i.blue.supported) return {
    title: 'BLUE csapata Windowson nem fut',
    lead: 'A csapat paneljeihez tmux kell, ezért Linux vagy macOS szükséges hozzá. Windowson BLUE oldalsó panelje használható, ahhoz ez kell:',
    needed: [adapterRow(i), keyRow(i)], extras: [adsRow(i)]
  }
  const needed = [tmuxRow(i), ...claudeRows(i), keyRow(i)]
  const open = needed.filter((r) => r.state === 'todo').length, unsure = needed.some((r) => r.state === 'unsure')
  return {
    title: open ? `${open} dolog hiányzik BLUE-hoz` : unsure ? 'BLUE valószínűleg elindul' : 'BLUE indulásra kész',
    lead: open ? 'Az app semmit nem telepít magától: a parancsokat te futtatod a terminálban.' : unsure ? 'Amit nem tudtunk megnézni, azt lent jelöljük.' : 'Minden megvan, ami az induláshoz kell.',
    needed, extras: extraRows(i)
  }
}
