// A file the app fetches for BLUE: from this very address, and no more of it than allowed.

/** Throws when it is not there, leads somewhere else, takes too long or is too big. */
export async function download(fetcher: typeof fetch, url: string, o: { max: number; ms: number; headers?: Record<string, string> }): Promise<Buffer> {
  const res = await fetcher(url, { redirect: 'error', signal: AbortSignal.timeout(o.ms), headers: o.headers ?? {} })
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
