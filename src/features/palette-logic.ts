// Pure helpers of the command palette (no electron import, so node:test can load them).
// Idea adapted from stablyai/orca (MIT) — src/renderer/src/components/cmd-j.
import type { AppContext } from './context'

export interface PaletteAction {
  id: string
  title: string
  subtitle?: string
  keywords: string[]
  run(ctx: AppContext): void
}

/** What the overlay renders — no functions cross the IPC boundary. */
export interface PaletteItem {
  id: string
  title: string
  subtitle?: string
}

/** Lower-case and strip accents (á→a, ő→o, ű→u, …) so "iranyitopult" finds "Irányítópult". */
export function normalize(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
}

/** Score of one query token against one (already normalized) text; 0 = no match. */
export function scoreToken(token: string, text: string): number {
  if (!token || !text) return 0
  if (text === token) return 120
  const idx = text.indexOf(token)
  if (idx === 0) return 100
  if (idx > 0) {
    const wordStart = /[\s/\-_.()]/.test(text[idx - 1])
    return wordStart ? 80 : 50
  }
  // Subsequence ("ujra" ~ "ÚJratöltés"): letters in order, consecutive runs score higher.
  let ti = 0
  let run = 0
  let best = 0
  let score = 0
  for (let i = 0; i < text.length && ti < token.length; i++) {
    if (text[i] === token[ti]) {
      ti++
      run++
      best = Math.max(best, run)
      score += run
    } else run = 0
  }
  if (ti < token.length) return 0
  return Math.min(40, 5 + score + best)
}

/** Total score of an action for a query (every whitespace-separated token must match somewhere); 0 = hide. */
export function scoreAction(query: string, a: PaletteAction): number {
  const tokens = normalize(query).split(/\s+/).filter(Boolean)
  if (tokens.length === 0) return 1
  const title = normalize(a.title)
  const subtitle = normalize(a.subtitle ?? '')
  const keywords = a.keywords.map(normalize)
  let total = 0
  for (const tok of tokens) {
    let best = scoreToken(tok, title) * 1.5
    best = Math.max(best, scoreToken(tok, subtitle))
    for (const k of keywords) best = Math.max(best, scoreToken(tok, k) * 1.1)
    if (best === 0) return 0
    total += best
  }
  return total
}

/** Filter + sort. Empty query keeps the original order; ties keep the original order too. */
export function filterActions(query: string, actions: PaletteAction[]): PaletteAction[] {
  if (!normalize(query).trim()) return actions.slice()
  return actions
    .map((a, i) => ({ a, i, s: scoreAction(query, a) }))
    .filter((x) => x.s > 0)
    .sort((x, y) => y.s - x.s || x.i - y.i)
    .map((x) => x.a)
}

export function toItem(a: PaletteAction): PaletteItem {
  return { id: a.id, title: a.title, subtitle: a.subtitle }
}

