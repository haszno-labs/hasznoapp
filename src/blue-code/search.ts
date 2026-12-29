import { filesIn } from './files'
import { inspect, projectFolder, visibleProjectFile } from '../workspace/main/blue/inspect'
import { hideSecrets } from '../workspace/main/blue/hide'
import { fit, oneLine } from './text'

export async function searchRows(folder: string, query: string, columns: number): Promise<string[]> {
  const q = query.trim().toLowerCase()
  if (!q) return []
  const root = projectFolder(folder)
  const files = (await filesIn(root)).filter(f => visibleProjectFile(f) && hideSecrets(f) === f && !/(^|\/)(dist|build|coverage|vendor)\//.test(f))
  const rows = files.filter(f => f.toLowerCase().includes(q)).slice(0, 10)
  const sources = files.filter(f => /\.(?:[cm]?[jt]sx?|vue|svelte|go|rs|py|rb|php|java|swift|css|html|sql|md)$/i.test(f))
  const stopAt = Date.now() + 5000
  for (let at = 0; at < Math.min(400, sources.length) && rows.length < 30 && Date.now() < stopAt; at += 8) {
    const batch = sources.slice(at, at + 8)
    const pages = await Promise.all(batch.map(f => inspect(root, f).catch(() => null)))
    for (const [index, page] of pages.entries()) {
      if (!page?.text || rows.length >= 30) continue
      for (const [i, line] of page.text.split('\n').entries()) {
        const pos = line.toLowerCase().indexOf(q)
        if (pos >= 0) rows.push(batch[index] + ':' + (i + 1) + '  ' + oneLine(line.slice(Math.max(0, pos - 16))))
        if (rows.length >= 30) break
      }
    }
  }
  rows.push('Fájlnevek és legfeljebb 400 forrásfájl eleje · max. 30 találat' + (Date.now() >= stopAt ? ' · időkorlát' : ''))
  return rows.map(r => fit(oneLine(r), columns))
}
