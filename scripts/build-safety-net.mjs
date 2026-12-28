// Bundles cc-safety-net, which knows what a shell command would destroy, for the card on which BLUE asks to run one
// (src/workspace/main/blue/danger.ts). Inside the bundle its files, programs and settings are the small stand-ins of
// scripts/safety-net: it writes nothing, starts nothing, and no file or variable can switch it off.
import { builtinModules } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'

const here = join(dirname(fileURLToPath(import.meta.url)), 'safety-net')
const STAND_INS = { 'node:fs': 'fs.mjs', 'node:child_process': 'child-process.mjs' }
/** All it may use of Node itself. A new version that wants more, such as the network, stops the build. */
const ALLOWED = ['node:path', 'node:os', 'node:url', 'node:util']

await build({
  entryPoints: [join(here, 'entry.mjs')], outfile: 'dist/workspace/main/blue/safety-net.js',
  bundle: true, platform: 'node', format: 'cjs', target: 'node22', minify: true, legalComments: 'none',
  inject: [join(here, 'inject.mjs')],
  define: { 'process.env': 'blueEnvironment', 'globalThis.__CC_SAFETY_NET_EMBEDDED_POLICY__': 'bluePolicy' },
  plugins: [{ name: 'stand-ins', setup(b) {
    b.onResolve({ filter: /.*/ }, ({ path, importer }) => {
      if (importer.startsWith(here)) return undefined
      if (path in STAND_INS) return { path: join(here, STAND_INS[path]) }
      if ((path.startsWith('node:') || builtinModules.includes(path)) && !ALLOWED.includes(path)) return { errors: [{ text: `cc-safety-net wants ${path}: read what for, before it is allowed.` }] }
    })
  } }]
})
