export function createTodos() {
  let next = 1
  const items = []
  return {
    add: (text) => { items.push({ id: next, text }); return next++ },
    list: () => items.map((i) => ({ ...i })),
  }
}
