/** Lower case without accents: "Árfutár" → "arfutar". */
export const fold = (s: string): string => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
