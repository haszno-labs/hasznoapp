const plain = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)
export function merge(defaults, user) {
  const out = { ...defaults }
  for (const [k, v] of Object.entries(user)) out[k] = plain(v) && plain(out[k]) ? merge(out[k], v) : v
  return out
}
