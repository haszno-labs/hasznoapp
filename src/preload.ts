import { contextBridge } from 'electron'

// Sandboxed preload cannot import `app`; main passes the version as an argument.
const prefix = '--haszno-version='
const version = process.argv.find((a) => a.startsWith(prefix))?.slice(prefix.length) ?? ''

// Read-only: the page only learns the app version and platform.
contextBridge.exposeInMainWorld('hasznoDesktop', Object.freeze({ version, platform: process.platform }))
