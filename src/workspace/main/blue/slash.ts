// A slash command of the owner's, typed into Claude Code's own input line: the one text of the app that runs something there.
// So it is held to more than a message: the agent must be at rest, the line must show exactly this command before the Enter, and
// what was not sent is taken out again. Two things only call it: the phone's 'slash' command and the owner's own window.
import type { MachineAgent } from './machine'
import { cannotType, inputText, notSure, PanelAsks, PanelBusy, plain, QUESTION, rowsOf, standing } from './machine'
import { cleanText, noFiles, visible } from './logic'
import { NotSure } from './mail'
import { as, because, whyOf } from './sent'
import { isBusy } from './waiting'

export const ARGS_MAX = 2000
/** A longer paste becomes "[Pasted text #1]" in Claude Code, and in that a slash is no command any more. */
const PIECE = 400
const LOOK_MS = 40, BETWEEN_MS = 60, TYPE_MS = 2500, TAKE_MS = 5000, ANSWER_LOOKS = 10
/** Each takes one row away. Eighty at once are taken for a paste, and do nothing. */
const BACK = Array<string>(40).fill('C-u')

/** The arguments as they are typed: one line, no control characters, and an @ stands alone, so that no file is named into the agent's
 *  context. */
export const slashArgs = (args: string): string => noFiles(visible(cleanText(args, ARGS_MAX)).replace(/[\s\u2028\u2029]+/g, ' ')).trim()

/** A command's name, not a path: one piece behind the slash, or a colon in it, as in /apps/web:deploy. The program takes a skill's
 *  folder for its name, so /_x, /élesít and /a+b are names too. */
const NAMED = /^\/(?:[^\s/]+(?=\s|$)|\S*:)/u
/** Why arguments from the phone are not typed, in the owner's words. There the list of commands is the limit, and Claude Code goes on
 *  reading: `/fix /batch …` runs both, up to six in a row. It stops at the first word that is no command, so a path there is one
 *  (`/fix /tmp/file`), and a slash behind any word is text. And what a command's file runs in a shell gets them as they are, before
 *  any model has seen them, so there only plain words pass. */
export function refusedAfar(args: string, shell: boolean): string | null {
  if (NAMED.test(args)) return 'Telefonról egyszerre egy parancs indítható, ezért közvetlenül mögötte nem állhat másik parancs neve. Nem futott le.'
  if (shell && !/^(?!-)(?:[\p{L}\p{M}\p{N}_.,:%+=/@-]| (?!-))*$/u.test(args)) return 'Ez a parancs azonnal lefuttatja a gépen, ami mögé kerül, ezért telefonról csak sima szavak és számok írhatók mögé, zárójel, idézőjel, kötőjeles kapcsoló és hasonló jel nem. Nem futott le.'
  return null
}

/** Every piece ends with a space. Behind it Claude Code closes its list of suggestions, whose marked one the Enter would run
 *  instead: /deploy for /dep, a file for @src. It takes the space off itself. */
export function slashPieces(name: string, args: string): string[] {
  const out = [`/${name} `]
  for (let rest = args ? `${args} ` : ''; rest;) {
    const space = rest.lastIndexOf(' ', PIECE - 1), end = rest.length <= PIECE ? rest.length : space > 0 ? space + 1 : /[\ud800-\udbff]/.test(rest[PIECE - 1]!) ? PIECE - 1 : PIECE
    out.push(rest.slice(0, end))
    rest = rest.slice(end)
  }
  return out
}

