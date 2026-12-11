// Pure helpers for the „Újdonságok” card: a tiny SAFE markdown renderer for GitHub release notes.
// Idea adapted from stablyai/orca (MIT) nudges / feature tips. No electron import — testable under plain node.

export function escapeHtml(s: string): string {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string)
}

const URL_RE = /^https:\/\/[^\s"'<>()\\]+$/

/** Only https URLs without whitespace/quotes/brackets. Returns the URL or null. */
export function safeHttpsUrl(u: string): string | null {
  return URL_RE.test(u) && u.length < 2000 ? u : null
}

/** Allowed release-note images: https GitHub user-attachments or raw.githubusercontent.com. */
export function isAllowedImageUrl(u: string): boolean {
  const safe = safeHttpsUrl(u)
  if (!safe) return false
  try {
    const url = new URL(safe)
    if (url.protocol !== 'https:' || url.username || url.password) return false
    if (url.hostname === 'raw.githubusercontent.com') return true
    return url.hostname === 'github.com' && url.pathname.startsWith('/user-attachments/')
  } catch {
    return false
  }
}

function stripNoise(md: string): string {
  return md.replace(/<!--[\s\S]*?-->/g, '').replace(/\r\n?/g, '\n')
}

/** First allowed image in the body (markdown ![](url) or <img src="url">), else null. */
export function extractFirstImage(md: string): string | null {
  const body = stripNoise(md)
  const re = /!\[[^\]]*\]\(\s*(https:\/\/[^\s)]+)[^)]*\)|<img\b[^>]*?\bsrc=["'](https:\/\/[^"'\s>]+)["']/gi
  let m: RegExpExecArray | null
  while ((m = re.exec(body))) {
    const u = m[1] ?? m[2]
    if (u && isAllowedImageUrl(u)) return u
  }
  return null
}

/** Inline formatting on already-escaped text: `code`, **bold**, [text](https://url). */
function inline(escaped: string): string {
  let out = escaped.replace(/`([^`]+)`/g, '<code>$1</code>')
  out = out.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
  out = out.replace(/\[([^\]]+)\]\((https:\/\/[^\s)]+)\)/g, (_m, text: string, url: string) => {
    // url is already HTML-escaped (no raw quotes or angle brackets can be in it).
    const raw = url.replace(/&amp;/g, '&')
    if (!safeHttpsUrl(raw)) return text
    return `<a href="${url}" data-ext="1">${text}</a>`
  })
  // Bare https links.
  out = out.replace(/(^|[\s(])(https:\/\/[^\s<)"]+)/g, (m, pre: string, url: string) => {
    if (/^"/.test(url)) return m
    return m.includes('href=') ? m : `${pre}<a href="${url}" data-ext="1">${url}</a>`
  })
  return out
}

/**
 * Render a release body as safe HTML: headings (#..###), bullets (-, *), bold, inline code, https links, paragraphs.
 * Everything else — raw HTML, images, scripts — is escaped or dropped. Output contains only
 * h4/h5/h6, p, ul, li, strong, code, a[href=https][data-ext].
 */
export function renderMarkdown(md: string, maxChars = 6000): string {
  const lines = stripNoise(md).slice(0, maxChars).split('\n')
  const html: string[] = []
  let inList = false
  let para: string[] = []
  const flushPara = (): void => {
    if (para.length) html.push(`<p>${inline(escapeHtml(para.join(' ')))}</p>`)
    para = []
  }
  const closeList = (): void => {
    if (inList) html.push('</ul>')
    inList = false
  }
  for (const rawLine of lines) {
    // Drop image-only markdown lines; the first allowed image is rendered separately.
    const line = rawLine.replace(/!\[[^\]]*\]\([^)]*\)/g, '').trimEnd()
    if (!line.trim()) {
      flushPara()
      closeList()
      continue
    }
    const h = /^(#{1,6})\s+(.*)$/.exec(line)
    if (h) {
      flushPara()
      closeList()
      const level = Math.min(6, Math.max(4, h[1].length + 3))
      html.push(`<h${level}>${inline(escapeHtml(h[2]))}</h${level}>`)
      continue
    }
    const li = /^\s*[-*+]\s+(.*)$/.exec(line)
    if (li) {
      flushPara()
      if (!inList) html.push('<ul>')
      inList = true
      html.push(`<li>${inline(escapeHtml(li[1]))}</li>`)
      continue
    }
    closeList()
    para.push(line.trim())
  }
  flushPara()
  closeList()
  return html.join('')
}

/** Parse the GitHub release JSON; returns the body text or null. */
export function parseReleaseBody(json: unknown): string | null {
  if (!json || typeof json !== 'object') return null
  const body = (json as Record<string, unknown>).body
  return typeof body === 'string' && body.trim() ? body : null
}

/** Should the card be shown? Fresh installs (lastSeen '') only record the version. */
export function shouldShowWhatsNew(lastSeen: string, current: string): boolean {
  return lastSeen !== '' && lastSeen !== current
}

export function releaseApiUrl(version: string): string | null {
  if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(version)) return null
  return `https://api.github.com/repos/haszno-labs/hasznoapp/releases/tags/v${version}`
}
