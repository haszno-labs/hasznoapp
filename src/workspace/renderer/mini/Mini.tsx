import { useEffect, useState } from 'react'
import type { MiniApi, MiniView } from '../../mini-types'
import { BlueMark } from '../blue/BlueMark'

declare global {
  interface Window { blueMini: MiniApi }
}

/** The one sign at the end, as in BLUE's rows: how many wait, a turning ring, a check mark, or nothing. */
function Sign({ state, waiting }: { state: MiniView['state']; waiting: number }) {
  if (waiting > 0) return <span className="count" role="img" aria-label={`${waiting} dolog vár rád`}>{waiting}</span>
  if (state === 'working') return <svg aria-hidden className="ring" viewBox="0 0 18 18" width="18" height="18" fill="none" strokeWidth="2" strokeLinecap="round"><circle cx="9" cy="9" r="7" /><path d="M9 2a7 7 0 0 1 7 7" /></svg>
  return state === 'done' ? <svg aria-hidden className="check" viewBox="0 0 24 24" width="18" height="18" fill="none" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12.5 9.5 17 19 7.5" /></svg> : null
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
  const state = view?.state ?? 'idle'
  return (
    <div className={`mini ${state}`}>
      <div className="grip" title="Itt fogva áthelyezheted"><svg aria-hidden viewBox="0 0 6 18" width="6" height="18" fill="currentColor">{[3, 9, 15].flatMap((y) => [1.2, 4.8].map((x) => <circle key={`${x}-${y}`} cx={x} cy={y} r="1.1" />))}</svg></div>
      <button type="button" className="body" title="BLUE megnyitása" onClick={() => window.blueMini.open()}>
        <BlueMark className="mark" />
        <span className="words">
          <span className="top"><span className="name">BLUE</span><span className="state">{view?.label ?? 'Nem dolgozik'}</span></span>
          <span className="task" dir="auto">{view?.task || 'Nincs futó feladat'}</span>
        </span>
        <Sign state={state} waiting={view?.waiting ?? 0} />
      </button>
    </div>
  )
}
