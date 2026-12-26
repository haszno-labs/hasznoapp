// Many small questions to git and GitHub: a few at once, and never longer than somebody waits for the answer.

/** As many run at once as `most`; the others stand in line. */
export function line(most: number): <T>(job: () => Promise<T>) => Promise<T> {
  let running = 0
  const queue: (() => void)[] = []
  return async (job) => {
    if (running < most) running++
    else await new Promise<void>((go) => queue.push(go))
    try { return await job() } finally {
      // The place goes straight to the next one in the line.
      const next = queue.shift()
      if (next) next()
      else running--
    }
  }
}

/** Runs a job for each, so many at once. null: no answer by the end of the time; what has not begun by then does not begin any more. */
export async function inTime<T, R>(list: readonly T[], most: number, ms: number, job: (x: T) => Promise<R>): Promise<(R | null)[]> {
  const found: (R | null)[] = list.map(() => null), next = line(most)
  let over = false, timer: NodeJS.Timeout | undefined
  const all = Promise.all(list.map((x, i) => next(async () => { if (!over) found[i] = await job(x) })))
  await Promise.race([all, new Promise((done) => { timer = setTimeout(done, ms) })]).finally(() => { over = true; clearTimeout(timer) })
  return [...found]
}
