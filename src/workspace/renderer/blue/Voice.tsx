// Speaking to BLUE and hearing its answer. What was said is only put into the composer: the owner reads it and sends it.
import { createContext, useContext, useEffect, useRef, useState } from 'react'
import { Mic, Square, Volume2 } from 'lucide-react'
import { api } from '../api'
import { errorText } from '../shell/ui'
import { createDictation, type DictationStep } from './dictation'
import { IconBtn } from './parts'
import { startRecording } from './record'

/** False while the screen of the button is only hidden: nothing may record where the stop button is out of sight. */
export const MicShown = createContext(true)

/** onError: the composer shows what went wrong on a line of its own; '' clears it. */
export function MicButton({ onText, disabled, onError }: { onText: (text: string) => void; disabled?: boolean; onError: (message: string) => void }) {
  const [step, setStep] = useState<DictationStep>('idle')
  const shown = useContext(MicShown)
  // The composer may have changed while the text was being written down.
  const latest = useRef({ onText, onError })
  latest.current = { onText, onError }
  const [mic] = useState(() => createDictation({
    missing: () => api.blue.voiceStatus(),
    record: startRecording,
    transcribe: (wav) => api.blue.transcribe(wav),
    step: setStep,
    text: (text) => latest.current.onText(text),
    problem: (err) => latest.current.onError(err === null ? '' : errorText(err))
  }))
  useEffect(() => {
    mic.open()
    const hidden = (): void => { if (document.hidden) mic.cancel() }
    document.addEventListener('visibilitychange', hidden)
    return () => {
      document.removeEventListener('visibilitychange', hidden)
      mic.close()
    }
  }, [mic])
  useEffect(() => { if (!shown) mic.cancel() }, [mic, shown])

  const on = step === 'recording'
  // Not "disabled": the button would lose the keyboard, and Space could not stop the recording.
  const busy = step === 'starting' || step === 'reading'
  const note = step === 'reading' ? 'Leírom, amit mondtál…' : ''
  return <div className="flex min-w-0 items-center gap-1">
    <IconBtn label={on ? 'Felvétel leállítása' : 'Diktálás'} active={on} disabled={step === 'idle' && disabled} aria-disabled={busy || undefined} className={on ? 'text-busy!' : 'aria-disabled:opacity-50'}
      onClick={() => mic.press()}>{on ? <Square aria-hidden /> : <Mic aria-hidden />}</IconBtn>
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
