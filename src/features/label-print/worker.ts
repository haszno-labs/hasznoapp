// pdf.js's worker (bundled into dist/label-page) that also tells the page what it complains about: what it cannot read it
// leaves out or paints grey, and says so only on its own console. In the order of its answers, on the same line as them.
import 'pdfjs-dist/build/pdf.worker.mjs'

for (const level of ['warn', 'info'] as const) {
  console[level] = (said: unknown) => postMessage({ said: String(said) })
}
