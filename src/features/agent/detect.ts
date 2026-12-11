import { access, readdir, realpath, stat } from 'node:fs/promises'
import { constants } from 'node:fs'
import { homedir } from 'node:os'
import { delimiter, join, resolve } from 'node:path'
import { adapterEnv, killAdapter, spawnAdapter } from './acp'
import type { AdapterInfo } from './types'

const hints = {
  installHint: 'npm install -g @agentclientprotocol/claude-agent-acp',
  loginHint: 'claude-agent-acp --cli auth login --claudeai',
}
const inShims = (path: string) => /(?:^|[/\\])shims(?:[/\\]|$)/i.test(path)

async function versionOf(path: string): Promise<string | undefined> {
  if (inShims(path)) return
  try {
    if (inShims(await realpath(path)) || !(await stat(path)).isFile()) return
    await access(path, constants.X_OK)
    const child = spawnAdapter(path, ['--version'], adapterEnv())
    return await new Promise((done) => {
      let output = ''
      const capture = (chunk: string) => { output = (output + chunk).slice(0, 4096) }
      child.stdout.setEncoding('utf8').on('data', capture)
      child.stderr.setEncoding('utf8').on('data', capture)
      child.stdin.on('error', () => {})
      child.stdin.end()
      const timeout = setTimeout(() => {
        killAdapter(child)
        child.stdout.destroy()
        child.stderr.destroy()
        done(undefined)
      }, 3000)
      child.once('error', () => {
        clearTimeout(timeout)
        done(undefined)
      })
      child.once('close', (code) => {
        clearTimeout(timeout)
        const version = code === 0 ? output.match(/\bv?\d+\.\d+\.\d+(?:[-+][\w.+-]+)?\b/)?.[0] : undefined
        done(version)
      })
    })
  } catch {
    return undefined
  }
}

export async function detectAdapter(): Promise<AdapterInfo> {
  const home = homedir()
  const nvm = join(home, '.nvm', 'versions', 'node')
  const nodeVersions = await readdir(nvm).catch(() => [] as string[])
  nodeVersions.sort((a, b) => b.localeCompare(a, undefined, { numeric: true }))
  const windows = process.platform === 'win32'
  const directories = new Set([
    ...(process.env.PATH ?? '').split(delimiter).map((entry) => entry.replace(/^"(.*)"$/, '$1')).filter(Boolean),
    join(home, '.local', 'bin'), join(home, '.npm-global', 'bin'), '/usr/local/bin', '/opt/homebrew/bin',
    ...nodeVersions.map((version) => join(nvm, version, 'bin')),
    ...(windows && process.env.APPDATA ? [join(process.env.APPDATA, 'npm')] : []),
  ].map((dir) => resolve(dir)))
  const names = windows ? ['claude-agent-acp.exe', 'claude-agent-acp.cmd'] : ['claude-agent-acp']
  for (const directory of directories) {
    for (const name of names) {
      const path = join(directory, name)
      const version = await versionOf(path)
      if (version) return { found: true, path, version, ...hints }
    }
  }
  return { found: false, ...hints }
}
