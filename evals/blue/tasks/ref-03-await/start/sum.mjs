export function readTotal(read, names, done) {
  let total = 0
  const step = (i) => {
    if (i === names.length) return done(null, total)
    read(names[i], (err, n) => {
      if (err) return done(err)
      total += n
      step(i + 1)
    })
  }
  step(0)
}
