import { useMemo } from 'react'
import { qrPath } from '../../qr'

/** Dark on white in both themes: many cameras do not read it the other way round. */
export function Qr({ text, label }: { text: string; label: string }) {
  const { size, path } = useMemo(() => qrPath(text), [text])
  return <svg viewBox={`0 0 ${size} ${size}`} role="img" aria-label={label} className="size-44 shrink-0 rounded-lg bg-white"><path d={path} fill="#000" shapeRendering="crispEdges" /></svg>
}
