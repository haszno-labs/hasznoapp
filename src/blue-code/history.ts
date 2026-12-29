import type { CodePast, CodeScreen } from '../workspace/main/blue/control'
import { hideSecrets } from '../workspace/main/blue/hide'
import { fold } from '../workspace/renderer/shell/model'
import { fit, oneLine } from './text'

export function historyRows(list: CodePast[], query: string, columns: number): string[] {
  const q = fold(query.trim())
  const rows = list.flatMap((p, i) => {
    const title = oneLine(hideSecrets([p.shop, p.first].filter(Boolean).join(' · ')))
    return fold(title).includes(q) ? [fit((i + 1) + '. ' + title, columns)] : []
  })
  return rows.length ? rows : [fit('Nincs találat.', columns)]
}

// Do not replay old commands. A bounded digest goes to the editor for inspection, never to the socket.
export function compactHistory(messages: CodeScreen['messages'], max = 2200): string {
  return messages.filter(m => m.from !== 'app').slice(-10)
    .map(m => (m.from === 'blue' ? 'BLUE' : 'Üzenet') + ': ' + oneLine(hideSecrets(m.text)).slice(0, 420))
    .join('\n').slice(-max)
}
