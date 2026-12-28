import { stripLang } from '../../auth-guard-logic'
import type { FrameState, PreviewBounds } from '../types'

export function bluePage(url: string, origin: string): boolean {
  const page = URL.parse(url)
  return page?.origin === origin && /^\/app\/blue\/?$/.test(stripLang(page.pathname))
}

export function clip(raw: unknown, zoom: number, width: number, height: number): PreviewBounds | null {
  const b = raw as PreviewBounds | null
  if (!b || ![b.x, b.y, b.width, b.height, zoom].every(Number.isFinite) || zoom <= 0) return null
  const x = Math.max(0, Math.round(b.x * zoom))
  const y = Math.max(0, Math.round(b.y * zoom))
  const right = Math.min(width, Math.round((b.x + b.width) * zoom))
  const bottom = Math.min(height, Math.round((b.y + b.height) * zoom))
  return right > x && bottom > y ? { x, y, width: right - x, height: bottom - y } : null
}

export function placement(raw: unknown, zoom: number, width: number, height: number): PreviewBounds | null {
  const b = clip(raw, zoom, width, height)
  return b && b.width >= 480 && b.height >= 320 ? b : null
}

type Where = FrameState['where']
export function frameChange(action: 'detach' | 'attach' | 'fallback' | 'close'): { where: Where; remember: boolean } {
  return { where: action === 'detach' || action === 'fallback' ? 'window' : 'inside', remember: action !== 'fallback' }
}
