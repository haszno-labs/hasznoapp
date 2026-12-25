// Pictures and text files the owner attaches in BLUE's side chat. The panel prepares them (a picture is redrawn smaller);
// here is only the check of what arrives from it.
import type { AgentFile } from './types'

const FILES_MAX = 5
const TEXT_MAX = 200_000
const DATA_MAX = 6_000_000

/** null = not something the panel makes. */
export function parseFiles(value: unknown): AgentFile[] | null {
  if (value === undefined) return []
  if (!Array.isArray(value) || value.length > FILES_MAX) return null
  const files: AgentFile[] = []
  for (const item of value as Record<string, unknown>[]) {
    if (!item || typeof item !== 'object' || typeof item.name !== 'string') return null
    // Whole characters only: half of an emoji could not be sent.
    const name = Array.from(item.name.replace(/[\s/\\[\]]+/g, ' ').replace(/\p{Cs}/gu, '').trim()).slice(0, 100).join('') || 'fájl'
    const { mime, data, text } = item
    if (typeof text === 'string' && text.length <= TEXT_MAX) files.push({ name, text })
    else if (mime === 'image/jpeg' && typeof data === 'string' && data.length <= DATA_MAX && /^[A-Za-z0-9+/]+={0,2}$/.test(data)) files.push({ name, mime, data })
    else return null
  }
  return files
}
