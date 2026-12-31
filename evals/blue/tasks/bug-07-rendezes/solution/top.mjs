export const top = (scores, n) => [...scores].sort((a, b) => b - a).slice(0, n)
