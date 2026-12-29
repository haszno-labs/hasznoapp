export const GONE = '[elrejtve]'

/** The sign that a command goes on in the next line, to the first word there: also where the line end has become a space or stands
 *  as \n in code, and past the number, frame or sign of a difference before that line. It is no value itself; and a line that
 *  begins with an option or a name of its own is none either. But a key may end in "==" or begin with "-": an equals sign makes
 *  a name only behind a space or a quote, and a long word behind one dash is no option. */
export const NEXT = String.raw`(?:\\{1,8}\s+(?:(?:[│┃]|\d{1,6}[→\t]|[-+](?=[ \t]))\s*)?|\\{3,8}n\s*)(?!\s|--[A-Za-z]|-(?:[A-Za-z][^\s"'\\]{0,10})?(?:[\s"'\\]|$)|(?:bearer|basic|Bearer|Basic)\s|[\w-]{1,60}(?:\\{0,8}["'\x60]?:|\\{0,8}["'\x60]\s{0,3}[:=]{1,3}>?|\s{1,3}[:=]{1,3}>?)\s)`

/** A value that only names where the secret is kept: "$DB_PASSWORD". Strict, for a password may begin with that sign too. */
export const ELSEWHERE = /^\\{0,8}["']?\$(?:[A-Z0-9_]{0,60}(?:TOKEN|SECRET|PASSWORD|PASSWD|PASS|PWD|KEY)|\{[A-Z0-9_]{0,60}(?:TOKEN|SECRET|PASSWORD|PASSWD|PASS|PWD|KEY)\})\\{0,8}["']?[;,)]{0,3}$/

/** What is read from elsewhere under a name, with a value for when nothing is there: NAME = env("NAME", default="value"),
 *  NAME = process.env.NAME || "value". That value goes, before a rule takes the beginning of the call for the secret. */
export function hideFallback(name: string, flags: string): (t: string) => string {
  const quote = String.raw`\\{0,8}["'\x60]`, read = String.raw`(?:(?:await|new)\s)?(?:[\w$.!()[\]<>-]|\?\.|::){0,80}`, key = String.raw`${quote}[\w.:/-]{1,60}${quote}`
  const call = String.raw`${read}(?<=\()\s*${key}\s*,\s*(?:\{\s*)?(?:\w{1,20}\s*=\s*[\w.]{1,40}\s*,\s*){0,2}(?:\w{1,20}\s*[=:]\s*)?`
  const or = String.raw`(?:${read}(?:${key}[)\]]{1,3})?\s*(?:${NEXT})?(?:\|\||\?\?|\?:|(?<=(?:\)|["'\x60]\]|[.=]\s?\w{1,60})\s{1,3}|\\\s{1,40})or\b|(?<=["'\x60]\)\s?)\{|\bif\s[^\n"'\x60,;]{1,60}\selse\b|\?\s[\w$.()[\]]{1,60}\s*:)\s*(?:${NEXT})?(?!\s)){1,3}`
  const value = String.raw`(?!${quote}(?:utf-?8|hex|base64(?:url)?|ascii|latin1|binary)\\{0,8}["'\x60])(?:(\\+["'\x60])(?:(?!\2)[^\n])+|(["'\x60])(?:\\.|(?!\3)[^\n\\])+)`
  const all = new RegExp(String.raw`(${name}(?:${quote}\]?)?\s*(?:=>|:=|[:=])(?!=)\s*(?:${NEXT})?(?!\s)(?:[A-Za-z][\w<>[\]|. ]{0,30}=\s*(?!\s))?(?:${call}|${or}))${value}`, flags)
  return (t) => t.replace(all, (_all, before: string, escaped?: string, plain?: string) => `${before}${escaped ?? plain}${GONE}`)
}
