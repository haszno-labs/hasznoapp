export const daysBetween = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000)
