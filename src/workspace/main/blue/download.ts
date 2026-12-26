// A file the app fetches for BLUE: from this very address, and no more of it than allowed.

/** Haszno keeps uploaded pictures and finished videos in its store at Vercel Blob. */
export function storeAddress(url: unknown): URL | null {
  const u = typeof url === 'string' ? URL.parse(url) : null
  return u && u.protocol === 'https:' && !u.username && !u.password && !u.port && !u.search && !u.hash && /^[a-z0-9-]+\.public\.blob\.vercel-storage\.com$/.test(u.hostname) ? u : null
}

/** Throws when it is not there, leads somewhere else, takes too long or is too big. toStore: it may lead to Haszno's store, once; the
 *  headers do not go there. */
export async function download(fetcher: typeof fetch, url: string, o: { max: number; ms: number; headers?: Record<string, string>; toStore?: boolean }): Promise<Buffer> {
  const signal = AbortSignal.timeout(o.ms)
  let res = await fetcher(url, { redirect: o.toStore ? 'manual' : 'error', signal, headers: o.headers ?? {} })
  if (o.toStore && res.status >= 300 && res.status < 400) {
    const on = storeAddress(res.headers.get('location'))
    await res.body?.cancel()
    if (!on) throw new Error('download leads elsewhere')
    res = await fetcher(on.href, { redirect: 'error', signal })
  }
  if (!res.ok || !res.body) throw new Error(`download ${res.status}`)
  const parts: Uint8Array[] = []
  let size = 0
  // The length a server names is only its word.
  for await (const part of res.body as unknown as AsyncIterable<Uint8Array>) {
    size += part.length
    if (size > o.max) throw new Error('download too big')
    parts.push(part)
  }
  return Buffer.concat(parts)
}
