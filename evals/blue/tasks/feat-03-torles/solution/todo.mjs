export function createTodos() {
  let next = 1
  const items = []
  return {
    add: (text) => { items.push({ id: next, text }); return next++ },
    list: () => items.map((i) => ({ ...i })),
    remove: (id) => {
      const at = items.findIndex((i) => i.id === id)
      if (at < 0) return false
      items.splice(at, 1)
      return true
    },
  }
}
