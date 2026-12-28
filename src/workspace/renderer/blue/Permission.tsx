// An agent's own prompt, answered by the owner with a click: the whole question, and a button for each of its options.
import { useEffect, useState } from 'react'
import type { BlueChoice } from '../../types'
import { api } from '../api'
import { Btn, type OnError } from './parts'

/** The plain yes and no in Hungarian; whatever says more stays word for word, for it is what the owner agrees to. */
const WORDS: Record<string, string> = { Yes: 'Engedélyezem', No: 'Nem engedem' }
/** A question that has just come up takes no click yet: it was meant for the one before. */
const FRESH_MS = 600
/** When it still stands there after this long, the answer was not taken and can be given again. */
const AGAIN_MS = 10_000

/** Give it the choice's id as its key: another question begins anew. */
export function Permission({ agent, choice, onError, className }: { agent: string; choice: BlueChoice; onError: OnError; className?: string }) {
  const [step, setStep] = useState<'fresh' | 'open' | 'sending' | 'sent'>('fresh')
  useEffect(() => {
    if (step !== 'fresh' && step !== 'sent') return
    const timer = window.setTimeout(() => setStep('open'), step === 'fresh' ? FRESH_MS : AGAIN_MS)
    return () => window.clearTimeout(timer)
  }, [step])
  const pick = (key: string): void => {
    setStep('sending')
    api.blue.machineChoose(agent, key, choice.id).then(() => setStep('sent'), (err) => { setStep('open'); onError(err) })
  }
  return <div className={className}>
    <pre tabIndex={0} aria-label="Mire kér engedélyt" className="m-0 max-h-48 overflow-auto rounded-2xl bg-secondary px-3 py-2 font-mono text-xs leading-5 whitespace-pre-wrap select-text [overflow-wrap:anywhere]">{choice.text}</pre>
    <div className="mt-2 flex flex-wrap gap-2">{choice.options.map((o, i) => <Btn key={o.key} primary={i === 0} disabled={step !== 'open'} onClick={() => pick(o.key)}
      className="h-auto! max-w-full px-3 py-1.5 text-left whitespace-normal! [overflow-wrap:anywhere]">{WORDS[o.label] ?? o.label}</Btn>)}</div>
    <p role="status" className={step === 'sent' ? 'mt-1 text-xs text-muted-foreground' : 'sr-only'}>{step === 'sent' ? 'Elküldtem a válaszodat.' : ''}</p>
  </div>
}
