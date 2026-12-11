// Pure schedule logic for the weekly Google Ads review. Times are LOCAL (the user's „hétfő 8:00”).
// A run is due when the most recent scheduled slot (at or before now) is newer than the last run. Missed weeks
// therefore collapse into exactly one catch-up run; DST is handled because slots are built from local calendar fields.

export interface WeeklySchedule {
  enabled: boolean
  /** 0 = vasárnap … 6 = szombat (JS getDay). */
  day: number
  /** 0–23 local hour. */
  hour: number
}

/** Don't hammer a failing run: wait this long after a failed attempt. */
export const RETRY_AFTER_FAILURE_MS = 3 * 60 * 60_000

export const DAY_NAMES = ['vasárnap', 'hétfő', 'kedd', 'szerda', 'csütörtök', 'péntek', 'szombat']

/** Latest scheduled slot <= now, in local time. */
export function latestSlot(now: Date, day: number, hour: number): Date {
  const slot = new Date(now.getFullYear(), now.getMonth(), now.getDate(), hour, 0, 0, 0)
  slot.setDate(slot.getDate() - ((slot.getDay() - day + 7) % 7))
  if (slot.getTime() > now.getTime()) slot.setDate(slot.getDate() - 7)
  return slot
}

export interface DueInput {
  now: Date
  schedule: WeeklySchedule
  /** ms epoch of the last completed run (or the moment the feature was switched on); null = unknown → never due. */
  lastRunAt: number | null
  /** ms epoch of the last failed attempt, if the latest attempt failed. */
  lastFailedAt?: number | null
}

export function isRunDue({ now, schedule, lastRunAt, lastFailedAt }: DueInput): boolean {
  if (!schedule.enabled || lastRunAt === null) return false
  if (!Number.isInteger(schedule.day) || schedule.day < 0 || schedule.day > 6) return false
  if (!Number.isInteger(schedule.hour) || schedule.hour < 0 || schedule.hour > 23) return false
  if (lastFailedAt != null && now.getTime() - lastFailedAt < RETRY_AFTER_FAILURE_MS) return false
  return lastRunAt < latestSlot(now, schedule.day, schedule.hour).getTime()
}
