// What a page of own-page.ts says to the main process. Pure.

/** Before each line that is meant for the main process. */
export const SAY = 'haszno-own:'

export function readSaid(line: string): { name: string; value: unknown } | null {
  if (!line.startsWith(SAY)) return null
  try {
    const v: unknown = JSON.parse(line.slice(SAY.length))
    return Array.isArray(v) && typeof v[0] === 'string' ? { name: v[0], value: v[1] } : null
  } catch { return null }
}
