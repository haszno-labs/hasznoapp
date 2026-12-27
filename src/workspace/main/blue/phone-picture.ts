// The pictures the owner sends from the phone: fetched from haszno.com with the key the message came with. The first one has the
// message's id, up to four more have ids of their own.
import { UserError } from '../repos'
import { fitPicture, type Smaller } from './pictures'

/** For each picture of the message: they share the line, and a slow one brings five of them in five times as long. */
const WAIT_MS = 30_000
/** The server takes no bigger one; more than this is not read. */
const FETCH_MAX = 2_000_000
const LOST = 'A képet nem sikerült letölteni, ezért az üzenet nem ment át. Küldd el újra.'
const LOST_ONE = 'Az egyik képet nem sikerült letölteni, ezért az üzenet nem ment át. Küldd el újra.'
const UNFIT = 'Ez a kép nem használható, ezért az üzenet nem ment át. Küldj egy másikat.'
const UNFIT_ONE = 'Az egyik kép nem használható, ezért az üzenet nem ment át. Küldj helyette egy másikat.'

/** What BLUE reads after the owner's words. */
export const pictureNote = (ids: readonly string[]): string => ids.length > 1
  ? `\n\n(Haszno app: a tulajdonos ${ids.length} képet is küldött ezzel az üzenettel. Nézd meg mindegyiket, mielőtt válaszolsz: look_at_owner_picture, egyszerre egy id. Az id-k a tulajdonos sorrendjében: ${ids.join(', ')})`
  : `\n\n(Haszno app: a tulajdonos képet is küldött ezzel az üzenettel. Nézd meg, mielőtt válaszolsz: look_at_owner_picture, id: ${ids[0]})`

interface From { fetch: typeof fetch; origin: string; token: string; smaller?: Smaller; /** False once a stop has overtaken the message: the download must not hold the stop up. */ alive?: () => boolean; log: (message: string, err?: unknown) => void }
/** The JPEGs in the order of their ids, within the limits of the chat, fetched at the same time. Without any one of them the message must
 *  not go: BLUE would answer about a picture it never got. */
export async function fetchOwnerPictures(o: From & { ids: readonly string[] }): Promise<Buffer[]> {
  const over = new AbortController(), many = o.ids.length > 1
  let stopped = false
  const watch = setInterval(() => { if (o.alive?.() === false) { stopped = true; over.abort() } }, 250)
  const one = async (id: string): Promise<Buffer> => {
    let bytes: Buffer
    try {
      const res = await o.fetch(new URL(`/api/blue/device/picture/${encodeURIComponent(id)}`, o.origin).href, {
        redirect: 'error', signal: AbortSignal.any([over.signal, AbortSignal.timeout(WAIT_MS * o.ids.length)]), headers: { authorization: `Bearer ${o.token}` }
      })
      if (!res.ok || Number(res.headers.get('content-length') ?? 0) > FETCH_MAX) throw new Error(`owner picture ${res.status}`)
      bytes = Buffer.from(await res.arrayBuffer())
    } catch (err) {
      if (stopped) throw new UserError('Leállítottad, mielőtt elindult.')
      // The others end only because one has failed.
      if (!over.signal.aborted) o.log('blue: owner picture', err)
      throw new UserError(many ? LOST_ONE : LOST)
    }
    const jpeg = bytes.length <= FETCH_MAX ? fitPicture(bytes, o.smaller) : null
    if (!jpeg) throw new UserError(many ? UNFIT_ONE : UNFIT)
    return jpeg
  }
  try { return await Promise.all(o.ids.map(one)) } finally {
    clearInterval(watch)
    // Nothing is left to wait for: when one has failed, the rest need not come down.
    over.abort()
  }
}
export const fetchOwnerPicture = async ({ id, ...o }: From & { id: string }): Promise<Buffer> => (await fetchOwnerPictures({ ...o, ids: [id] }))[0]!
