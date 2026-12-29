import { execFile } from 'node:child_process'
import { homedir } from 'node:os'

/** "owner/name" when the origin is on github.com, else null. */
export function githubRepo(url: string): string | null {
  const m = /^(?:https:\/\/(?:[^@/\s]+@)?github\.com\/|git@github\.com:|ssh:\/\/git@github\.com(?::22)?\/)([A-Za-z0-9][\w.-]*)\/([\w.-]+?)(?:\.git)?\/?$/.exec(url.trim())
  return m && m[2] !== '.' && m[2] !== '..' ? `${m[1]}/${m[2]}` : null
}

const GH_ENV = ['PATH', 'HOME', 'USERPROFILE', 'APPDATA', 'LOCALAPPDATA', 'SystemRoot', 'XDG_CONFIG_HOME', 'XDG_RUNTIME_DIR', 'DBUS_SESSION_BUS_ADDRESS', 'GH_CONFIG_DIR', 'GH_TOKEN', 'GITHUB_TOKEN', 'HTTPS_PROXY', 'HTTP_PROXY', 'NO_PROXY']
export interface GhDeps { env: NodeJS.ProcessEnv; /** null: no gh on this computer. */ gh: string | null; /** Instead of running gh; for tests. */ runGh?: (args: string[]) => Promise<string> }
/** Runs gh with a bare environment, outside every folder; null when this computer has no gh. */
export function createGh(deps: GhDeps, timeout = 20_000): ((args: string[]) => Promise<string>) | null {
  return deps.runGh ?? (deps.gh === null ? null : (args: string[]): Promise<string> => new Promise((resolve, reject) => {
    const env: NodeJS.ProcessEnv = { GH_PROMPT_DISABLED: '1', GH_NO_UPDATE_NOTIFIER: '1', NO_COLOR: '1', GH_HOST: 'github.com' }
    for (const name of GH_ENV) if (deps.env[name] !== undefined) env[name] = deps.env[name]
    // Not in the folder: everything gh needs is in the arguments.
    execFile(deps.gh!, args, { cwd: deps.env.HOME || homedir(), env, timeout, maxBuffer: 2_000_000, windowsHide: true },
      (err, out, stderr) => err ? reject(Object.assign(err, { stderr })) : resolve(out))
  }))
}
