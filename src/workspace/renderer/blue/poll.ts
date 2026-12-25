// Looking at something again and again while its screen is open.
import { useCallback, useEffect, useRef } from 'react'

/**
 * A look now and then every `ms`, only while the window can be seen, never two at once; ms null: no looks at all.
 * `look` must not reject. Returns how to ask for a look that begins after the call, for example after a change.
 */
export function usePoll(look: () => Promise<void>, ms: number | null): () => Promise<void> {
  const latest = useRef(look)
  latest.current = look
  const going = useRef<Promise<void> | null>(null)
  const load = useCallback((): Promise<void> => going.current ??= latest.current().finally(() => { going.current = null }), [])
  useEffect(() => {
    if (ms === null) return
    const now = (): void => { if (!document.hidden) void load() }
    now()
    const timer = window.setInterval(now, ms)
    document.addEventListener('visibilitychange', now)
    return () => { window.clearInterval(timer); document.removeEventListener('visibilitychange', now) }
  }, [ms, load])
  return useCallback(async () => { await going.current; await load() }, [load])
}
