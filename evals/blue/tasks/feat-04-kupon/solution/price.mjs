export function finalPrice(net, code) {
  if (code === 'TIZ') return Math.round(net * 0.9)
  if (code === 'FIX500') return Math.max(0, net - 500)
  return net
}
