// Applies the look the owner chose (../../look.ts) to <html>, where app.css reads it. The main process keeps it.
import { api } from '../api'
import { parseLook, type Look } from '../../look'

let now: Look | null = null
const listeners = new Set<(look: Look) => void>()

export const look = (): Look => now ??= parseLook(api.look.get())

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
  void api.look.set(now).catch(() => undefined)
  apply()
  return now
}

/** It can change from outside this window: „Beállítások betöltése”. */
export function onLook(listener: (look: Look) => void): () => void {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}

/** Once, before the first render: applies the saved look, then follows the system and the app. Returns how to stop. */
export function start(): () => void {
  apply()
  const system = matchMedia('(prefers-color-scheme: light)')
  const stop = api.look.onChange((v) => {
    now = parseLook(v)
    apply()
    for (const l of [...listeners]) l(now)
  })
  system.addEventListener('change', apply)
  return () => { system.removeEventListener('change', apply); stop() }
}
