// „Csendes órák”: nothing is shown, only counted, and one summary comes at the end. Pure; the clock is the computer's own.

/** From this hour until that one, over midnight. */
const HOURS = { '20-8': [20, 8], '22-7': [22, 7], '22-8': [22, 8] } as const
export const QUIET_CHOICES = ['off', ...Object.keys(HOURS) as (keyof typeof HOURS)[]] as const
export type QuietChoice = (typeof QUIET_CHOICES)[number]

export const isQuietChoice = (v: unknown): v is QuietChoice => (QUIET_CHOICES as readonly unknown[]).includes(v)

export function quietLabel(choice: QuietChoice): string {
  if (choice === 'off') return 'Ki'
  const [from, to] = HOURS[choice]
  return `${from}:00–${to}:00`
}

/** The first hour counts, the last one is over at its start. The hands of the clock decide, so a clock change needs nothing. */
export function isQuiet(choice: QuietChoice, now: Date): boolean {
  if (choice === 'off') return false
  const [from, to] = HOURS[choice]
  return now.getHours() >= from || now.getHours() < to
}

/**
 * Quiet hours ended since `last` (the poll before this one), also while the computer slept: what this poll finds came
 * in silence, and belongs in the summary.
 */
export function quietEnded(choice: QuietChoice, last: Date, now: Date): boolean {
  if (choice === 'off' || isQuiet(choice, now)) return false
  // Not quiet now: today's end is behind us.
  return new Date(now.getFullYear(), now.getMonth(), now.getDate(), HOURS[choice][1]) > last
}
