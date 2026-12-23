import { access, open, readdir, realpath, stat } from 'node:fs/promises'
import { constants } from 'node:fs'
import { homedir } from 'node:os'
import { delimiter, join, resolve } from 'node:path'
import { adapterEnv, killAdapter, spawnAdapter } from './acp'
import { adsConfigured, MIN_CLI_VERSION, versionAtLeast, type AdsInfo } from './ads-logic'
import type { AdapterInfo } from './types'

const hints = {
  installHint: 'npm install -g @agentclientprotocol/claude-agent-acp',
  loginHint: 'claude-agent-acp --cli auth login --claudeai',
}
const inShims = (path: string) => /(?:^|[/\\])shims(?:[/\\]|$)/i.test(path)

/** The first real program with this name; launchers of version managers are skipped, they may ask questions first. */
export async function findProgram(name: string): Promise<string | null> {
  for (const directory of await searchDirectories()) {
    const file = join(directory, name)
    try {
      if (inShims(file) || inShims(await realpath(file)) || !(await stat(file)).isFile()) continue
      await access(file, constants.X_OK)
      return file
    } catch { /* not here */ }
  }
  return null
}

async function versionOf(path: string, args: readonly string[] = ['--version']): Promise<string | undefined> {
  if (inShims(path)) return
  try {
    if (inShims(await realpath(path)) || !(await stat(path)).isFile()) return
    await access(path, constants.X_OK)
    const child = spawnAdapter(path, args, adapterEnv())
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

async function searchDirectories(): Promise<string[]> {
  const home = homedir()
  const nvm = join(home, '.nvm', 'versions', 'node')
  const nodeVersions = await readdir(nvm).catch(() => [] as string[])
  nodeVersions.sort((a, b) => b.localeCompare(a, undefined, { numeric: true }))
  const windows = process.platform === 'win32'
  return [...new Set([
    ...(process.env.PATH ?? '').split(delimiter).map((entry) => entry.replace(/^"(.*)"$/, '$1')).filter(Boolean),
    join(home, '.local', 'bin'), join(home, '.npm-global', 'bin'), '/usr/local/bin', '/opt/homebrew/bin',
    ...nodeVersions.map((version) => join(nvm, version, 'bin')),
    ...(windows && process.env.APPDATA ? [join(process.env.APPDATA, 'npm')] : []),
  ].map((dir) => resolve(dir)))]
}

/** A shell wrapper named `claude` may add flags of its own, such as one that turns the approval prompts off. */
async function isWrapper(path: string): Promise<boolean> {
  const file = await open(path)
  try {
    const { buffer, bytesRead } = await file.read(Buffer.alloc(256), 0, 256, 0)
    const [first] = buffer.toString('latin1', 0, bytesRead).split('\n')
    return first.startsWith('#!') && !/\bnode\b/.test(first)
  } finally {
    await file.close()
  }
}

/**
 * The user's own Claude Code, when it is at least as new as the one bundled with the adapter. It updates itself, and
 * the newest models come with it; the bundled one stays as old as the adapter's installation.
 */
async function ownClaude(adapter: string): Promise<string | undefined> {
  const [path, bundled] = await Promise.all([
    findProgram(process.platform === 'win32' ? 'claude.exe' : 'claude'), versionOf(adapter, ['--cli', '--version'])
  ])
  if (!path || !bundled || await isWrapper(path).catch(() => true)) return
  const own = await versionOf(path)
  return own && versionAtLeast(own, bundled) ? path : undefined
}

export async function detectAdapter(): Promise<AdapterInfo> {
  const windows = process.platform === 'win32'
  const names = windows ? ['claude-agent-acp.exe', 'claude-agent-acp.cmd'] : ['claude-agent-acp']
  for (const directory of await searchDirectories()) {
    for (const name of names) {
      const path = join(directory, name)
      const version = await versionOf(path)
      if (!version) continue
      const claude = await ownClaude(path)
      return { found: true, path, version, ...(claude && { claude }), ...hints }
    }
  }
  return { found: false, ...hints }
}

/** Runs the haszno CLI with fixed arguments and returns stdout (null on failure / timeout). The Google Ads token stays inside the CLI. */
async function runCli(path: string, args: string[], timeoutMs: number): Promise<string | null> {
  try {
    await access(path, constants.X_OK)
    const child = spawnAdapter(path, args, adapterEnv())
    return await new Promise((done) => {
      let output = ''
      child.stdout.setEncoding('utf8').on('data', (chunk: string) => { output = (output + chunk).slice(0, 65536) })
      child.stderr.on('data', () => {})
      child.stdin.on('error', () => {})
      child.stdin.end()
      const timeout = setTimeout(() => {
        killAdapter(child)
        child.stdout.destroy()
        child.stderr.destroy()
        done(null)
      }, timeoutMs)
      child.once('error', () => { clearTimeout(timeout); done(null) })
      child.once('close', (code) => { clearTimeout(timeout); done(code === 0 ? output : null) })
    })
  } catch {
    return null
  }
}

/** Finds the `haszno` CLI, checks it is ≥ MIN_CLI_VERSION and that Google Ads is configured (`haszno ads status --json`). */
export async function detectAds(): Promise<AdsInfo> {
  const windows = process.platform === 'win32'
  const names = windows ? ['haszno.exe', 'haszno.cmd'] : ['haszno']
  let oldest: AdsInfo | undefined
  for (const directory of await searchDirectories()) {
    for (const name of names) {
      const path = join(directory, name)
      if (inShims(path)) continue
      const out = await runCli(path, ['--version'], 4000)
      const version = out?.match(/\bv?\d+\.\d+\.\d+/)?.[0]?.replace(/^v/, '')
      if (!version) continue
      if (!versionAtLeast(version, MIN_CLI_VERSION)) { oldest ??= { state: 'old-cli', path, version }; continue }
      const status = await runCli(path, ['ads', 'status', '--json'], 8000)
      return { state: status !== null && adsConfigured(status) ? 'ready' : 'not-configured', path, version }
    }
  }
  return oldest ?? { state: 'no-cli' }
}
