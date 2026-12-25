// What looks like a key or a password in a conversation that leaves for the phone. Stricter than hideSecrets() (machine.ts),
// which also decides what the owner is shown before a yes: here a word too many costs nothing, one too few is out.
// No pattern may begin with an open repetition: this runs on other people's text in the app's main process.
const GONE = '[elrejtve]'

const Q = String.raw`\\*["'\x60]`
/** Behind a name: an equals sign, a colon and the like, the quote, bracket or Markdown that ends the name, a type, YAML's sign for a text on the next line. */
const SIGN = String.raw`(?:${Q})?\s*\]?\*{0,2}\s*(?:=>|={1,3}|:=?|\|{1,2}|\?\?)\s*\*{0,2}\s*(?:[|>][+-]?[ \t]*\n\s*|[A-Za-z][\w<>[\]]{0,30}\s?=\s*(?=["'\x60]))?`
/** The same, or the next argument of a call: define('NAME', 'value'), env("NAME", default="value"), getenv("NAME") or "value". */
const IS = String.raw`(?:${SIGN}|${Q}\s*,\s*(?:default\s*=\s*)?|${Q}\s*\)\s*(?:or|\|\||\?\?|\?:)\s*)`
/** A value: in quotes to their end, also as JSON inside JSON; else to the next space. The quote before it stays. */
const VALUE = String.raw`(?:(\\+["'\x60])(?:(?!\N)[^\n])*|(["'\x60])(?:\\.|(?!\M)[^\n\\])*|\[(?!elrejtve)[^\]\n]*|[^\s"'\x60\\]\S*)`
/** The name (group 1), then the value. */
const behind = (name: string, flags: string): [RegExp, number] => [new RegExp(`(${name})${VALUE.replace('\\N', '\\2').replace('\\M', '\\3')}`, flags), 2]
const KEYED = String.raw`(?:api|app|access|secret|private|encryption|encrypt|signing|sign|master|auth|session|service|client|account|deploy|license|webhook|shared|admin|secret access)[ _-]?(?:keys?|kulcs\w{0,3})(?:[_-]?id)?`
const NAMES = String.raw`(?:(?:secret|passw(?:or)?d|jelsz[óoa]|titkos kulcs)[\w-]{0,30}|(?:passphrase|passcode|pwd|credentials?|token(?:[_-]?(?:v\d|value|hash|key))?|${KEYED})[_-]?\d{0,4})`
/** `pass` alone also stands in the count of tests, and in other words. */
const PASS = String.raw`(?:(?<![A-Za-z])pass|(?<=[a-z\d])Pass|(?<![A-Z])PASS)\d{0,4}`

const NAMED = String.raw`(?:${NAMES}|[A-Z\d]_(?:KEYS?|SALT|PIN|CREDS)|_pass)`

const RULES: [RegExp, number][] = [
  // The name in one field, the value in the next: Kubernetes, .NET.
  behind(String.raw`\b(?:name|key)(?:${Q})?\s*[:=]\s*(?:${Q})?[\w.:-]{0,60}?${NAMED}(?:${Q})?\s*,?\s*(?:${Q})?value(?:${Q})?\s*[:=]\s*`, 'gi'),
  behind(NAMES + IS, 'gi'),
  behind(`${PASS}${IS}(?!\\d{1,4}[,;)]?(?:\\s|$))`, 'g'),
  behind(String.raw`[A-Z\d]_(?:KEYS?|SALT|PIN|OTP|CREDS)\d{0,4}${IS}`, 'g'),
  behind(String.raw`--?(?:\w{1,20}-){0,3}(?:${NAMES}|pass|auth)(?:=|\s+)(?!-)`, 'gi'),
  behind(String.raw`\$\w{0,20}pass\d?${SIGN}`, 'gi'),
  behind(String.raw`(?<![A-Za-z\d])_auth${SIGN}`, 'g'),
  behind(String.raw`["']auth["']\s*:\s*(?=["'])`, 'g'),
  // SQL, and a Dockerfile.
  behind(String.raw`\b(?:identified\s{1,9}by|password)\s{1,9}(?=["'])`, 'gi'),
  behind(String.raw`\bENV\s{1,9}\w{0,40}?${NAMED}\s{1,9}`, 'gi'),
  // Programs whose -p or -a is a password.
  behind(String.raw`\b(?:sshpass|mysql\w{0,10}|mariadb\w{0,10}|mongo\w{0,10}|(?:docker|podman|helm registry) login|7z\w?|zip|unzip)\b[^\n|;&]{0,300}?\s-[pP]\s*`, 'g'),
  behind(String.raw`\bredis-cli\b[^\n|;&]{0,300}?\s-a\s*`, 'g'),
  behind(String.raw`\blogin\s{1,20}\S{1,200}\s{1,20}password\s{1,20}`, 'g')
]
const put = (rule: [RegExp, number]) => (t: string): string => t.replace(rule[0], (_all, name: string, escaped?: string, quote?: string) => `${name}${escaped ?? quote ?? ''}${GONE}`)

