export function createCache({ ttlMs = Infinity, now = Date.now } = {}) {
  const map = new Map()
  return {
    set: (k, v) => void map.set(k, { v, at: now() }),
    get: (k) => {
      const hit = map.get(k)
      return hit && now() - hit.at < ttlMs ? hit.v : undefined
    },
  }
}
