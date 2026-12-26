// The page that draws a label for printing on Windows (src/features/label-print): pdf.js and only what it needs of its
// package. Its Liberation Sans is left out on purpose (GPL): text without its own font is drawn with the system's Arial.
import { copyFileSync, mkdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { build } from 'esbuild'

const pdfjs = dirname(createRequire(import.meta.url).resolve('pdfjs-dist/package.json'))
const out = 'dist/label-page'
for (const dir of ['', 'fonts', 'wasm']) mkdirSync(join(out, dir), { recursive: true })
await build({
  entryPoints: { page: 'src/features/label-print/page.ts', worker: 'src/features/label-print/worker.ts' }, outdir: out,
  bundle: true, format: 'esm', platform: 'browser', target: 'chrome140', minify: true, legalComments: 'linked', logLevel: 'error'
})
copyFileSync('src/features/label-print/page.html', join(out, 'page.html'))
for (const name of ['FoxitSymbol.pfb', 'FoxitDingbats.pfb', 'LICENSE_FOXIT']) copyFileSync(join(pdfjs, 'standard_fonts', name), join(out, 'fonts', name))
for (const name of ['jbig2.wasm', 'openjpeg.wasm', 'qcms_bg.wasm', 'LICENSE_JBIG2', 'LICENSE_OPENJPEG', 'LICENSE_QCMS', 'LICENSE_PDFJS_JBIG2', 'LICENSE_PDFJS_OPENJPEG', 'LICENSE_PDFJS_QCMS']) copyFileSync(join(pdfjs, 'wasm', name), join(out, 'wasm', name))
copyFileSync(join(pdfjs, 'LICENSE'), join(out, 'LICENSE'))
