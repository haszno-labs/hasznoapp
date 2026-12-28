// When a timed task runs next, in words. The app itself decides when it runs (main/blue/schedule.ts); this only tells it ahead.
import type { BlueSchedule } from '../../types'

const ON_DAY = ['vasárnap', 'hétfőn', 'kedden', 'szerdán', 'csütörtökön', 'pénteken', 'szombaton']

/** The first time after now. A day it has already run on does not count: it runs once a day, also when its time was moved since. Null: it is off. */
export function nextRun({ on, days, time, lastAt }: Pick<BlueSchedule, 'on' | 'days' | 'time' | 'lastAt'>, now: Date): Date | null {
  const [h, m] = time.split(':').map(Number)
  if (!on || h === undefined || m === undefined || Number.isNaN(h + m)) return null
  const ran = lastAt === null ? '' : new Date(lastAt).toDateString()
  for (let i = 0; i <= 7; i++) {
    const at = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i, h, m)
    if (days.includes(at.getDay()) && at > now && at.toDateString() !== ran) return at
  }
  return null
}

/** "Holnap 7:00". */
export function nextRunText(at: Date, now: Date): string {
  const days = Math.round((Date.UTC(at.getFullYear(), at.getMonth(), at.getDate()) - Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())) / 86_400_000)
  const name = ON_DAY[at.getDay()]!
  const when = days === 0 ? 'Ma' : days === 1 ? 'Holnap' : days < 7 ? name[0]!.toUpperCase() + name.slice(1) : `Jövő ${name}`
  return `${when} ${at.getHours()}:${String(at.getMinutes()).padStart(2, '0')}`
}
