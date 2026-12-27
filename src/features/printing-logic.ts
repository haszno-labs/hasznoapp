// Pure helpers for direct label printing (no electron import, testable under plain node).

const LABEL_PATHS: RegExp[] = [
  // GET /api/fulfilment/orders/:orderId/label/download (api/src/fulfilment/routes.ts:496)
  /^\/api\/fulfilment\/orders\/\d+\/label\/download\/?$/,
  // GET /api/fulfilment/mock-label/:orderId (api/src/fulfilment/routes.ts:449) — the download route redirects here for mock labels
  /^\/api\/fulfilment\/mock-label\/\d+\/?$/,
  // GET /api/fulfilment/labels/download?orders=3,2,1 (api/src/fulfilment/label-batch-routes.ts): many labels in one file
  /^\/api\/fulfilment\/labels\/download\/?$/,
]

/** True when `url` is a haszno.com shipping-label route on the app origin. */
export function isLabelUrl(url: string, appOrigin: string): boolean {
  try {
    const u = new URL(url)
    if (u.origin !== new URL(appOrigin).origin) return false
    return LABEL_PATHS.some((re) => re.test(u.pathname))
  } catch {
    return false
  }
}

/** A download is a label when any URL in its redirect chain is a label route AND it is a PDF. Never every PDF. */
export function isLabelDownload(
  urlChain: readonly string[],
  mimeType: string,
  filename: string,
  appOrigin: string,
): boolean {
  const pdf = /^application\/pdf\b/i.test(mimeType.trim()) || /\.pdf$/i.test(filename)
  return pdf && urlChain.some((u) => isLabelUrl(u, appOrigin))
}

/** The server's error in place of the label: only a download that no page started (a notification's button) gets this far. */
export function isLabelError(urlChain: readonly string[], mimeType: string, appOrigin: string): boolean {
  return /^(application\/json|text\/html)\b/i.test(mimeType.trim()) && urlChain.some((u) => isLabelUrl(u, appOrigin))
}

/** `part`: so many of the pages did get to the printer before it failed. */
export function notPrinted(printer: string, part?: { done: number; of: number }): string {
  return part ? `Az első ${part.done} oldal kiment a nyomtatóra (${printer}), a többi ${part.of - part.done} nem. Megnyitottam a fájlt: azokat onnan nyomtasd ki.`
    : `A címke nyomtatása nem sikerült (${printer}), ezért megnyitottam.`
}

/** The labels on their way to the printer: a restart would cut them off. */
export function createPrintJobs() {
  let running = 0
  return {
    busy: (): boolean => running > 0,
    async during(work: () => Promise<void>): Promise<void> {
      running++
      try { await work() } finally { running-- }
    },
  }
}

/** Filesystem-safe PDF name (no path parts, no odd characters, always .pdf). */
export function safeLabelFilename(name: string, fallback = 'cimke'): string {
  const base = name.replace(/^.*[\\/]/, '').replace(/\.pdf$/i, '')
  let s = base
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^A-Za-z0-9._-]+/g, '_')
    .replace(/^[._-]+/, '')
    .slice(0, 80)
  if (!s) s = fallback
  return `${s}.pdf`
}

/** argv for /usr/bin/lp; `--` keeps a hostile file name from being read as an option. */
export function lpArgs(printer: string, file: string): string[] {
  return ['-d', printer, '--', file]
}

/** Printer must be one the system reported (names come from getPrintersAsync). */
export function isKnownPrinter(printer: string | null, known: readonly string[]): printer is string {
  return !!printer && known.includes(printer)
}
