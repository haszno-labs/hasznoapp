import type { CodeScreen } from '../workspace/main/blue/control'
import { dim, fit, oneLine } from './text'

export function activityRows(s: CodeScreen, columns: number, now: number): string[] {
  const team = s.swarm?.workers ?? []
  const rows = team.map(w => {
    const seen = new Set([w.key])
    let parent = w.under
    while (parent && !seen.has(parent) && seen.size < 6) {
      seen.add(parent)
      parent = team.find(x => x.key === parent)?.under ?? null
    }
    const last = s.steps.filter(step => step.from === w.name).at(-1)?.at ?? w.since
    const quiet = w.state === 'working' && last && now - Date.parse(last) > 300000
    const used = w.context?.max ? Math.min(10, Math.max(0, Math.round(w.context.used / w.context.max * 10))) : null
    const bar = used === null ? '' : 'ctx ' + '█'.repeat(used) + '░'.repeat(10 - used) + ' '
    return fit('  '.repeat(seen.size - 1) + (parent || w.under ? '└ ' : '') + (quiet ? '⚠ 5+ perc jel nélkül · ' : '') + oneLine(w.name) + ' · ' + bar + oneLine(w.tool ?? w.state), columns)
  })
  const busy = s.agents.filter(a => a.project && a.state === 'working')
  for (const project of new Set(busy.map(a => a.project!))) {
    if (busy.filter(a => a.project === project).length > 1) rows.unshift(fit('⚠ Közös projekt, ellenőrizd az átfedést: ' + oneLine(project), columns))
  }
  return rows
}

export function workLine(s: CodeScreen, columns: number, now: number): string[] {
  const steps = s.steps.filter(step => step.state === 'working')
  if (!steps.length) return []
  const active = steps.reduce((a, b) => Date.parse(a.at) < Date.parse(b.at) ? a : b)
  const elapsed = Math.floor((now - Date.parse(active.at)) / 1000)
  return [dim(fit((elapsed >= 300 ? '⚠ Hosszú művelet · ' : '') + oneLine(active.from + ': ' + active.tool) + ' · ' + steps.length + ' fut', columns))]
}
