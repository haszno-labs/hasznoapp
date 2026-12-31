// A mérés összesítése: tiszta függvények, hogy kitalált eredményekkel is tesztelhetők legyenek.
const spread = (values) => {
  if (!values.length) return null
  const s = [...values].sort((a, b) => a - b)
  const mid = Math.floor(s.length / 2)
  return {
    mean: s.reduce((a, b) => a + b, 0) / s.length,
    median: s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2,
    min: s[0],
    max: s[s.length - 1],
  }
}
const sum = (list, f) => list.reduce((a, x) => a + f(x), 0)
// Hiányos tokenadatból nem adunk összeget: a kisebb szám jobbnak látszana.
const tokenSum = (list) => (list.every((r) => r.tokens != null) ? sum(list, (r) => r.tokens) : null)
const groups = (list, key) => [...new Set(list.map((r) => r[key]))].map((k) => [k, list.filter((r) => r[key] === k)])

export function buildReport(results, meta) {
  const runs = groups(results, 'run').map(([run, list]) => ({
    run,
    tasks: list.length,
    solved: list.filter((r) => r.solved).length,
    falseDone: list.filter((r) => r.falseDone).length,
    seconds: sum(list, (r) => r.seconds),
    tokens: tokenSum(list),
  }))
  // A szórást csak a teljes körökből számoljuk: egy félbemaradt kör nem hasonlítható.
  const full = runs.filter((r) => r.tasks === meta.taskCount)
  const tokens = full.map((r) => r.tokens)
  return {
    ...meta,
    complete: full.length === meta.runs,
    summary: {
      fullRuns: full.length,
      solved: spread(full.map((r) => r.solved)),
      falseDone: spread(full.map((r) => r.falseDone)),
      seconds: spread(full.map((r) => r.seconds)),
      tokens: tokens.includes(null) ? null : spread(tokens),
      tokensReported: results.filter((r) => r.tokens != null).length,
      calls: results.length,
    },
    runResults: runs,
    tasks: groups(results, 'task').map(([task, list]) => ({
      task,
      category: list[0].category,
      tries: list.length,
      solved: list.filter((r) => r.solved).length,
      falseDone: list.filter((r) => r.falseDone).length,
      timedOut: list.filter((r) => r.timedOut).length,
      seconds: spread(list.map((r) => r.seconds)),
      tokens: list.every((r) => r.tokens != null) ? spread(list.map((r) => r.tokens)) : null,
    })),
    results,
  }
}

const num = (n, digits = 1) => String(Number(n.toFixed(digits))).replace('.', ',')
const cell = (s, digits) => (s ? `${num(s.mean, digits)} (${num(s.min, digits)}–${num(s.max, digits)})` : 'nincs adat')

export function toMarkdown(report) {
  const s = report.summary
  const lines = [
    `# BLUE mérés: ${report.label}`,
    '',
    `- Indult: ${report.startedAt}`,
    `- Feladatkészlet: ${report.taskSet} (${report.taskCount} feladat)`,
    `- Teljes körök: ${s.fullRuns} / ${report.runs}${report.complete ? '' : ' — **FÉLBEMARADT**'}`,
    `- Időkorlát feladatonként: ${report.timeoutSeconds} mp`,
    '',
    '## Körönként (átlag, zárójelben a legkisebb és a legnagyobb)',
    '',
    '| Mutató | Érték |',
    '|---|---|',
    `| Elsőre megoldott | ${cell(s.solved)} / ${report.taskCount} |`,
    `| Hamis „kész” | ${cell(s.falseDone)} |`,
    `| Idő (mp) | ${cell(s.seconds)} |`,
    `| Token | ${cell(s.tokens, 0)} (${s.tokensReported} / ${s.calls} hívás jelentette) |`,
    '',
    '## Feladatonként',
    '',
    '| Feladat | Fajta | Megoldott | Hamis „kész” | Időtúllépés | Idő, mp: medián (min–max) |',
    '|---|---|---|---|---|---|',
    ...report.tasks.map((t) =>
      `| ${t.task} | ${t.category} | ${t.solved}/${t.tries} | ${t.falseDone} | ${t.timedOut} | ${num(t.seconds.median)} (${num(t.seconds.min)}–${num(t.seconds.max)}) |`),
    '',
  ]
  return lines.join('\n')
}
