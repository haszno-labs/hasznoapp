// BLUE's team: every member is the same robot, told apart by the colour behind it. The places go in the order of the phone's
// outfits (haszno: web/src/lib/blue-nicknames.ts), so the same name gets the same place on both. Data and rules only, no React here.

/** Calm and light, so that the dark robot stands out on them in both themes. */
export const BACKGROUNDS = [
  /* postman */ '#bbf7d0', /* detective */ '#e7d3ac', /* support */ '#fed7aa', /* shopkeeper */ '#99f6e4', /* writer */ '#fbcfe8',
  /* builder */ '#fef08a', /* painter */ '#d6dde6', /* wizard */ '#ddd6fe', /* party */ '#f5b8f5', /* courier */ '#bae6fd', /* host */ '#fecaca'
] as const

/** What each wears (its place in BACKGROUNDS), in the order of the names: what the name gives, or the next one that nobody before it has. */
export function clothesOf(names: readonly string[]): number[] {
  const taken = new Set<number>()
  return names.map((name) => {
    const from = [...name].reduce((sum, char) => (sum * 31 + char.codePointAt(0)!) % 9973, 7) % BACKGROUNDS.length
    const at = BACKGROUNDS.map((_, i) => (from + i) % BACKGROUNDS.length).find((i) => !taken.has(i)) ?? from
    taken.add(at)
    return at
  })
}