const mixed = (w: string): boolean => /\d/.test(w) && /[a-z]/.test(w) && /[A-Z]/.test(w)

/** A field whose value is nobody's business, whatever it looks like. */
export const secretName = (name: string): boolean => new RegExp(`(?:${NAMES}|cookie|authorization)$`, 'i').test(name) || new RegExp(`${PASS}$`).test(name)

export function hideMore(text: string): string {
  // The key of several lines first: a rule for one line would take its beginning, and leave the rest without a sign.
  let t = text.replace(/-----BEGIN [^-\n]{0,60}PRIVATE KEY[^-\n]{0,20}-----[^]*?(?:-----END [^-\n]{0,80}-----|$)/g, GONE)
    // Headers whose whole line is a secret.
    .replace(/((?:cookie|authorization)\\*["'`]?\s*[:=]\s*\\*["'`]?)[^\n"'`\\]+/gi, `$1${GONE}`)
  for (const rule of RULES) t = put(rule)(t)
  return t
    .replace(/(\s(?:-\w{0,6}u|--user|--proxy-user)(?:=|\s*)(?:(["'])[^\s:"']{1,200}:)[^\n]*?)\2/g, (_all, given: string, quote: string) => `${given.slice(0, given.indexOf(':') + 1)}${GONE}${quote}`)
    .replace(/(\s(?:-\w{0,6}u|--user|--proxy-user)(?:=|\s*)[^\s:"']{1,200}:)[^\s"']+/g, `$1${GONE}`)
    .replace(/(:\/\/[^\s:@/"'`]{0,200}:)[^\s@"'`]{1,300}@/g, `$1${GONE}@`)
    .replace(/(hooks\.slack\.com\/(?:services|workflows|triggers)\/|discord(?:app)?\.com\/api\/webhooks\/|api\.telegram\.org\/(?:file\/)?bot)[^\s"'`)]+/gi, `$1${GONE}`)
    .replace(/(<[^<>\s]{0,40}(?:password|passwd|secret|token|key|pass)(?:\s[^<>\n]{0,100})?>)[^<\n]+/gi, `$1${GONE}`)
    // Keys that say themselves what they are, also short ones.
    .replace(/(?<![A-Za-z\d])(?:(?:sk|pk|rk)_(?:live|test)_\w+|gh[opsur]_\w{10,}|github_pat_\w+|glpat-[\w-]+|xox[a-z]-[\w-]+|xapp-[\w-]+|A[KS]IA[A-Z\d]{12,}|AIza[\w-]{20,}|npm_\w{20,}|whsec_[\w+/=]+|re_\w{16,}|SG\.[\w-]{10,}\.[\w-]+|sk-[\w-]{16,}|hf_\w{16,}|dop_v1_\w{16,}|eyJ[\w-]{8,2000}\.[\w-]+(?:\.[\w-]*)?)/g, GONE)
    // Base64, also a line out of the middle of a key.
    .replace(/(?<![A-Za-z\d+/=])[A-Za-z\d+/]{40,}={0,2}/g, (w) => mixed(w) ? GONE : w)
}

/** Whose computer it is stands in paths, also in those short() (far.ts) leaves whole: behind a flag, in quoted code, on Windows. */
export const homeless = (t: string): string => t.replace(/(?:\/(?:home|Users)|[A-Za-z]:\\+Users)[/\\]+[^\s/\\"'`:<>()]+/g, '~')
