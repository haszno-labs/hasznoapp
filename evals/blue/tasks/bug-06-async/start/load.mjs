export async function loadAll(ids, get) {
  const out = []
  ids.forEach(async (id) => out.push(await get(id)))
  return out
}
