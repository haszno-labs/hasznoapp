// Speaking to BLUE and hearing its answer. What was said is only put into the composer: the owner reads it and sends it.
import { useEffect, useRef, useState } from 'react'
import { Mic, Square, Volume2 } from 'lucide-react'
import { api } from '../api'
import { errorText } from '../shell/ui'
import { IconBtn } from './parts'
import { startRecording, type Recording } from './record'

/** onError: where the page shows what went wrong; without it the button says it itself. */
export function MicButton({ onText, disabled, onError }: { onText: (text: string) => void; disabled?: boolean; onError?: (err: unknown) => void }) {
  const [step, setStep] = useState<'idle' | 'starting' | 'recording' | 'reading'>('idle')
  const [note, setNote] = useState('')
  const recording = useRef<Recording | null>(null)
  const alive = useRef(true)
  // The composer may have changed while the text was being written down.
  const put = useRef(onText)
  put.current = onText
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
      recording.current?.cancel()
      recording.current = null
    }
  }, [])

  const fail = (err: unknown): void => {
    if (!alive.current) return
    setStep('idle')
    setNote(onError ? '' : errorText(err))
    onError?.(err)
  }
  async function finish(): Promise<void> {
    const r = recording.current
    if (!r) return
    recording.current = null
    setStep('reading')
    setNote('Leírom, amit mondtál…')
    try {
      const text = await api.blue.transcribe(await r.stop())
      if (!alive.current) return
      put.current(text)
      setStep('idle')
      setNote('')
    } catch (err) { fail(err) }
  }
  async function begin(): Promise<void> {
    setStep('starting')
    setNote('')
    try {
      // Without a recogniser the microphone is not even asked for.
      const missing = await api.blue.voiceStatus()
      if (!alive.current) return
      if (missing) return fail(new Error(missing))
      const r = await startRecording(() => void finish())
      if (!alive.current) return r.cancel()
      recording.current = r
      setStep('recording')
    } catch (err) { fail(err) }
  }

  const on = step === 'recording'
  return <div className="flex min-w-0 items-center gap-1">
    <IconBtn label={on ? 'Felvétel leállítása' : 'Diktálás'} active={on} disabled={!on && (disabled || step !== 'idle')} className={on ? 'text-busy!' : undefined}
      onClick={() => void (on ? finish() : begin())}>{on ? <Square aria-hidden /> : <Mic aria-hidden />}</IconBtn>
    <span role="status" title={note} className="min-w-0 text-xs text-muted-foreground line-clamp-2">{note}</span>
  </div>
}

/** Only a voice that speaks on this computer: the others send the text to an outside service. */
const hungarian = (): SpeechSynthesisVoice | null => speechSynthesis.getVoices().find((v) => v.localService && /^hu\b/i.test(v.lang)) ?? null

export function SpeakButton({ text }: { text: string }) {
  const [voice, setVoice] = useState(hungarian)
  const [on, setOn] = useState(false)
  /** The reading this button started last; 0 when it has none. */
  const mine = useRef(0)
  const count = useRef(0)
  useEffect(() => {
    // The list of voices often arrives after the first render.
    const listed = (): void => setVoice(hungarian())
    listed()
    speechSynthesis.addEventListener('voiceschanged', listed)
    return () => {
      speechSynthesis.removeEventListener('voiceschanged', listed)
      if (mine.current) speechSynthesis.cancel()
      mine.current = 0
    }
  }, [])
  if (!voice) return null

  const over = (turn: number): void => {
    if (mine.current !== turn) return
    mine.current = 0
    setOn(false)
  }
  function stop(): void {
    mine.current = 0
    setOn(false)
    speechSynthesis.cancel()
  }
  async function read(): Promise<void> {
    const turn = mine.current = ++count.current
    setOn(true)
    try {
      const short = await api.blue.speakable(text)
      // Stopped meanwhile.
      if (mine.current !== turn) return
      if (!short) return over(turn)
      const say = new SpeechSynthesisUtterance(short)
      say.voice = voice
      say.lang = voice!.lang
      say.onend = say.onerror = () => over(turn)
      speechSynthesis.cancel()
      speechSynthesis.speak(say)
    } catch { over(turn) }
  }
  return <IconBtn label={on ? 'Felolvasás leállítása' : 'Felolvasás'} active={on} onClick={() => on ? stop() : void read()}>{on ? <Square aria-hidden /> : <Volume2 aria-hidden />}</IconBtn>
}
