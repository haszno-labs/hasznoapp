// A picture BLUE put into the chat: a cut of its top with the caption under it, the whole of it on click. A video plays in its place.
import { useEffect, useMemo, useState } from 'react'
import { X } from 'lucide-react'
import { api } from '../api'
import { Modal } from '../shell/ui'
import { IconBtn, Skeleton } from './parts'

export function Shot({ runId, id, caption, video }: { runId: string; id: string; caption: string; video?: boolean }) {
  /** undefined: on its way. null: the file is gone. */
  const [data, setData] = useState<string | null>()
  const [open, setOpen] = useState(false)
  useEffect(() => {
    let mounted = true
    setData(undefined)
    api.blue.picture(runId, id).then((d) => { if (mounted) setData(d) }, () => { if (mounted) setData(null) })
    return () => { mounted = false }
  }, [runId, id])
  const src = data && !video ? `data:image/jpeg;base64,${data}` : ''
  // As a file of its own: a video cannot be wound in a data: address.
  const film = useMemo(() => data && video ? URL.createObjectURL(new Blob([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], { type: 'video/mp4' })) : '', [data, video])
  useEffect(() => () => { if (film) URL.revokeObjectURL(film) }, [film])
  // The same height before and after loading, so the conversation does not jump.
  return <figure className="m-0 w-full max-w-md min-w-0">
    {data === undefined ? <Skeleton className="h-64 w-full rounded-lg" />
      : data === null ? <p className="rounded-lg p-4 text-muted-foreground ring-1 ring-border">{video ? 'Ez a videó már nincs meg.' : 'Ez a kép már nincs meg.'}</p>
      : video ? <video src={film} aria-label={caption} controls muted className="block h-64 w-full rounded-lg bg-black object-contain ring-1 ring-border" />
        : <button type="button" aria-label={`Kép nagyítása: ${caption}`} onClick={() => setOpen(true)} className="block h-64 w-full cursor-zoom-in overflow-hidden rounded-lg bg-card ring-1 ring-border hover:ring-input">
          <img src={src} alt="" className="size-full object-cover object-top" /></button>}
    <figcaption dir="auto" className="mt-2 text-read leading-6 select-text [overflow-wrap:anywhere]">{caption}</figcaption>
    {open && src && <Modal label={caption} onClose={() => setOpen(false)} className="mt-[4vh]! w-fit max-w-[95vw]">
      <div className="flex max-h-[90vh] flex-col">
        <header className="flex shrink-0 items-center gap-3 border-b border-border py-1.5 pr-1.5 pl-5">
          <p dir="auto" className="min-w-0 flex-1 [overflow-wrap:anywhere]">{caption}</p><IconBtn label="Bezárás" onClick={() => setOpen(false)}><X /></IconBtn>
        </header>
        <div tabIndex={0} role="region" aria-label="Kép" className="min-h-0 overflow-auto"><img src={src} alt={caption} className="mx-auto block max-w-full" /></div>
      </div></Modal>}
  </figure>
}
