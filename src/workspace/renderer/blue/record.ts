// The microphone, only while the owner records: what was said becomes a WAV file (16 kHz, mono, 16 bit) in memory.
const SECONDS_MAX = 60
const RATE = 16_000

export interface Recording {
  /** Ends the recording and gives the WAV file. */
  stop(): Promise<Uint8Array>
  /** Ends it and keeps nothing. */
  cancel(): void
}

function why(err: unknown): string {
  const name = err instanceof DOMException ? err.name : ''
  if (name === 'NotAllowedError' || name === 'SecurityError') return 'A mikrofont nem használhatom. Engedélyezd a számítógép beállításaiban.'
  if (name === 'NotFoundError') return 'Nem találok mikrofont.'
  return 'A mikrofont nem sikerült elindítani.'
}

/** onEnd: the recording is over, whoever ended it (the owner, the minute's limit or the device). The microphone is free by then. */
export async function startRecording(onEnd: () => void): Promise<Recording> {
  let stream: MediaStream
  try { stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } }) } catch (err) { throw new Error(why(err)) }
  const release = (): void => stream.getTracks().forEach((t) => t.stop())
  try {
    const recorder = new MediaRecorder(stream)
    const parts: Blob[] = []
    let timer = 0
    const halt = (): void => {
      clearTimeout(timer)
      if (recorder.state !== 'inactive') recorder.stop()
      release()
    }
    const ended = new Promise<void>((done) => {
      recorder.onstop = () => {
        halt()
        done()
        onEnd()
      }
    })
    recorder.ondataavailable = (e) => { if (e.data.size) parts.push(e.data) }
    recorder.onerror = halt
    recorder.start()
    timer = window.setTimeout(halt, SECONDS_MAX * 1000)
    return {
      async stop() {
        halt()
        await ended
        return toWav(new Blob(parts, { type: recorder.mimeType }))
      },
      cancel: halt
    }
  } catch (err) {
    release()
    throw new Error(why(err))
  }
}

async function toWav(sound: Blob): Promise<Uint8Array> {
  if (!sound.size) throw new Error('Nem vettem fel semmit.')
  let audio: AudioBuffer
  // Decoding in a context of 16 kHz also resamples.
  try { audio = await new OfflineAudioContext(1, 1, RATE).decodeAudioData(await sound.arrayBuffer()) } catch { throw new Error('A felvételt nem sikerült feldolgozni.') }
  const channels = Array.from({ length: audio.numberOfChannels }, (_, i) => audio.getChannelData(i))
  const samples = Math.min(audio.length, SECONDS_MAX * RATE)
  const bytes = new Uint8Array(44 + samples * 2)
  const view = new DataView(bytes.buffer)
  const tag = (at: number, text: string): void => { for (let i = 0; i < text.length; i++) view.setUint8(at + i, text.charCodeAt(i)) }
  tag(0, 'RIFF')
  view.setUint32(4, 36 + samples * 2, true)
  tag(8, 'WAVEfmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, 1, true)
  view.setUint32(24, RATE, true)
  view.setUint32(28, RATE * 2, true)
  view.setUint16(32, 2, true)
  view.setUint16(34, 16, true)
  tag(36, 'data')
  view.setUint32(40, samples * 2, true)
  for (let i = 0; i < samples; i++) {
    const s = Math.max(-1, Math.min(1, channels.reduce((sum, c) => sum + c[i], 0) / channels.length))
    view.setInt16(44 + i * 2, s * 0x7fff, true)
  }
  return bytes
}
