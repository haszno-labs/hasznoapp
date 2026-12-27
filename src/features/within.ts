/** A page or a program may hang: its answer, or `instead` when that takes too long. What it does later on is not stopped. */
export function within<T, E>(job: Promise<T>, ms: number, instead: E): Promise<T | E> {
  let timer: ReturnType<typeof setTimeout>
  return Promise.race([job, new Promise<E>((done) => { timer = setTimeout(() => done(instead), ms) })]).finally(() => clearTimeout(timer))
}
