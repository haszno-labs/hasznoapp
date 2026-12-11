#!/usr/bin/env node
// Usage: node scripts/set-rollout.mjs <percentage 1..100> <feed.yml> [more.yml ...]
// Rewrites the feeds in place with stagingPercentage (omitted at 100). Logic mirrors src/updater/rollout.ts.
import { readFileSync, writeFileSync } from 'node:fs'

const [pctArg, ...files] = process.argv.slice(2)
const pct = Number(pctArg)
if (!Number.isInteger(pct) || pct < 1 || pct > 100 || files.length === 0) {
  console.error('usage: set-rollout.mjs <1..100> <feed.yml>...')
  process.exit(2)
}
for (const f of files) {
  const text = readFileSync(f, 'utf8')
  const eol = text.includes('\r\n') ? '\r\n' : '\n'
  const kept = text.split(/\r?\n/).filter((l) => !/^stagingPercentage\s*:/.test(l))
  while (kept.length && kept[kept.length - 1] === '') kept.pop()
  if (pct < 100) kept.push(`stagingPercentage: ${pct}`)
  writeFileSync(f, kept.join(eol) + eol)
  console.log(`${f}: stagingPercentage ${pct < 100 ? pct : 'removed (100%)'}`)
}
