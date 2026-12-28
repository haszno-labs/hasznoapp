// What a run has used, in one quiet line that opens; and the last days together, in the settings. It is no bill, and says so.
import { useEffect, useState } from 'react'
import { ChevronRight } from 'lucide-react'
import { spentLine, spentRows, sumRows, type BlueSpent, type RunSpent } from '../../spent'
import type { BlueRun, BlueSchedule } from '../../types'
import { api } from '../api'
import type { OnError } from './parts'
import { day } from './model'

export const NO_BILL = 'Nem számla: a Claude a saját előfizetésed keretéből dolgozik.'
/** The gateway's price of the tokens is in no answer the app sees. */
const ON_CREDITS = 'Nem számla: a Claude Haszno-kreditből dolgozott, és amit ezért levontak, itt nem látszik. A pontos egyenleged a Kredit oldalon van.'

function Rows({ rows }: { rows: { label: string; value: string }[] }) {
  return <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1">{rows.map((r) => <div key={r.label} className="contents"><dt>{r.label}</dt><dd className="m-0 text-foreground tabular-nums">{r.value}</dd></div>)}</dl>
}

/** Under a finished answer. A run from before the measuring says that nothing is known of it. */
export function Spent({ spent, credits }: { spent: RunSpent | undefined; credits?: true }) {
  return <details className="group text-xs text-muted-foreground">
    <summary className="-mx-2 flex min-h-11 w-fit max-w-full cursor-pointer list-none items-center gap-2 rounded-md px-2 hover:text-foreground [&::-webkit-details-marker]:hidden">
      <span className="min-w-0">{spentLine(spent)}</span><ChevronRight aria-hidden className="size-4 shrink-0 group-open:rotate-90 motion-safe:transition-transform" />
    </summary>
    <div className="mt-1 mb-2 flex flex-col gap-2 border-l border-input pl-4">
      <Rows rows={spentRows(spent)} />
      <p>{spent ? `BLUE és a csapata együtt, a Claude Code saját adatai szerint. A gép többi ügynöke nincs benne. ${credits ? ON_CREDITS : NO_BILL}` : 'Ez a beszélgetés még a mérés előtt futott, vagy nem maradt róla adat.'}</p>
    </div>
  </details>
}

/** The last run of a scheduled task: its title is all that ties the two together. */
export const lastRunOf = (s: Pick<BlueSchedule, 'title' | 'lastAt'>, runs: readonly BlueRun[]): BlueRun | undefined =>
  s.lastAt === null ? undefined : runs.filter((r) => r.scheduled && r.title === s.title && r.createdAt >= s.lastAt!).sort((a, b) => a.createdAt < b.createdAt ? 1 : -1)[0]

export function SpentSums({ onError }: { onError: OnError }) {
  const [sums, setSums] = useState<BlueSpent | null>(null)
  useEffect(() => { void api.blue.spent().then(setSums, onError) }, [])
  return <section aria-labelledby="spent" className="py-4">
    <h3 id="spent" className="font-medium">Mennyit használt BLUE</h3>
    <p className="mt-1 text-muted-foreground">{!sums ? 'Betöltés…' : sums.since === null ? 'Még nem mért meg egy beszélgetést sem.' : `A mérés kezdete: ${day(sums.since).replace(/\.?$/, '.')} Nem számla: a Claude a saját előfizetésed keretéből vagy Haszno-kreditből dolgozik, és ez a kredit itt nem látszik. A gép többi ügynöke nincs benne.`}</p>
    {sums?.since && <div className="mt-3 grid gap-4 text-xs text-muted-foreground sm:grid-cols-2">{([['Az elmúlt 7 nap', sums.week], ['Az elmúlt 30 nap', sums.month]] as const).map(([title, s]) => <div key={title}>
      <h4 className="mb-1 font-medium text-foreground">{title}</h4><Rows rows={sumRows(s)} /></div>)}</div>}
  </section>
}
