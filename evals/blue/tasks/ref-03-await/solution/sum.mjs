export async function readTotal(read, names) {
  let total = 0
  for (const name of names) total += await new Promise((ok, no) => read(name, (err, n) => (err ? no(err) : ok(n))))
  return total
}
