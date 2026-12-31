// n: az oldal száma, 1-től
export const page = (list, n, size) => list.slice(n * size, (n + 1) * size)
