// Adapted from Orca (MIT): components/artifacts.
import { useCallback, useEffect, useState } from 'react'
import { ExternalLink, FileCode, FileImage, FileText, Files, RefreshCw } from 'lucide-react'
import type { Artifact, ArtifactContent, ArtifactKind } from '../../types'
import { api } from '../api'
import { ageText, fold } from '../shell/model'
import { Button, IconButton, Segmented, cx, errorText } from '../shell/ui'
import { Markdown, previewHtml, sizeText } from './preview'

const ICON = { html: FileCode, markdown: FileText, image: FileImage, pdf: Files }

export function ArtifactsPage({ projectId }: { projectId: string }) {
  const [list, setList] = useState<Artifact[] | null>(null)
  const [error, setError] = useState('')
  const [kind, setKind] = useState<'all' | ArtifactKind>('all')
  const [query, setQuery] = useState('')
  const [id, setId] = useState<string | null>(null)
  const load = useCallback(async () => {
    try { setList(await api.artifacts.list(projectId)); setError('') } catch (err) { setError(errorText(err)) }
  }, [projectId])
  useEffect(() => { setList(null); setId(null); void load() }, [load])

  const shown = (list ?? []).filter((a) => (kind === 'all' || a.kind === kind) && fold(`${a.title} ${a.rel} ${a.branch}`).includes(fold(query.trim())))
  const current = shown.find((a) => a.id === id) ?? shown[0] ?? null
  return <section aria-label="Artifactok" className="flex min-h-0 min-w-0 flex-1 flex-col bg-background">
    <header className="flex h-12 shrink-0 items-center gap-3 border-b border-border px-4">
      <h1 className="text-base font-semibold">Artifactok</h1>
      <IconButton label="Artifactok frissítése" onClick={() => void load()}><RefreshCw /></IconButton>
      {!!list?.length && <>
        <div className="ml-auto"><Segmented label="Fajta" value={kind} onChange={setKind} options={[['all', 'Mind'], ['html', 'Oldal'], ['markdown', 'Szöveg'], ['image', 'Kép'], ['pdf', 'PDF']]} /></div>
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Keresés" aria-label="Artifact keresése" className="h-8 w-40 rounded-md bg-accent/40 px-2.5 outline-none focus:ring-1 focus:ring-ring" />
      </>}
    </header>
    {error && <p role="alert" className="p-4 text-destructive">{error}</p>}
    {!list && !error && <p className="p-6 text-muted-foreground">Betöltés…</p>}
    {list?.length === 0 && <div className="m-auto max-w-sm p-6 text-center"><Files className="mx-auto mb-3 size-8 text-muted-foreground" />
      <p className="mb-1 text-sm font-medium">Még nincs artifact</p>
      <p className="text-muted-foreground">Kérd meg az ügynököt, hogy a látványtervet, jelentést vagy képet a projekt <code>artifacts/</code> mappájába mentse. Itt jelenik meg.</p></div>}
    {!!list?.length && <div className="flex min-h-0 flex-1">
      <ul className="w-[280px] shrink-0 overflow-y-auto border-r border-border p-2">
        {shown.length === 0 && <li className="p-2 text-muted-foreground">Nincs találat.</li>}
        {shown.map((a) => {
          const Icon = ICON[a.kind]
          return <li key={a.id}><button type="button" aria-current={a.id === current?.id || undefined} onClick={() => setId(a.id)} title={a.rel}
            className={cx('mb-0.5 flex w-full gap-2.5 rounded-lg px-2.5 py-2 text-left', a.id === current?.id ? 'bg-accent' : 'hover:bg-accent/40')}>
            <Icon className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
            <span className="min-w-0 flex-1"><span className="block truncate font-medium">{a.title}</span>
              <span className="flex gap-2 text-2xs text-muted-foreground"><span className="truncate">{a.branch}</span><span className="ml-auto shrink-0">{sizeText(a.size)} · {ageText(a.modifiedAt)}</span></span></span>
          </button></li>
        })}
      </ul>
      {current && <Preview key={`${current.id}:${current.modifiedAt}`} artifact={current} />}
    </div>}
  </section>
}

function Preview({ artifact }: { artifact: Artifact }) {
  const [content, setContent] = useState<ArtifactContent | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    let stale = false
    api.artifacts.read(artifact.id).then((c) => { if (!stale) setContent(c) }, (err) => { if (!stale) setError(errorText(err)) })
    return () => { stale = true }
  }, [artifact.id])
  return <div className="flex min-w-0 flex-1 flex-col">
    <div className="flex h-11 shrink-0 items-center gap-3 border-b border-border px-4">
      <p className="min-w-0 flex-1 truncate text-muted-foreground">{artifact.rel}</p>
      <Button onClick={() => void api.artifacts.openExternally(artifact.id).catch((err) => setError(errorText(err)))}><ExternalLink />Megnyitás</Button>
    </div>
    {error && <p role="alert" className="p-4 text-destructive">{error}</p>}
    <div className="min-h-0 flex-1 overflow-auto">
      {content && (artifact.kind === 'html' ? <iframe title={artifact.title} sandbox="" srcDoc={previewHtml(content.text ?? '')} className="size-full border-0 bg-white" />
        : artifact.kind === 'markdown' ? <Markdown text={content.text ?? ''} />
          : content.dataUrl ? <img src={content.dataUrl} alt={artifact.title} className="mx-auto max-w-full p-6" />
            : <p className="p-6 text-muted-foreground">A PDF a gép saját nézőjében nyílik meg.</p>)}
    </div>
  </div>
}
