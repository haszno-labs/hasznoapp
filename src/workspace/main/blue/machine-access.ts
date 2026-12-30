import type { BlueRun } from '../../types'

type Origin = Pick<BlueRun, 'shop' | 'store' | 'shopOnly' | 'ownWords' | 'survey' | 'scheduled' | 'phone' | 'fix' | 'strangers' | 'sawShopData'>

/** A phone start has shopOnly for draft rights. Its existing exception needs both
 * positive provenance and current consent. Never repair missing provenance by guessing. */
export function machineBlock(r: Origin, machine: boolean, looksOnly: boolean, same: boolean, lead: boolean): string | null {
  if (!same) return 'Megváltozott a kapcsolt fiók, ezért ebben a beszélgetésben nem irányíthatom a gépet.'
  if (r.scheduled) return 'Időzített feladatból nem irányíthatom a gépet.'
  if (r.survey) return 'Átnézés közben nem irányíthatom a gépet.'
  if (r.fix || (r.shopOnly !== false && !(r.shopOnly === true && r.phone && r.ownWords === true))) return 'Ez a feladat csak a boltra szól, indíts új beszélgetést a saját szavaiddal.'
  if (looksOnly) return 'A „Csak néz” szinten nem irányíthatom a gépet.'
  if (!machine) return 'Az „Egész gép” kapcsoló ki van kapcsolva a BLUE beállításaiban.'
  if (r.phone && !lead) return 'Ennél a telefonnál és fióknál a gépen be kell kapcsolnod a „Telefonról is irányíthatja a gépet” engedélyt.'
  // Existing webshop runs may coordinate agents under their usual approval rules.
  if (!r.shopOnly && (r.shop != null || r.store)) return null
  if (r.ownWords !== true) return r.strangers
    ? 'Más program is írt ebbe a beszélgetésbe, és a kezdő feladat eredete nem igazolható, ezért indíts új beszélgetést a saját szavaiddal.'
    : 'Nem igazolható, hogy te adtad a kezdő feladatot, ezért indíts új beszélgetést a saját szavaiddal.'
  if (!r.phone && r.sawShopData) return 'Ebben a beszélgetésben már olvastam bolti adatokat, ezért a gépi munkához indíts új beszélgetést.'
  return null
}
