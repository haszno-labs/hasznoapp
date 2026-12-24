import { useEffect, useState } from 'react'
import type { MiniApi, MiniView } from '../../mini-types'

declare global {
  interface Window { blueMini: MiniApi }
}

export function Mini() {
  const [view, setView] = useState<MiniView | null>(null)
  useEffect(() => {
    let told = false
    const off = window.blueMini.onState((v) => { told = true; setView(v) })
    // A change that arrived meanwhile is newer than this answer.
    void window.blueMini.state().then((v) => { if (v && !told) setView(v) })
    return off
  }, [])
  const waiting = view?.waiting ?? 0
  return (
    <div className={`mini ${view?.state ?? 'idle'}`}>
      <div className="grip" title="Itt fogva áthelyezheted" />
      <button type="button" className="body" title="BLUE megnyitása" onClick={() => window.blueMini.open()}>
        <span className="top">
          <span className="name">BLUE</span>
          <span className="state">{view?.label ?? 'Nem dolgozik'}</span>
          {waiting > 0 && <span className="count" aria-label={`${waiting} dolog vár rád`}>{waiting}</span>}
        </span>
        <span className="task">{view?.task || 'Nincs futó feladat'}</span>
      </button>
    </div>
  )
}
