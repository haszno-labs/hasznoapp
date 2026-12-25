/** Since when nobody used it, in words. */
export function ageOf(since: string, now: number): string {
  const m = Math.max(0, Math.floor((now - Date.parse(since)) / 60_000))
  return m < 60 ? `${m} perce nem használták` : m < 2880 ? `${Math.floor(m / 60)} órája nem használták` : `${Math.floor(m / 1440)} napja nem használták`
}
