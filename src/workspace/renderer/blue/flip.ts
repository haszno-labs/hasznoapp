// The move animations: children marked with data-flip glide to their new places (FLIP), and a frame grows from one box into another.
// Transform and opacity only; all of it is skipped when the owner asks for less motion.
import { Component, createElement, createRef, type ReactNode } from 'react'

const MOVE: KeyframeAnimationOptions = { duration: 260, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' }
const still = (): boolean => window.matchMedia('(prefers-reduced-motion: reduce)').matches

export const fadeIn = (el: Element): void => { if (!still()) el.animate([{ opacity: 0 }, { opacity: 1 }], MOVE) }

/** An empty frame goes from one box to the other, so no text is ever scaled. Returns how to end it early. */
export function grow(from: DOMRect, to: DOMRect): () => void {
  if (still() || !to.width || !to.height) return () => undefined
  const frame = document.createElement('div')
  frame.setAttribute('aria-hidden', 'true')
  frame.className = 'pointer-events-none fixed z-10 origin-top-left rounded-xl bg-accent/30 ring-2 ring-ring'
  Object.assign(frame.style, { left: `${to.x}px`, top: `${to.y}px`, width: `${to.width}px`, height: `${to.height}px` })
  document.body.append(frame)
  const run = frame.animate([
    { transform: `translate(${from.x - to.x}px, ${from.y - to.y}px) scale(${from.width / to.width}, ${from.height / to.height})`, opacity: 1 },
    { transform: 'none', opacity: 0 }
  ], MOVE)
  run.onfinish = run.oncancel = () => frame.remove()
  return () => run.cancel()
}

interface Place { el: HTMLElement; x: number; y: number; width: number }
/** Where the marked children are on screen now, measured from the box, so scrolling does not count as a move. */
function places(box: HTMLElement): Map<string, Place> {
  const base = box.getBoundingClientRect()
  return new Map([...box.querySelectorAll<HTMLElement>('[data-flip]')].map((el) => {
    const r = el.getBoundingClientRect()
    return [el.dataset.flip!, { el, x: r.x - base.x, y: r.y - base.y, width: r.width }]
  }))
}

/** A picture of a child that is gone fades where it was. It cannot be reached or read. */
function leave(box: HTMLElement, was: Place): void {
  const ghost = was.el.cloneNode(true) as HTMLElement
  for (const el of [ghost, ...ghost.querySelectorAll<HTMLElement>('*')]) for (const name of ['data-flip', 'data-agent', 'id']) el.removeAttribute(name)
  ghost.setAttribute('aria-hidden', 'true')
  ghost.inert = true
  Object.assign(ghost.style, { position: 'absolute', left: `${was.x}px`, top: `${was.y}px`, width: `${was.width}px`, margin: '0', listStyle: 'none', pointerEvents: 'none' })
  box.append(ghost)
  const run = ghost.animate([{ opacity: 0.7 }, { opacity: 0 }], { duration: 180, easing: 'ease-out' })
  run.onfinish = run.oncancel = () => ghost.remove()
}

/**
 * Animates only when `order` changes, so a refresh that changed nothing moves nothing. A class, because only
 * getSnapshotBeforeUpdate sees where things were just before React moves them; focus is kept by React itself.
 */
export class Flip extends Component<{ order: string; children: ReactNode }> {
  private box = createRef<HTMLDivElement>()

  getSnapshotBeforeUpdate(prev: { order: string }): Map<string, Place> | null {
    // Mid-flight positions are measured as they look, so a new move starts from there.
    return prev.order !== this.props.order && this.box.current && !still() ? places(this.box.current) : null
  }

  componentDidUpdate(_props: unknown, _state: unknown, before?: Map<string, Place> | null): void {
    const box = this.box.current
    if (!before || !box) return
    for (const el of box.querySelectorAll('[data-flip]')) for (const a of el.getAnimations()) a.cancel()
    const after = places(box)
    for (const [id, now] of after) {
      const was = before.get(id)
      if (!was) fadeIn(now.el)
      else if (Math.abs(was.x - now.x) > 1 || Math.abs(was.y - now.y) > 1) now.el.animate([{ transform: `translate(${was.x - now.x}px, ${was.y - now.y}px)` }, { transform: 'none' }], MOVE)
    }
    for (const [id, was] of before) if (!after.has(id)) leave(box, was)
  }

  render(): ReactNode {
    return createElement('div', { ref: this.box, className: 'relative' }, this.props.children)
  }
}
