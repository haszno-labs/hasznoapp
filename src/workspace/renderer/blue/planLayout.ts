// Where a plan's steps stand in its picture, and what of it is news; no React here.

export interface Cell { key: string; /** null: only a line passes here, so it never runs behind a node it has nothing to do with. */ step: number | null }
export interface Layout { columns: Cell[][]; /** Each a chain of cell keys, from the step waited for to the one that waits. */ links: string[][]; waits: number[][] }

/** A step's column is one after the last step it waits for. Only earlier steps count, so no wrong input can make a circle. */
export function layout(steps: readonly { after?: readonly number[] }[]): Layout {
  const waits = steps.map((s, i) => [...new Set(s.after ?? [])].filter((w) => Number.isInteger(w) && w >= 0 && w < i).sort((a, b) => a - b))
  const depth: number[] = []
  for (const w of waits) depth.push(w.reduce((most, j) => Math.max(most, depth[j] + 1), 0))
  const columns: Cell[][] = Array.from({ length: Math.max(0, ...depth.map((d) => d + 1)) }, () => [])
  const links: string[][] = []
  const from = new Map<string, string[]>()
  waits.forEach((list, i) => {
    columns[depth[i]].push({ key: `s${i}`, step: i })
    for (const w of list) {
      const chain = [`s${w}`]
      for (let c = depth[w] + 1; c < depth[i]; c++) {
        const key = `p${w}-${i}-${c}`
        columns[c].push({ key, step: null })
        chain.push(key)
      }
      chain.push(`s${i}`)
      for (let n = 1; n < chain.length; n++) from.set(chain[n], [...from.get(chain[n]) ?? [], chain[n - 1]])
      links.push(chain)
    }
  })
  // Each cell goes near what it comes from, so fewer lines cross.
  for (let c = 1; c < columns.length; c++) {
    const row = new Map(columns[c - 1].map((cell, r) => [cell.key, r]))
    const at = (cell: Cell): number => {
      const rows = (from.get(cell.key) ?? []).map((k) => row.get(k) ?? 0)
      return rows.reduce((a, b) => a + b, 0) / (rows.length || 1)
    }
    columns[c].sort((a, b) => at(a) - at(b))
  }
  return { columns, links, waits }
}

export interface News { /** Steps that have just started. */ lit: number[]; /** Steps that have just finished. */ drawn: number[] }

/** before null: the first look, where nothing is news unless the owner has just said yes to the plan. */
export function news(before: readonly string[] | null, now: readonly string[], fresh: boolean): News {
  if (!before && !fresh) return { lit: [], drawn: [] }
  const started = (s: string | undefined): boolean => s === 'working' || s === 'done'
  const all = now.map((_, i) => i)
  return {
    lit: all.filter((i) => started(now[i]) && !started(before?.[i])),
    drawn: all.filter((i) => now[i] === 'done' && before?.[i] !== 'done')
  }
}

let approvedAt = -Infinity
/** The owner said yes to a plan. */
export const approve = (now = Date.now()): void => { approvedAt = now }
/** True once, and only shortly after the yes: the picture that appears then is the new plan's. */
export function takeApproval(now = Date.now()): boolean {
  const fresh = now - approvedAt < 15_000
  approvedAt = -Infinity
  return fresh
}
