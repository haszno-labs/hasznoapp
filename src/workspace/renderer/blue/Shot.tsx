// A picture BLUE put into the chat: a cut of its top with the caption under it, the whole of it on click. A video plays in its place.
// Several pictures of one message of the owner stand as small tiles beside each other.
import { useEffect, useMemo, useState } from 'react'
import { X } from 'lucide-react'
import { api } from '../api'
import { cx, Modal } from '../shell/ui'
import { IconBtn, Skeleton } from './parts'

/** The owner's pictures of one message, in the order they were sent. */
export function Shots({ runId, ids, className }: { runId: string; ids: readonly string[]; className?: string }) {
  return <div role="group" aria-label={`${ids.length} képed`} className={cx('flex flex-wrap gap-2', className)}>
    {ids.map((id, i) => <Shot key={id} runId={runId} id={id} caption={`A képed (${i + 1}/${ids.length})`} tile />)}
  </div>
}

export function Shot({ runId, id, caption, video, tile }: { runId: string; id: string; caption: string; video?: boolean; /** Small and square, its caption only when it is opened. */ tile?: boolean }) {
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
  return <figure className={cx('m-0', tile ? 'size-28' : 'w-full max-w-md min-w-0')}>
    {data === undefined ? <Skeleton className={cx('w-full rounded-2xl', tile ? 'h-full' : 'h-64')} />
      : data === null ? <p className={cx('rounded-2xl text-muted-foreground ring-1 ring-border', tile ? 'size-full p-2 text-xs' : 'p-4')}>{video ? 'Ez a videó már nincs meg.' : 'Ez a kép már nincs meg.'}</p>
      : video ? <video src={film} aria-label={caption} controls muted className="block h-64 w-full rounded-2xl bg-black object-contain ring-1 ring-border" />
        : <button type="button" aria-label={`Kép nagyítása: ${caption}`} onClick={() => setOpen(true)} className={cx('block w-full cursor-zoom-in overflow-hidden rounded-2xl bg-card ring-1 ring-border hover:ring-input', tile ? 'h-full' : 'h-64')}>
          <img src={src} alt="" className={cx('size-full object-cover', !tile && 'object-top')} /></button>}
    {!tile && <figcaption dir="auto" className="mt-2 text-base leading-[1.625] select-text [overflow-wrap:anywhere]">{caption}</figcaption>}
    {open && src && <Modal label={caption} onClose={() => setOpen(false)} className="mt-[4vh]! w-fit max-w-[95vw]">
      <div className="flex max-h-[90vh] flex-col">
        <header className="flex shrink-0 items-center gap-3 border-b border-border py-1.5 pr-1.5 pl-5">
          <p dir="auto" className="min-w-0 flex-1 [overflow-wrap:anywhere]">{caption}</p><IconBtn label="Bezárás" onClick={() => setOpen(false)}><X /></IconBtn>
        </header>
        <div tabIndex={0} role="region" aria-label="Kép" className="min-h-0 overflow-auto"><img src={src} alt={caption} className="mx-auto block max-w-full" /></div>
      </div></Modal>}
  </figure>
}
