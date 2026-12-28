// Where the workspace stands, and how it is pulled out of the main window: by its strip, or by the button.
import { useEffect, useRef, useState, type PointerEvent } from 'react'
import { api } from '../api'
import { pulledOut } from './frame'

export function useFrame(onError: (err: unknown) => void) {
  const [where, setWhere] = useState(() => api.frame.get().where)
  /** The strip as it is held: the element and its pointer. */
  const held = useRef<{ el: HTMLElement; id: number } | null>(null)
  const [dragging, setDragging] = useState(false)
  const [out, setOut] = useState(false)
  const drop = (): void => { held.current = null; setDragging(false); setOut(false) }
  useEffect(() => api.frame.onChange((s) => { setWhere(s.where); drop() }), [])
  useEffect(() => {
    if (!dragging) return
    const cancel = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      e.stopPropagation()
      const h = held.current
      drop()
      if (h?.el.hasPointerCapture(h.id)) h.el.releasePointerCapture(h.id)
    }
    window.addEventListener('keydown', cancel, true)
    return () => window.removeEventListener('keydown', cancel, true)
  }, [dragging])

  const detach = (): void => void api.frame.detach().catch(onError)
  const isOut = (e: PointerEvent): boolean => pulledOut(e.clientX, e.clientY, window.innerWidth, window.innerHeight)
  const mine = (e: PointerEvent): boolean => held.current?.id === e.pointerId
  return {
    where,
    /** The strip is held outside the page: letting go pulls it out. */
    out,
    detach,
    attach: (): void => void api.frame.attach().catch(onError),
    handle: {
      onPointerDown: (e: PointerEvent<HTMLElement>): void => {
        if (e.button !== 0 || !e.isPrimary || (e.target as Element).closest('button')) return
        e.currentTarget.setPointerCapture(e.pointerId)
        held.current = { el: e.currentTarget, id: e.pointerId }
        setDragging(true)
      },
      onPointerMove: (e: PointerEvent): void => { if (mine(e)) setOut(isOut(e)) },
      onPointerUp: (e: PointerEvent): void => {
        if (!mine(e)) return
        const pull = isOut(e)
        drop()
        if (pull) detach()
      },
      onPointerCancel: (e: PointerEvent): void => { if (mine(e)) drop() },
      onLostPointerCapture: (e: PointerEvent): void => { if (mine(e)) drop() }
    }
  }
}
