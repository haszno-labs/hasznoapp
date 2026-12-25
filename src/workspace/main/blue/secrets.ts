// Of its own, importing nothing: logic.ts needs it by way of tries.ts, and machine.ts needs logic.ts while it loads.

/** Keys and passwords in a panel are nobody's business; BLUE also reads web pages that would like to have them. */
export const hideSecrets = (t: string): string => t
  .replace(/\b((?:[\w-]*(?:token|secret|password|passwd|jelszó|api[_-]?key))["']?\s*[:=]\s*)\S+/gi, '$1[elrejtve]')
  .replace(/-----BEGIN [^-]*PRIVATE KEY-----[^]*?(?:-----END [^-]*-----|$)/g, '[elrejtve]')
  .replace(/\b([a-z][a-z0-9+.-]*:\/\/)[^\s/@]+@/gi, '$1[elrejtve]@')
  .replace(/\b((?:Bearer|Basic)\s+)\S+/gi, '$1[elrejtve]')
  // The commit a merge is tied to is no key, and the owner has to see which one it is.
  .replace(/(--match-head-commit(?:=|\s+))?\b((?=[\w-]*\d)(?=[\w-]*[A-Za-z])[\w-]{32,})\b/g, (all, flag: string | undefined, word: string) => flag && /^[0-9a-f]{40}$/.test(word) ? all : `${flag ?? ''}[elrejtve]`)
