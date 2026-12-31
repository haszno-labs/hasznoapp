export function greet(args) {
  const name = args.find((a) => a !== '--upper') ?? 'világ'
  const text = `Szia, ${name}!`
  return args.includes('--upper') ? text.toUpperCase() : text
}