/** Main /app pages (route + Hungarian title from arfutar web/src/lib/nav-items.ts). */
export const NAV_PAGES: Array<{ path: string; title: string; keywords: string[] }> = [
  { path: '/app', title: 'Irányítópult', keywords: ['dashboard', 'kezdolap', 'fooldal'] },
  { path: '/app/modulok', title: 'Modulok', keywords: [] },
  { path: '/app/akademia', title: 'Haszno Akadémia', keywords: ['tanulas', 'oktatas'] },
  { path: '/app/webshop', title: 'Webshop', keywords: ['bolt', 'shop'] },
  { path: '/app/webshop/editor', title: 'Webshop – AI szerkesztő', keywords: ['editor'] },
  { path: '/app/webshop/admin', title: 'Webshop – Admin', keywords: [] },
  { path: '/app/webshop/statisztika', title: 'Webshop – Statisztika', keywords: [] },
  { path: '/app/foglalas', title: 'Időpontfoglalás', keywords: ['foglalas'] },
  { path: '/app/foglalas/ai-szerkeszto', title: 'Foglalás – AI szerkesztő', keywords: [] },
  { path: '/app/foglalas/naptar', title: 'Foglalás – Naptár', keywords: ['calendar'] },
  { path: '/app/foglalas/szolgaltatasok', title: 'Foglalás – Szolgáltatások', keywords: [] },
  { path: '/app/foglalas/munkatarsak', title: 'Foglalás – Munkatársak', keywords: [] },
  { path: '/app/foglalas/nyitvatartas', title: 'Foglalás – Nyitvatartás', keywords: [] },
  { path: '/app/foglalas/jovahagyasok', title: 'Foglalás – Jóváhagyások', keywords: [] },
  { path: '/app/foglalas/varolista', title: 'Foglalás – Várólista', keywords: [] },
  { path: '/app/foglalas/szabadsagok', title: 'Foglalás – Szabadságok', keywords: [] },
  { path: '/app/foglalas/beallitasok', title: 'Foglalás – Beállítások', keywords: [] },
  { path: '/app/foglalas/urlapok', title: 'Foglalás – Űrlapok', keywords: [] },
  { path: '/app/fitness', title: 'Edzőterem', keywords: ['fitness'] },
  { path: '/app/fitness/berletek', title: 'Edzőterem – Bérletek', keywords: [] },
  { path: '/app/fitness/tagok', title: 'Edzőterem – Tagok', keywords: [] },
  { path: '/app/fitness/belepes', title: 'Edzőterem – Beléptetés', keywords: [] },
  { path: '/app/etterem', title: 'Étterem / büfé', keywords: ['etterem', 'bufe'] },
  { path: '/app/etterem/ai-szerkeszto', title: 'Étterem – AI szerkesztő', keywords: [] },
  { path: '/app/etterem/etlap', title: 'Étterem – Étlap', keywords: ['menu'] },
  { path: '/app/etterem/asztalok', title: 'Étterem – Asztalok és QR', keywords: [] },
  { path: '/app/etterem/konyha', title: 'Étterem – Konyha', keywords: [] },
  { path: '/app/etterem/vendegek', title: 'Étterem – Vendégek', keywords: [] },
  { path: '/app/etterem/kuponok', title: 'Étterem – Kuponok', keywords: [] },
  { path: '/app/etterem/bevetel', title: 'Étterem – Bevétel', keywords: [] },
  { path: '/app/etterem/beallitasok', title: 'Étterem – Beállítások', keywords: [] },
  { path: '/app/etterem/urlapok', title: 'Étterem – Űrlapok', keywords: [] },
  { path: '/app/restaurant/admin', title: 'Munchi admin', keywords: [] },
  { path: '/app/termekek', title: 'Termékek és árazás', keywords: ['products', 'arazas'] },
  { path: '/app/katalogus', title: 'Katalógus', keywords: [] },
  { path: '/app/import-lista', title: 'Import lista', keywords: [] },
  { path: '/app/otletek', title: 'Termékötletek', keywords: [] },
  { path: '/app/mi-porg-ma', title: 'Mi pörög ma', keywords: ['trend'] },
  { path: '/app/feedek', title: 'Feedek', keywords: ['feed'] },
  { path: '/app/epr', title: 'EPR / Termékdíj', keywords: [] },
  { path: '/app/seo-ellenorzes', title: 'SEO-ellenőrzés', keywords: ['seo'] },
  { path: '/app/automatikak', title: 'Automatikák', keywords: [] },
  { path: '/app/arres', title: 'Árrés-beállítás', keywords: ['margin'] },
  { path: '/app/jovahagyas', title: 'Jóváhagyás', keywords: [] },
  { path: '/app/futasnaplo', title: 'Futásnapló', keywords: ['log'] },
  { path: '/app/akciok', title: 'Időzített akciók', keywords: ['akcio'] },
  { path: '/app/rendelesek', title: 'Rendelések', keywords: ['orders'] },
  { path: '/app/visszaruk', title: 'Visszáruk', keywords: [] },
  { path: '/app/garancia-ugyek', title: 'Garancia-ügyek', keywords: [] },
  { path: '/app/utanvet-egyeztetes', title: 'Utánvét-egyeztetés', keywords: [] },
  { path: '/app/konyvelo-export', title: 'Könyvelőprogram-export', keywords: ['szamlazas'] },
  { path: '/app/analitika', title: 'Analitika', keywords: ['analytics'] },
  { path: '/app/boltelemzes', title: 'Boltelemzés', keywords: [] },
  { path: '/app/kuponok', title: 'Kuponok és hűségprogram', keywords: [] },
  { path: '/app/kosarelhagyas', title: 'Kosárelhagyás', keywords: [] },
  { path: '/app/ertekelesek', title: 'Értékelések', keywords: [] },
  { path: '/app/jelentes', title: 'Jelentések', keywords: ['report'] },
  { path: '/app/hirdetesi-meterules', title: 'Hirdetési megtérülés', keywords: ['roas'] },
  { path: '/app/bekotesek', title: 'Bekötések', keywords: ['integraciok'] },
  { path: '/app/marketplace', title: 'Marketplace-ek', keywords: [] },
  { path: '/app/shop-partner', title: 'Viszonteladás', keywords: [] },
  { path: '/app/fejlesztoknek', title: 'Fejlesztőknek (API)', keywords: ['developer'] },
  { path: '/app/api', title: 'API', keywords: [] },
  { path: '/app/elonezetek', title: 'Előnézetek', keywords: [] },
  { path: '/app/halozat', title: 'Dropshipping-hálózat', keywords: ['dropshipping'] },
  { path: '/app/partnerek', title: 'Partnerek böngészése', keywords: [] },
  { path: '/app/kapcsolatok', title: 'Kapcsolatok', keywords: [] },
  { path: '/app/utvonal', title: 'Partnerek – rendelési útvonalak', keywords: ['beszallito'] },
  { path: '/app/csoportos-rendeles', title: 'Közös vásárlás', keywords: [] },
  { path: '/app/partner-minosites', title: 'Partner-minősítés', keywords: [] },
  { path: '/app/projektek', title: 'Projektek', keywords: [] },
  { path: '/app/kod-repok', title: 'Kód-repók', keywords: [] },
  { path: '/app/dijak', title: 'Díjak és csomag', keywords: ['elofizetes', 'csomag'] },
  { path: '/app/uzenetek', title: 'Üzenetek', keywords: ['chat'] },
  { path: '/app/ajanlas', title: 'Ajánld a Hasznót', keywords: ['meghivo', 'referral'] },
  { path: '/app/beallitasok', title: 'Beállítások', keywords: ['fiok', 'settings'] }
]

export function navActions(): PaletteAction[] {
  return NAV_PAGES.map((p) => ({
    id: `nav:${p.path}`,
    title: p.title,
    subtitle: p.path,
    keywords: ['ugras', 'megnyitas', ...p.keywords],
    run: (ctx) => ctx.navigate(ctx.appOrigin + p.path)
  }))
}

/** Electron zoom level step: factor = 1.2 ** level. */
export function nextZoomLevel(current: number, dir: 1 | -1 | 0): number {
  if (dir === 0) return 0
  return Math.max(-3, Math.min(5, Math.round((current + dir * 0.5) * 2) / 2))
}
