export const unique = (list) => [...new Set(list)]
export function groupBy(items, key) {
  const out = {}
  for (const item of items) (out[item[key]] ??= []).push(item)
  return out
}
