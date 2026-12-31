export function createCache() {
  const map = new Map()
  return { set: (k, v) => void map.set(k, v), get: (k) => map.get(k) }
}
