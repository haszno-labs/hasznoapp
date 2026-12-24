// How the window looks: theme and text size. Kept on this computer and put on <html>, where app.css reads it.
export const THEMES = ['system', 'dark', 'light'] as const
export const SIZES = ['normal', 'large', 'larger'] as const
export type Theme = (typeof THEMES)[number]
export type TextSize = (typeof SIZES)[number]
export interface Look { theme: Theme; size: TextSize }

const KEYS = { theme: 'blue.theme', size: 'blue.textSize' }

function saved<T extends string>(key: string, all: readonly T[], fallback: T): T {
  try {
    const value = localStorage.getItem(key)
    return all.find((x) => x === value) ?? fallback
  } catch { return fallback }
}

// Dark unless the owner says otherwise: nobody's screen changes by itself.
const read = (): Look => ({ theme: saved(KEYS.theme, THEMES, 'dark'), size: saved(KEYS.size, SIZES, 'normal') })
let now: Look | null = null

export const look = (): Look => now ??= read()

function apply(): void {
  const { theme, size } = look()
  const light = theme === 'light' || (theme === 'system' && matchMedia('(prefers-color-scheme: light)').matches)
  const root = document.documentElement
  root.dataset.theme = light ? 'light' : 'dark'
  root.dataset.text = size
  root.classList.toggle('dark', !light)
  // The main process hears this and paints the window's own buttons to match (window.ts).
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', light ? '#e9e9e9' : '#171717')
}

export function setLook(change: Partial<Look>): Look {
  now = { ...look(), ...change }
  // Without storage the choice still holds until the window closes.
  try {
    localStorage.setItem(KEYS.theme, now.theme)
    localStorage.setItem(KEYS.size, now.size)
  } catch { /* private mode or a full disk */ }
  apply()
  return now
}

/** Once, before the first render: applies the saved look, then follows the system and the other windows. Returns how to stop. */
export function start(): () => void {
  apply()
  const system = matchMedia('(prefers-color-scheme: light)')
  const stored = (): void => { now = read(); apply() }
  system.addEventListener('change', apply)
  window.addEventListener('storage', stored)
  return () => { system.removeEventListener('change', apply); window.removeEventListener('storage', stored) }
}
