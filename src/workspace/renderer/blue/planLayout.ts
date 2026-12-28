// Who follows whom in a plan, how far it is, and what of it is news; no React here.

export interface Order { /** The steps each one waits for. */ waits: number[][]; /** Those that may run at the same time as this one. */ beside: number[][]; /** Nobody waits for anybody. */ free: boolean }

/** A step's round is one after the last step it waits for. Only earlier steps count, so no wrong input can make a circle. */
export function order(steps: readonly { after?: readonly number[] }[]): Order {
  const waits = steps.map((s, i) => [...new Set(s.after ?? [])].filter((w) => Number.isInteger(w) && w >= 0 && w < i).sort((a, b) => a - b))
  const round: number[] = []
  for (const w of waits) round.push(w.reduce((most, j) => Math.max(most, round[j] + 1), 0))
  const all = round.map((_, i) => i)
  return { waits, beside: all.map((i) => all.filter((j) => j !== i && round[j] === round[i])), free: steps.length > 1 && round.every((r) => r === 0) }
}

/** 2., 3. lépés */
export const stepsWord = (list: readonly number[]): string => `${list.map((i) => `${i + 1}.`).join(', ')} lépés`

export function planLine(states: readonly string[]): string {
  const count = (state: string): number => states.filter((s) => s === state).length
  const working = count('working'), failed = count('failed')
  return [`${count('done')}/${states.length} lépés kész`, working && `${working} dolgozik`, failed && `${failed} nem sikerült`].filter(Boolean).join(' · ')
}

export interface News { /** Steps that have just started. */ lit: number[]; /** Steps that have just finished. */ drawn: number[] }

/** before null: the first look, where nothing is news unless the owner has just said yes to the plan. */
export function news(before: readonly string[] | null, now: readonly string[], fresh: boolean): News {
  if (!before && !fresh) return { lit: [], drawn: [] }
  const started = (s: string | undefined): boolean => s === 'working' || s === 'done'
  const all = now.map((_, i) => i)
  return {
    lit: all.filter((i) => started(now[i]) && !started(before?.[i])),
    drawn: all.filter((i) => now[i] === 'done' && before?.[i] !== 'done')
  }
}

let approvedAt = -Infinity
/** The owner said yes to a plan. */
export const approve = (now = Date.now()): void => { approvedAt = now }
/** True once, and only shortly after the yes: the picture that appears then is the new plan's. */
export function takeApproval(now = Date.now()): boolean {
  const fresh = now - approvedAt < 15_000
  approvedAt = -Infinity
  return fresh
}
