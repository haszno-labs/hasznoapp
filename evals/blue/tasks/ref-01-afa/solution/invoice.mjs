import { gross } from './vat.mjs'
export const lineTotal = (net, qty) => gross(net) * qty
export const shipping = (net) => gross(net)
