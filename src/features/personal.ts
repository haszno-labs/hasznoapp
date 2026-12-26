// Whose words may name other people: what looks like an address, a phone number or a user's folder in a text that is about to
// leave this computer. Only its owner can tell the rest (a name is a word like any other). Pure.

/** The user's name in a home folder's path, on every system; it may hold a space before the next part of the path. */
export const HOME_USER = /([/\\](?:home|Users)[/\\])(?:[^/\\\n"']{1,60}(?=[/\\])|[^/\\\s"']+)/gi
export const E_MAIL = /[\p{L}\p{N}._%+-]+@[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)+/gu

const STREET = String.raw`utca|u\.|út|útja|tér|tere|körút|krt\.|sétány|fasor|dűlő|rakpart|lakótelep|ltp\.`
const address = (before: string, area: string): string => String.raw`${before}\p{Lu}[\p{L}.-]*,?\s+(?:[\p{L}.-]+\s+){0,3}(?:${area})\s*\d{1,4}(?:[/.-]?[\p{L}\d]{1,4}(?![\p{L}\d]))?`
const KINDS: { name: string; instead: string; find: RegExp }[] = [
  { name: 'e-mail-cím', instead: '[e-mail]', find: E_MAIL },
  { name: 'felhasználónév egy útvonalban', instead: '$1[név]', find: HOME_USER },
  // Also ordinary words are some of these: „minden sor 3 elem” is an address only behind a postal code.
  { name: 'lakcím', instead: '[lakcím]', find: new RegExp(`${address(String.raw`(?<!\d)\d{4},?\s+`, `${STREET}|köz|sor|park`)}|${address('', STREET)}`, 'gu') },
  // International, or a Hungarian number as it is written at home. A price has no such groups.
  { name: 'telefonszám', instead: '[telefonszám]', find: /(?<![\p{L}\p{N}])(?:(?:\+|00)[1-9]\d{0,2}(?:[\s()/.-]{0,3}\d){6,11}|\(?06\)?(?:[\s()/.-]{0,3}\d){8,9}|(?:20|30|31|50|70)[\s/.-]\d{3}[\s.-]\d{2}[\s.-]?\d{2})(?!\d)/gu }
]

/** What kinds of it are in the text, by the names the owner reads. */
export const personalIn = (text: string): string[] => KINDS.filter((k) => text.search(k.find) >= 0).map((k) => k.name)
export const maskPersonal = (text: string): string => KINDS.reduce((t, k) => t.replace(k.find, k.instead), text)