/** The hint for the arguments, which Claude Code draws behind the cursor in a colour of its own: nobody has typed it. */
// eslint-disable-next-line no-control-regex
const HINT = /(\x1b\[(?:0;)?7m \x1b\[(?:0|27)?m)\x1b\[(?:38;[25];[\d;]+|3[0-7]|9[0-7])m[^\x1b\n]*(?=\x1b\[39m\s*$|\x1b\[0?m\s*$|$)/gm
const typedOn = (screen: string): string | null => inputText('claude', screen.replace(HINT, '$1'))

/** Whether the input line has this command and nothing else. The name letter by letter: /dep is not /dep-all. Of long arguments only
 *  the end may be on the screen; `begun`: the name stood there before they came. */
export function slashStands(typed: string | null, name: string, args: string, begun = false): boolean {
  if (typed === null || /\[Pasted text/i.test(typed)) return false
  if (typed === `/${name}` || typed.startsWith(`/${name}`) && /^\s/.test(typed.slice(name.length + 1))) {
    const rest = typed.slice(name.length + 1).trim()
    return args ? standing(rest, args) === 'only' && rest.length >= Math.min(args.length, 20) : !rest
  }
  return begun && args.length > 200 && !typed.startsWith('/') && standing(typed, args) === 'only'
}
/** Something of ours, whole or in part, and nothing else: only that is taken out again. */
const isOurs = (typed: string, line: string): boolean => {
  const ours = unbroken(line), there = unbroken(typed)
  return !!typed && (ours.startsWith(there) || (there.length >= 20 && ours.includes(there)) || /^(?:\/\S+\s+)?\[Pasted text[^\]]*\]$/i.test(typed))
}
/** A narrow panel breaks its lines anywhere. */
const unbroken = (screen: string): string => plain(screen).replace(/\s+/g, '')
/** Claude Code says so right above its input line, as soon as the name stands there; of some only once they were sent off. */
const unknownThere = (screen: string, name: string): boolean => unbroken(screen).includes(`Nocommandsmatch"/${name}`)
const refusals = (screen: string, name: string): number => unbroken(screen).split(`Unknowncommand:/${name}`).length
/** Its answer in place of running: a warning, and that the same line runs it when it is sent once more. */
const AGAIN = /(?:type|run|send|enter)(?:the)?same(?:line|command)again|(?:type|run|send|enter)(?:it|this|thecommand|\/[\w:.-]+)again(?:to(?:run|start|confirm|continue|goon)|ifyou)/gi
const asksAgain = (screen: string): number => unbroken(screen).match(AGAIN)?.length ?? 0

export interface SlashPanel {
  /** What is visible, with its colours. */
  screen(): Promise<string>
  scrolled(): Promise<boolean>
  /** As in the list of agents: idle, working, question, permission. */
  state(): Promise<string>
  /** The same agent, the same process, still has the terminal. */
  same(): Promise<boolean>
  paste(text: string): Promise<void>
  keys(...keys: string[]): Promise<void>
}
const pause = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms))

/** Types it and sends it off, once. Whatever it throws with another reason than 'unsure' means that nothing was run. */
export async function typeSlash(p: SlashPanel, name: string, args: string, alive: () => boolean, onEnter: (line: string, rows: number) => void = () => undefined): Promise<void> {
  const line = args ? `/${name} ${args}` : `/${name}`
  const stop = (): Error => because('stopped', new Error('Stopped before the command was sent.'))
  if (!alive()) throw stop()
  const [scrolled, before, state] = await Promise.all([p.scrolled(), p.screen(), p.state()]).catch(as('unseen'))
  if (scrolled) throw new PanelBusy('Its owner is scrolling in that panel right now. Try later.')
  const problem = cannotType('claude', before)
  if (problem === QUESTION || state === 'question' || state === 'permission') throw because('question', new PanelAsks(QUESTION))
  if (problem) throw new PanelBusy(problem)
  // It would wait there until the work is done, and run at a moment nobody chose.
  if (state === 'working') throw because('works', new Error('It is working; a command is run only while it is at rest.'))
  if (!alive() || !await p.same()) throw alive() ? because('gone', new Error('Another agent is there now.')) : stop()

  let begun = false
  const stands = async (args: string): Promise<boolean> => slashStands(typedOn(await p.screen().catch(() => '')), name, args, begun)
  const seen = async (args: string): Promise<boolean> => {
    let times = 0
    for (const until = Date.now() + TYPE_MS; times < 2 && Date.now() < until;) { await pause(LOOK_MS); times = await stands(args) ? times + 1 : 0 }
    return times === 2
  }
  /** Left there it would swallow the next message as its argument. With a letter of the owner's beside it, or a question over it, it stays.
   *  A line that is still empty may only be slow: the keys come behind the text, so they take it out too. */
  async function undo(why: Error): Promise<never> {
    const now = async (): Promise<string | null> => await p.same().catch(() => false) ? typedOn(await p.screen().catch(() => '')) : null
    let there = await now()
    for (let i = 0; i < 4 && there !== null && (there ? isOurs(there, line) : !i); i++) { await p.keys(...BACK).catch(() => undefined); await pause(2 * BETWEEN_MS); there = await now() }
    throw there === '' ? why : because('left', new Error('The command was not sent, but may still stand in the input line.'))
  }
  const unknown = (): Error => because('changed', new Error('Claude Code does not know this command there.'))
  const [head, ...rest] = slashPieces(name, args)
  await p.paste(head!).catch(as('left'))
  begun = await seen('')
  if (begun && unknownThere(await p.screen().catch(() => ''), name)) return undo(unknown())
  if (!begun) return undo(new PanelBusy('The command did not get into its input line.'))
  for (const piece of rest) {
    if (!alive()) return undo(stop())
    await p.paste(piece).catch(() => undefined)
    await pause(BETWEEN_MS)
  }
  if (!await seen(args)) return undo(new PanelBusy('Something else got into its input line.'))
  await pause(BETWEEN_MS)

  /** The rows it had, or null when nothing was pressed. */
  async function enter(over = 0): Promise<number | null> {
    const [same, now] = await Promise.all([p.same().catch(() => false), p.screen().catch(() => '')])
    const rows = rowsOf('claude', now)
    // A permission asked in the meantime must not take the Enter for a yes: then its input line is not there, or is not ours.
    if (!same || !alive() || !slashStands(typedOn(now), name, args, begun) || isBusy(plain(now)) || cannotType('claude', now) === QUESTION || rows <= over) return null
    onEnter(line, rows)
    await p.keys('Enter').catch(as('unsure'))
    return rows
  }
  const rows = await enter()
  if (rows === null) return undo(alive() ? new PanelBusy('The panel changed while writing.') : stop())
  for (let gone = 0, again = false, until = Date.now() + TAKE_MS; gone < 2;) {
    if (Date.now() >= until) throw because('unsure', new NotSure('The command was typed and the Enter was pressed, but it still stands in the input line, or that line is not visible.'))
    await pause(LOOK_MS)
    const now = await p.screen().catch(() => null)
    if (now === null) { gone = 0; continue }
    const typed = typedOn(now)
    // Without an input line something else has opened there, so the command has begun.
    gone = typed === null || !isOurs(typed, line) ? gone + 1 : 0
    if (gone === 2) {
      // Its answer comes a moment after the line is gone. Where it works by then, the command runs.
      for (let i = 0, there = now; ; i++) {
        if (refusals(there, name) > refusals(before, name)) throw unknown()
        if (asksAgain(there) > asksAgain(before)) throw because('again', new Error('Claude Code wants the same line once more before it runs this.'))
        if (i === ANSWER_LOOKS || isBusy(plain(there))) break
        await pause(LOOK_MS)
        there = await p.screen().catch(() => there)
      }
    }
    // An Enter that came too soon after the text was a line break. It is there to be seen, and only then there is another one.
    if (!again && gone === 0 && rowsOf('claude', now) > rows) { again = true; await enter(rows) }
  }
}

/** For the owner, on the phone and at the computer: no title, no path, nothing from a screen. */
export function slashError(err: unknown): string {
  const why = whyOf(err)
  if (why === 'gone') return 'Ez az ügynök már nincs ott, a parancs nem ment el.'
  if (why === 'works') return 'Ez az ügynök épp dolgozik, ezért a parancs nem ment el. Küldd el újra, ha végzett, vagy előbb állítsd meg.'
  if (why === 'changed') return 'Ezt a parancsot ez az ügynök most nem ismeri, ezért nem futott le.'
  if (why === 'again') return 'A Claude Code előbb figyelmeztetett valamire, ezért a parancs még nem futott le. Nézd meg a beszélgetésében, és ha mehet, küldd el újra ugyanezt.'
  if (why === 'left') return 'A parancs nem futott le, de ott maradhatott az ügynök beviteli sorában. Nézd meg a gépnél.'
  if (why === 'stopped') return 'Közben leállítottad, a parancs nem futott le.'
  if (why === 'unseen') return 'A gép most nem éri el azt az ablakot, ezért a parancs nem ment el. Próbáld újra egy perc múlva.'
  if (err instanceof PanelAsks) return 'Ez az ügynök épp kérdez valamit, ezért a parancs nem ment el. Előbb arra válaszolj.'
  if (err instanceof PanelBusy) return 'Valaki épp gépel vagy görget abban az ablakban, ezért a parancs nem ment el. Küldd el később.'
  if (notSure(err)) return 'Beírtam a parancsot, de nem látom, hogy elindult-e. Nézd meg a gépnél, mielőtt újra küldöd.'
  return 'Nem sikerült elindítani a parancsot. Nézd meg a gépnél.'
}
export type SlashTo = Pick<MachineAgent, 'id' | 'kind' | 'pid'>
