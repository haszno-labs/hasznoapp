import { COLOURS, diffBand, ink } from './text'

const keyword = ink([216, 178, 255], 183), literal = ink([255, 215, 144], 222)
export function syntaxBand(row: string, add: boolean, columns: number, file: string): string {
  const band = diffBand(row, add, columns)
  if (COLOURS === 'none' || !/\.(?:[cm]?[jt]sx?|py|go|rs|java|swift|php|json|rb)$/i.test(file)) return band
  const prefix = band.indexOf(row)
  if (prefix < 0 || !row) return band
  const colour = band.slice(0, prefix).match(/\x1b\[38;[\d;]+m/g)?.at(-1) ?? ''
  const body = row.replace(/"[^"\n]*"|'[^'\n]*'|\b(?:async|await|function|const|let|var|def|fn|if|else|return|class|type|interface|export|import|from|true|false|null|throw|new|for|while)\b/g,
    token => (/^["']/.test(token) ? literal : keyword)(token) + colour)
  return band.slice(0, prefix) + body + band.slice(prefix + row.length)
}
