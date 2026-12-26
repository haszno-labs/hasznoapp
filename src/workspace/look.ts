// How the workspace window looks: theme and text size. Shared by the window, which applies it, and the main process, which keeps it.
export const THEMES = ['system', 'dark', 'light'] as const
export const SIZES = ['normal', 'large', 'larger'] as const
export type Theme = (typeof THEMES)[number]
export type TextSize = (typeof SIZES)[number]
export interface Look { theme: Theme; size: TextSize }

// Dark unless the owner says otherwise: nobody's screen changes by itself.
export const DEFAULT_LOOK: Look = { theme: 'dark', size: 'normal' }

/** Anything else than a known value counts as not said. */
export function parseLook(v: unknown): Look {
  const o = typeof v === 'object' && v !== null ? v as Record<string, unknown> : {}
  return { theme: THEMES.find((t) => t === o.theme) ?? DEFAULT_LOOK.theme, size: SIZES.find((s) => s === o.size) ?? DEFAULT_LOOK.size }
}
