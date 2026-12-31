export const loadAll = (ids, get) => Promise.all(ids.map((id) => get(id)))
