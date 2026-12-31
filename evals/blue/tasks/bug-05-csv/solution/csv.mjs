export function parseLine(line) {
  const out = ['']
  let quoted = false
  for (const ch of line) {
    if (ch === '"') quoted = !quoted
    else if (ch === ',' && !quoted) out.push('')
    else out[out.length - 1] += ch
  }
  return out
}
