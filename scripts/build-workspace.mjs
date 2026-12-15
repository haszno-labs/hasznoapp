// Bundles the workspace window (React + xterm) and its sandboxed preload into dist/workspace.
import { execFileSync } from 'node:child_process'
import { copyFileSync, mkdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { build } from 'esbuild'

const require = createRequire(import.meta.url)
const out = 'dist/workspace/renderer'
mkdirSync(out, { recursive: true })
await build({
  entryPoints: { vendor: 'src/workspace/renderer/app.tsx' },
  entryNames: 'app', outdir: out, bundle: true, format: 'iife', platform: 'browser', target: 'chrome140',
  jsx: 'automatic', minify: true, define: { 'process.env.NODE_ENV': '"production"' }, legalComments: 'linked',
  assetNames: 'vendor', loader: { '.woff2': 'dataurl' }
})
// app.css from esbuild holds only xterm's styles: keep it and append Tailwind's output.
const { readFileSync, writeFileSync } = await import('node:fs')
const xterm = readFileSync(join(out, 'app.css'), 'utf8')
const cli = join(dirname(require.resolve('@tailwindcss/cli/package.json')), 'dist/index.mjs')
execFileSync(process.execPath, [cli, '-i', 'src/workspace/renderer/app.css', '-o', join(out, 'app.css'), '--minify'], { stdio: ['ignore', 'ignore', 'inherit'] })
writeFileSync(join(out, 'app.css'), xterm + readFileSync(join(out, 'app.css'), 'utf8'))
copyFileSync('src/workspace/renderer/index.html', join(out, 'index.html'))
// A sandboxed preload cannot require local files, so it is bundled too.
await build({
  entryPoints: ['src/workspace/preload.ts'], outfile: 'dist/workspace/preload.js',
  bundle: true, platform: 'node', format: 'cjs', external: ['electron']
})
