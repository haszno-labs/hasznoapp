import { existsSync } from 'node:fs'

if (!existsSync(new URL('../src/blue-code/main.ts', import.meta.url))) {
  console.error('Hiányzik a BLUE Code almodul. Futtasd a git submodule update --init --recursive parancsot.')
  process.exit(1)
}
