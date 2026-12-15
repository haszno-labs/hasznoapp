import { useEffect, useState } from 'react'
import type { PickedElement, PreviewState, TerminalInfo } from '../../types'
import { api } from '../api'
import { findLocalUrls, pickMessage } from './model'
import { PreviewPanel } from './PreviewPanel'

/** Mounted per worktree; the page itself is a separate view that the main process lays over the panel. */
export function Preview({ terminals, url, hidden, agent, onUrl, onSend, onClose, onError }: {
  terminals: readonly TerminalInfo[]; url: string | null; hidden: boolean; agent: boolean
  onUrl: (url: string) => void; onSend: (text: string) => void; onClose: () => void; onError: (err: unknown) => void
}) {
  const [found, setFound] = useState<string[]>([])
  const [state, setState] = useState<PreviewState | null>(null)
  const [picked, setPicked] = useState<PickedElement | null>(null)
  const ids = terminals.map((t) => t.id).join('\n')
  useEffect(() => {
    let stale = false
    const mine = new Set(ids.split('\n').filter(Boolean))
    const merge = (text: string): void => {
      const urls = findLocalUrls(text)
      if (!stale && urls.length) setFound((old) => [...new Set([...urls, ...old])].slice(0, 4))
    }
    for (const id of mine) api.terminals.history(id).then(merge, () => undefined)
    const off = api.terminals.onData((id, data) => { if (mine.has(id)) merge(data) })
    return () => { stale = true; off() }
  }, [ids])
  useEffect(() => {
    const offs = [api.preview.onState(setState), api.preview.onPicked(setPicked)]
    return () => { for (const off of offs) off() }
  }, [])
  useEffect(() => { if (url) api.preview.open(url).catch(onError) }, [url, onError])
  return <PreviewPanel url={url} suggestions={found} state={state} picked={picked} canSend={agent} hidden={hidden}
    onOpen={(next) => { setPicked(null); if (next === url) api.preview.open(next).catch(onError); else onUrl(next) }}
    onReload={() => api.preview.reload()} onPick={(on) => { setPicked(null); api.preview.pick(on) }} onCancelPick={() => setPicked(null)}
    onSend={(wish) => { if (picked) onSend(pickMessage(picked, wish)); setPicked(null) }}
    onClose={() => { api.preview.close(); onClose() }} onPlace={(bounds) => api.preview.place(bounds)} />
}
