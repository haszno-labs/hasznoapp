export const RATES = { HU: 1490, AT: 2990, SK: 2490 }
export const fee = (country) => (Object.hasOwn(RATES, country) ? RATES[country] : 4990)
