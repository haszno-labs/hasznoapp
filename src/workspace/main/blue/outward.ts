// What a name may tell when it leaves the computer. The title of a panel is often what its shell writes there: the user, the
// computer and the folder. Such a one goes nowhere; whoever shows it uses the program's name instead.
import { cleanText, oneLine, visible } from './logic'
import { hideSecrets } from './machine'

/** An e-mail address or user@computer; the home folder; a path from the root, of Windows, or of three parts and more. */
const PLACE = new RegExp([
  '[\\p{L}\\p{N}._+-]@[\\p{L}\\p{N}]', '(?:^|[^\\p{L}\\p{N}])~(?:[\\p{L}\\p{N}._-]*[\\\\/]|$)', '(?:^|[^\\p{L}\\p{N}._-])\\.{0,2}/[^\\s/]+/',
  '(?<![\\p{L}\\p{N}])[a-z]:[\\\\/]', '\\\\\\\\[\\p{L}\\p{N}]', '[^\\s/]+/[^\\s/]+/[^\\s/]'
].join('|'), 'iu')
/** Whether a text names a place on the computer or somebody's address. Judged in its plain form: look-alike signs count. */
export const namesPlace = (text: string): boolean => PLACE.test(text.normalize('NFKC'))

/** A name as it may go out, or null. Judged whole, before it is cut. */
export function outwardName(name: string | null | undefined, max: number): string | null {
  const whole = oneLine(visible(cleanText(name ?? '', 2000)))
  return namesPlace(whole) ? null : hideSecrets(whole).slice(0, max).replace(/[\ud800-\udbff]$/, '').trim() || null
}
/** An account named by its e-mail address goes without the address. */
export const accountName = (account: string | null | undefined): string | null => outwardName(account?.split('@')[0], 80)
/** A line of a screen: a path keeps only its last part, an address goes. '' when it still names a place. */
export function withoutPlaces(line: string): string {
  const text = line.replace(/[^\s"'`()<>]+/g, (word) => {
    if (!namesPlace(word) || /^https?:\/\//i.test(word)) return word
    return /@/.test(word.normalize('NFKC')) ? '…' : `…/${word.replace(/[\\/]+$/, '').split(/[\\/]/).at(-1)!.replace(/^~/, '')}`
  })
  return namesPlace(text.replace(/https?:\/\/\S+/gi, '')) ? '' : text
}
