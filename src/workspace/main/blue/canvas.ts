// A picture on the owner's Vászon (haszno.com/app/vaszon), sent with the key of the app.
import { jpegSize } from './pictures'

const WAIT_MS = 30_000
interface To { fetch: typeof fetch; origin: string; token: string; log: (message: string, err?: unknown) => void }
interface Picture { title: string; jpeg: Buffer; /** Where it was taken. */ url?: string; replaces?: number }

/** The frame on the board, in the shape of the picture: a phone's is narrow, and a long page does not fill the board. */
export function frameOf(jpeg: Buffer): { w: number; h: number } {
  const size = jpegSize(jpeg) ?? { width: 16, height: 10 }
  const w = size.width < size.height ? 390 : 960
  return { w, h: Math.min(1600, Math.max(120, Math.round(w * size.height / size.width))) }
}

export async function putPicture(o: To, { title, jpeg, url, replaces }: Picture): Promise<{ id: number } | { no: string }> {
  const from = url && /^https?:/i.test(url) && url.length <= 2000 ? { url } : {}
  let res: Response
  try {
    res = await o.fetch(new URL(`/api/canvas/items${replaces ? `/${replaces}` : ''}`, o.origin).href, {
      method: replaces ? 'PATCH' : 'POST', redirect: 'error', signal: AbortSignal.timeout(WAIT_MS),
      headers: { authorization: `Bearer ${o.token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ ...(replaces ? {} : { kind: 'picture', ...frameOf(jpeg) }), title, data: jpeg.toString('base64'), ...from })
    })
  } catch (err) {
    o.log('blue: canvas', err)
    return { no: 'Haszno did not answer, so it is not certain that the picture is on the Vászon. Look with haszno_canvas_list before you try again.' }
  }
  const body = await res.json().catch(() => null) as { item?: { id?: unknown }; error?: unknown } | null
  if (res.ok && typeof body?.item?.id === 'number') return { id: body.item.id }
  return { no: `The picture is not on the Vászon (${res.status})${typeof body?.error === 'string' ? `: ${body.error.slice(0, 300)}` : '.'}` }
}
