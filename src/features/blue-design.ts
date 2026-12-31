// BLUE's look, in one place: the logo and the figure („robot”, since 2026-12-31 the logo too). The bundled files (assets/blue) are there at once; the live ones
// from haszno.com replace them, so that the look can be changed without a release. Fetched here, once per start, and kept in
// the user data folder: no window's content-security policy has to let a foreign address in.
import * as fs from 'node:fs'
import * as path from 'node:path'
import type { BluePicture, LivePictures } from '../workspace/types'

/** The sizes that are drawn somewhere in the app. */
export const BLUE_PICTURES: readonly BluePicture[] = ['logo-64', 'logo-128', 'robot-96']

const ADDRESS = 'https://haszno.com/api/blue-design/'
const MAX_BYTES = 1_000_000

const uri = (bytes: Buffer): string => `data:image/webp;base64,${bytes.toString('base64')}`
export const isWebp = (bytes: Buffer): boolean =>
  bytes.length > 12 && bytes.length < MAX_BYTES && bytes.toString('latin1', 0, 4) === 'RIFF' && bytes.toString('latin1', 8, 12) === 'WEBP'
export const bundledPicture = (name: BluePicture): string => uri(fs.readFileSync(path.join(__dirname, '..', '..', 'assets', 'blue', `${name}.webp`)))

const known: LivePictures = {}
let fetched: Promise<LivePictures> = Promise.resolve(known)

async function refresh(name: BluePicture, file: string, get: typeof fetch): Promise<void> {
  try {
    const answer = await get(`${ADDRESS}${name}.webp`, { redirect: 'error', signal: AbortSignal.timeout(20_000) })
    // Haszno has no picture of its own for this one: back to the bundled.
    if (answer.status === 404) {
      delete known[name]
      fs.rmSync(file, { force: true })
      return
    }
    if (!answer.ok || Number(answer.headers.get('content-length') ?? 0) >= MAX_BYTES) return
    const bytes = Buffer.from(await answer.arrayBuffer())
    if (!isWebp(bytes)) return
    known[name] = uri(bytes)
    fs.writeFileSync(file, bytes)
  } catch { /* offline, or the disk is full: what is there stays */ }
}

/** Once per start. What was kept the last time is there when this returns. */
export function startBlueDesign(userDataDir: string, get: typeof fetch = fetch): void {
  const dir = path.join(userDataDir, 'blue-design')
  try { fs.mkdirSync(dir, { recursive: true }) } catch { /* then nothing is kept */ }
  for (const name of BLUE_PICTURES) {
    delete known[name]
    try {
      const bytes = fs.readFileSync(path.join(dir, `${name}.webp`))
      if (isWebp(bytes)) known[name] = uri(bytes)
    } catch { /* none kept */ }
  }
  fetched = Promise.all(BLUE_PICTURES.map((name) => refresh(name, path.join(dir, `${name}.webp`), get))).then(() => known)
}

/** The live pictures, after this start's look at haszno.com. */
export const livePictures = (): Promise<LivePictures> => fetched
/** The one to draw now. */
export const bluePicture = (name: BluePicture): string => known[name] ?? bundledPicture(name)
