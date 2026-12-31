// BLUE's two pictures as the windows draw them (the main side: features/blue-design.ts). The bundled one at once, the live
// one when the app has it. Both can be changed from outside, so nothing may be laid over a part of them.
import { useSyncExternalStore } from 'react'
import logo64 from '../../../../assets/blue/logo-64.webp'
import logo128 from '../../../../assets/blue/logo-128.webp'
import robot96 from '../../../../assets/blue/robot-96.webp'
import type { BluePicture, LivePictures } from '../../types'

const BUNDLED: Record<BluePicture, string> = { 'logo-64': logo64, 'logo-128': logo128, 'robot-96': robot96 }

let live: LivePictures = {}
let asked = false
const listeners = new Set<() => void>()

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  if (!asked) {
    asked = true
    // The small window has a bridge of its own.
    const bridge = window.blueMini ?? window.workspace
    void bridge?.art().then((found) => { live = found; for (const l of listeners) l() }, () => undefined)
  }
  return () => void listeners.delete(listener)
}

/** Decoration: the name stands beside it, or the control around it has a label. size: as drawn without a class of its own. */
export function BlueArt({ picture, size, className, mood }: { picture: BluePicture; size: number; className?: string; mood?: string }) {
  const src = useSyncExternalStore(subscribe, () => live[picture] ?? BUNDLED[picture], () => BUNDLED[picture])
  return <img src={src} alt="" aria-hidden width={size} height={size} draggable={false} className={className} data-mood={mood} />
}
