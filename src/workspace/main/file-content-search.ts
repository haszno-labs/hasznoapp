import { execFile } from 'node:child_process'

import type { FileContentMatch } from '../types'
import { programFile } from './program'

const MATCH_LIMIT = 100

/** Search the current worktree, including uncommitted changes, without invoking a shell or Git filters. */
export function searchFileContents(cwd: string, input: string): Promise<FileContentMatch[]> {
  const query = input.trim()
  if (!query || query.length > 256 || /[\0\r\n]/.test(query)) return Promise.resolve([])
  return new Promise((resolve, reject) => {
    const file = programFile('git')
    if (!file) return reject(new Error('A git nincs telepítve.'))
    execFile(file, [
      '-c', 'core.fsmonitor=false', '-c', 'grep.fallbackToNoIndex=false',
      'grep', '--no-textconv', '--no-recurse-submodules', '--untracked', '--exclude-standard',
      '--no-color', '--no-column', '-I', '-F', '-i', '-n', '-z', '--threads=2', '--max-count=3', '-e', query, '--'
    ], { cwd, windowsHide: true, timeout: 5000, maxBuffer: 2 * 1024 * 1024 }, (err, output) => {
      if (err?.code === 1) return resolve([])
      if (err) return reject(new Error('A tartalomkeresés nem fejeződött be. Próbálj pontosabb keresést.'))

      const matches: FileContentMatch[] = []
      for (let at = 0; at < output.length && matches.length < MATCH_LIMIT;) {
        // NUL separates the path and line number; a legal filename can contain a newline.
        const pathEnd = output.indexOf('\0', at)
        const numberEnd = output.indexOf('\0', pathEnd + 1)
        if (pathEnd < 0 || numberEnd < 0) break
        const line = Number(output.slice(pathEnd + 1, numberEnd))
        const newline = output.indexOf('\n', numberEnd + 1)
        const end = newline < 0 ? output.length : newline
        if (Number.isSafeInteger(line) && line > 0) {
          matches.push({
            rel: output.slice(at, pathEnd),
            line,
            preview: output.slice(numberEnd + 1, end).trim().slice(0, 240)
          })
        }
        at = end + 1
      }
      resolve(matches)
    })
  })
}
