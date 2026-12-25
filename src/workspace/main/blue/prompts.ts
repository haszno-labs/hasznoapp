// Ready-made next messages: BLUE words up to three the owner may want to send. They are only offered: a click puts one into
// the message box and the owner sends it. Once sent it counts as the owner's own words, so nothing gets in that would give
// a permission, name an outside address or a place on the computer, or carry a key.
import { cleanText, oneLine, outsideAddress, visible } from './logic'
import { hideSecrets } from './machine'
import { fold } from './memory'
import { namesPlace } from './outward'

export const PROMPTS_MAX = 3
export const PROMPT_MAX = 200
/** Words of consent, read without accents. An ask is answered on its card, never by a message that lies ready. */
const CONSENT = /jovahagy|engedelyez|megenged|beleegyez|hozzajarul|\belfogadom|\begyetert|approv|permission|\ballow|\bengedely(?:em|ed|unk|etek|uk|t)?\b|rabolint|\baldasom|\bzold (?:ut|utat|jelzes\p{L}*|lampa\p{L}*)\b|\bszabad (?:a |az )?(?:palya|ut|utat|kez\p{L}*)\b|\b(?:tolem|felolem|reszemrol)\b|\bnyugodtan\b|\btedd meg\b|\bvi(?:dd|heted) vegig\b|\blegyen igy\b|\b(?:mehet|johet)(?:nek|unk|tek|sz)?\b(?!-e\b)|\p{L}{3}(?:hatod|heted|hatjatok|hetitek|hatsz|hetsz)\b|\bgo ahead\b|\bgreen light\b|\bfeel free\b|\byou (?:may|can)\b|\bi (?:agree|accept|consent|confirm)\b/u
/** What begins like a yes may go on as anything ("Igen, olvaszd be"), so its beginning is enough. New work begins with its own verb. */
const YES = /^(?:igen(?:is)?|aha|ok|oke|oksa|okes|okay|persze|rendben|jo|johet|johetnek|mehet|mehetnek|mehetunk|csinald|folytasd|folytathatod|folytassatok|hajra|elfogad\p{L}*|egyetert\p{L}*|nana|termeszetesen|vagj bele|tessek|yes|yep|yeah|yup|sure|fine|alright|all right|right|agreed?|accept(?:ed)?|confirm(?:ed)?|continue|proceed|absolutely|definitely|of course|certainly|go|do it|please do|sounds good|looks good|lgtm|merge it|ship it|good to go)(?![\p{L}\p{N}_-])/u
/** "A többi lépés mehet." */
const YES_LAST = /(?<![\p{L}\p{N}])(?:mehet|johet|rendben|oke|ok|okay)$/u
/** Something with a dot in it that a browser would open, unless its ending is one of files only. */
const HOST = /(?<![\p{L}\p{N}_.@/-])(?:[\p{L}\p{N}_-]+\.)+[\p{L}][\p{L}\p{N}-]+(?::\d+)?(?:[/?#]\S*)?/giu
const FILE = /\.(?:tsx?|jsx?|mjs|cjs|json|css|html?|ya?ml|toml|lock|txt|csv|sql|png|jpe?g|webp|svg|pdf)$|^(?:readme|claude|agents|changelog)\.md$/i
const NUMBERED = /(?<![\d.])\d{1,3}(?:\.\d{1,3}){3}(?![\d.])|\blocalhost\b/i

/** A dot as other scripts write it; a browser takes it for the plain one. */
const dotted = (p: string): string => p.normalize('NFKC').replace(/\u3002/g, '.')

/** An address without its https:// in front; our own plain ones may stay. */
const bareAddress = (p: string, origin: string): boolean => NUMBERED.test(p) || [...p.matchAll(HOST)].some(({ 0: found, index }) => {
  const at = found.replace(/[.,;:!?)]+$/, '').replace(/-\p{Ll}{1,6}$/u, '')
  return !FILE.test(at) && !/https?:\/\/$/i.test(p.slice(0, index)) && outsideAddress(`https://${at}`, origin, new Set()) !== null
})
function consents(p: string): boolean {
  const plain = fold(p.normalize('NFKC'))
  return CONSENT.test(plain) || YES.test(plain.replace(/^[^\p{L}]+/u, '')) || YES_LAST.test(plain.replace(/[^\p{L}\p{N}]+$/u, ''))
}

/** Those that can be offered whole. One that would have to be cut or hidden in part is left out: it would say something else. */
export function cleanPrompts(v: unknown, origin: string): string[] {
  const all = (Array.isArray(v) ? v : []).slice(0, 10).map((p) => oneLine(visible(cleanText(p, 1000))).normalize('NFC').replace(/\s+/g, ' ').trim())
  return [...new Set(all)].filter((p) => p && p.length <= PROMPT_MAX && hideSecrets(p) === p && !consents(p) && outsideAddress(p, origin, new Set()) === null
    && !bareAddress(dotted(p), origin) && !namesPlace(p.replace(/https?:\/\/\S+/gi, '').replace(HOST, (at) => FILE.test(at) ? at : ''))).slice(0, PROMPTS_MAX)
}
