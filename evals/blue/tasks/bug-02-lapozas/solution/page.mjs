// n: az oldal száma, 1-től
export const page = (list, n, size) => list.slice((n - 1) * size, n * size)
