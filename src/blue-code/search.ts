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
  for (const f of sources.slice(0, 150)) {
    if (rows.length >= 30) break
    const page = await inspect(root, f).catch(() => null)
    if (!page?.text) continue
    for (const [i, line] of page.text.split('\n').entries()) {
      if (line.toLowerCase().includes(q)) rows.push(f + ':' + (i + 1) + '  ' + oneLine(line))
      if (rows.length >= 30) break
    }
  }
  rows.push('Fájlnevek és az első 150 forrásfájl eleje · legfeljebb 30 találat')
  return rows.map(r => fit(oneLine(r), columns))
}
