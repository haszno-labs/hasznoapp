// The details of an ask as rows; no React here. The owner agrees to what is written there: nothing is left out and nothing is reworded.

export interface Detail { label: string; value: string }
/** was: the value of before, when the row is a change of one number; the labels stand as they came. */
export interface AskRow extends Detail { was?: Detail }

const OLD = /^(?:mostani|jelenlegi|eddigi|régi) (.+)$/i, NEW = /^új (.+)$/i
/** Nothing but one number and its unit, so that an arrow between two of them cannot say anything else. */
const NUMBER = /^\d[\d\s.,]*(Ft|HUF|EUR|€|%|db)?$/

/** „Mostani ár” and right after it „Új ár”, each only once, both a number of the same unit, become one row; anything less certain stays two. */
export function askRows(details: readonly Detail[]): AskRow[] {
  const rows: AskRow[] = []
  const once = (label: string): boolean => details.filter((d) => d.label.toLowerCase() === label.toLowerCase()).length === 1
  for (let i = 0; i < details.length; i++) {
    const was = details[i], now = details[i + 1]
    const what = OLD.exec(was.label)?.[1]
    const from = NUMBER.exec(was.value), to = now && NUMBER.exec(now.value)
    if (what && now && NEW.exec(now.label)?.[1].toLowerCase() === what.toLowerCase() && once(was.label) && once(now.label)
      && from && to && from[1] === to[1] && was.value !== now.value) {
      rows.push({ ...now, was })
      i++
    } else rows.push(was)
  }
  return rows
}
