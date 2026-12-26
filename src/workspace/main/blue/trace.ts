// What index.ts writes into the log of approvals (approvals.ts) and when: the card when it is put up, the answer before anything is
// done, and what became of it. What goes without a card is written down first; where that fails it is asked like anything else.
import { randomUUID } from 'node:crypto'
import { cardOf, type ApprovalFrom, type ApprovalOutcome, type Card } from '../../approvals'
import type { BlueAsk, BlueRun, BlueStart, BlueTidyItem } from '../../types'
import type { Approvals } from './approvals'
import { notSure, PanelBusy } from './machine'
import { isBlog } from './reach'
import { whyOf } from './sent'

export const howEnded = (err: unknown): ApprovalOutcome => whyOf(err) === 'stopped' ? 'dropped' : notSure(err) ? 'unsure' : 'failed'
export const NOT_WRITTEN = 'Refused: the app could not write this down in the owner\'s log of approvals (the disk may be full), and in this run nobody can be asked instead. Nothing was saved. Tell the owner in the summary.'
const plain = (title: string, why = '', details: Card['details'] = []): Card => ({ title, why, details, after: '' })
/** Taking the run back takes this along: the webshop's draft, but no article, and nothing that has gone live. */
const inDraft = (tool: string): boolean => tool.startsWith('haszno_webshop_') && !isBlog(tool) && !/publish/.test(tool)
const RULE_WORD = { start: 'új ügynök indítása', message: 'üzenet az ügynöknek', interrupt: 'az ügynök megállítása' }

export function createTrace(deps: { log: Approvals; run(): Pick<BlueRun, 'id' | 'title' | 'drafts'> | null }) {
  const { log } = deps
  const runId = (): string | null => deps.run()?.id ?? null
  /** Messages that wait for a busy panel. */
  const waiting = new Set<string>()
  /** Answers for another agent, by the agent and the words: tried again while its owner types there. */
  const answers = new Map<string, string>()
  const outcome = (ask: string | undefined, how: ApprovalOutcome): void => {
    if (ask === undefined) return
    if (how === 'later') waiting.add(ask); else waiting.delete(ask)
    log.outcome(ask, how)
  }
  async function work<T>(ask: string | undefined, go: () => Promise<T>): Promise<T> {
    try {
      const done = await go()
      outcome(ask, 'done')
      return done
    } catch (err) { outcome(ask, howEnded(err)); throw err }
  }
  /** Asked and answered in one, for the owner's questions that are no asks of BLUE. */
  function answered(card: Card, yes: boolean, from: 'computer' | 'phone', run = runId()): string {
    const id = randomUUID()
    log.asked(id, run, card)
    log.answered(id, yes ? 'yes' : 'no', from)
    return id
  }
  return {
    outcome, work,
    card: (ask: BlueAsk): void => log.asked(ask.id, runId(), cardOf(ask), ask.kind === 'haszno' && inDraft(ask.tool)),
    /** What a switch, a rule or a plan lets go. False: it has to be asked. */
    free: (ask: BlueAsk, from: ApprovalFrom): boolean => log.free({ ask: ask.id, run: runId(), card: { ...cardOf(ask), after: '' }, from }) !== null,
    /** BLUE puts away what it has opened itself, or stops an agent in the browser. Null: it has to be asked. */
    own: (title: string): string | null => log.free({ run: runId(), card: plain(title), from: 'machine' }),
    /** A save of a scheduled run that may. Undefined: no such run; null: it could not be written down. */
    timed(title: string, tool: string): string | null | undefined {
      const r = deps.run()
      return r?.drafts ? log.free({ run: r.id, card: plain(`Vázlat mentése: ${title}`, r.title ? `Időzített feladat: ${r.title}` : ''), from: 'schedule', ...(inDraft(tool) ? { draft: true as const } : {}), counted: true }) : undefined
    },
    /** BLUE answers another agent in the owner's place. */
    async answer(agent: { id: string; title: string }, text: string, refuse: () => Error, go: () => Promise<void>): Promise<void> {
      const key = `${agent.id}\n${text}`
      const id = answers.get(key) ?? log.free({ run: null, card: plain(`Válasz egy ügynöknek: ${agent.title || agent.id}`, 'Kérdezett, és egy percig nem feleltél neki.', [{ label: 'BLUE válasza', value: text }]), from: 'answers' })
      if (!id) throw refuse()
      answers.delete(key)
      try { await go() } catch (err) {
        if (err instanceof PanelBusy) { answers.set(key, id); outcome(id, 'later') } else outcome(id, howEnded(err))
        throw err
      }
      outcome(id, 'done')
    },
    /** Nothing that waits will be sent any more. */
    drop(): void {
      for (const id of [...waiting]) outcome(id, 'dropped')
      answers.clear()
    },
    answered,
    tidy: (items: readonly BlueTidyItem[], yes: boolean, from: 'computer' | 'phone'): string => answered({
      title: `Gazdátlan böngészőfelület bezárása${items.length > 1 ? ` (${items.length})` : ''}`, why: 'BLUE olyan böngészőfelületet talált, amelynek az ügynöke már nem fut.', details: items.map((x) => ({ label: x.name, value: [x.page, x.title].filter(Boolean).join(' · ') })), after: 'Ha igent mondasz, BLUE bezárja, amit kijelöltél.'
    }, yes, from),
    start: (s: BlueStart, what: 'trust' | 'retry' | 'stop', from: 'computer' | 'phone'): string => answered({
      title: s.kind === 'trust' ? `Megbízol ebben a mappában? (${s.name})` : `Nem indult el: ${s.name}`, why: 'A Claude Code kérdez valamit, vagy nem kezdett hozzá a feladathoz.',
      details: [...(s.folder ? [{ label: 'Mappa', value: s.folder }] : []), ...(s.text ? [{ label: 'A panelben', value: s.text }] : []), { label: 'Amit választottál', value: { trust: 'Megbízol benne', retry: 'Próbálja újra', stop: 'Leállítás' }[what] }], after: ''
    }, what !== 'stop', from),
    rule: (o: { action: string; program: string; folder: string }, yes: boolean): void => outcome(answered({
      title: 'Ezt többé ne kérdezze 30 napig?', why: 'Háromszor igent mondtál ugyanarra.', details: [{ label: 'Mire szól', value: RULE_WORD[o.action as keyof typeof RULE_WORD] ?? o.action }, { label: 'Program', value: o.program === 'claude' ? 'Claude Code' : 'Codex' }, { label: 'Mappa', value: o.folder }], after: 'Ha igent mondasz, BLUE ezt 30 napig kérdés nélkül teheti meg.'
    }, yes, 'computer'), 'done')
  }
}
export type Trace = ReturnType<typeof createTrace>
