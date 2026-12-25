// A picture the owner sends from the phone: fetched from haszno.com with the key the message came with. It has the message's id.
import { UserError } from '../repos'
import { fitPicture, type Smaller } from './pictures'

const WAIT_MS = 30_000
/** The server takes no bigger one; more than this is not read. */
const FETCH_MAX = 2_000_000
const LOST = 'A képet nem sikerült letölteni, ezért az üzenet nem ment át. Küldd el újra.'

/** What BLUE reads after the owner's words. */
export const pictureNote = (id: string): string => `\n\n(Haszno app: a tulajdonos képet is küldött ezzel az üzenettel. Nézd meg, mielőtt válaszolsz: look_at_owner_picture, id: ${id})`

/** The JPEG, within the limits of the chat. Without it the message must not go: BLUE would answer about a picture it never got. */
export async function fetchOwnerPicture(o: { fetch: typeof fetch; origin: string; token: string; id: string; smaller?: Smaller; /** False once a stop has overtaken the message: the download must not hold the stop up. */ alive?: () => boolean; log: (message: string, err?: unknown) => void }): Promise<Buffer> {
  let bytes: Buffer
  const over = new AbortController()
  const watch = setInterval(() => { if (o.alive?.() === false) over.abort() }, 250)
  try {
    const res = await o.fetch(new URL(`/api/blue/device/picture/${encodeURIComponent(o.id)}`, o.origin).href, {
      redirect: 'error', signal: AbortSignal.any([over.signal, AbortSignal.timeout(WAIT_MS)]), headers: { authorization: `Bearer ${o.token}` }
    })
    if (!res.ok || Number(res.headers.get('content-length') ?? 0) > FETCH_MAX) throw new Error(`owner picture ${res.status}`)
    bytes = Buffer.from(await res.arrayBuffer())
  } catch (err) {
    if (over.signal.aborted) throw new UserError('Leállítottad, mielőtt elindult.')
    o.log('blue: owner picture', err)
    throw new UserError(LOST)
  } finally { clearInterval(watch) }
  const jpeg = bytes.length <= FETCH_MAX ? fitPicture(bytes, o.smaller) : null
  if (!jpeg) throw new UserError('Ez a kép nem használható, ezért az üzenet nem ment át. Küldj egy másikat.')
  return jpeg
}
