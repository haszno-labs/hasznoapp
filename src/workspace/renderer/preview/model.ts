import type { PickedElement } from '../../types'

const LOCAL = ['localhost', '127.0.0.1', '[::1]']

/** "5173", "localhost:5173/x" or a full address of this computer; null for everything else. */
export function normalizeLocalUrl(text: string): string | null {
  const t = text.trim()
  if (!t) return null
  let url: URL
  try { url = new URL(/^\d{1,5}$/.test(t) ? `http://localhost:${t}` : /^[a-z][a-z0-9+.-]*:\/\//i.test(t) ? t : `http://${t}`) } catch { return null }
  if (url.hostname === '0.0.0.0') url.hostname = 'localhost'
  return /^https?:$/.test(url.protocol) && LOCAL.includes(url.hostname) && !url.username && !url.password ? url.href : null
}

/** Dev server addresses in terminal output, newest first. */
export function findLocalUrls(output: string): string[] {
  // Colour codes sit in the middle of the address: Vite prints the port in bold.
  const plain = output.replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g, '').replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, '')
  const found = (plain.match(/https?:\/\/[^\s<>"'`\x00-\x1f]+/g) ?? []).map((u) => normalizeLocalUrl(u.replace(/[.,;:)\]]+$/, '')))
  return [...new Set(found.reverse().filter((u) => u !== null))]
}

const oneLine = (s: string, max: number): string => s.replace(/[\s\u0000-\u001f\u007f-\u009f]+/g, ' ').trim().slice(0, max)

/** One line for the agent. The quoted parts come from the page, so they can hold no line break or control code. */
export function pickMessage(picked: PickedElement, wish: string): string {
  return `Módosítsd az oldalon ezt az elemet: ${oneLine(wish, 2000)}. Elem: ${oneLine(picked.tag, 40)}, CSS: ${oneLine(picked.selector, 500)}, felirata: "${oneLine(picked.text, 120).replaceAll('"', "'")}", oldal: ${oneLine(picked.url, 500)}`
}
