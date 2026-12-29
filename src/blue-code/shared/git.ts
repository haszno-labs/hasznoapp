import { execFile } from 'node:child_process'

export interface SafeGit {
  /** `ok` lists exit codes that only mean "nothing there". `hooks`: a folder with no hooks in it. */
  run(cwd: string, args: string[], o?: { ok?: number[]; hooks?: string; timeout?: number; /** It downloads. Everything else may reach no other computer. */ net?: true }): Promise<string>
  /** Arguments that switch off the filters of the folder's own config. Throws when that cannot be done. */
  off(cwd: string): Promise<string[]>
}

export function createSafeGit(deps: { git: string; env: NodeJS.ProcessEnv }): SafeGit {
  const env: NodeJS.ProcessEnv = { ...deps.env, LC_ALL: 'C', GIT_TERMINAL_PROMPT: '0', GIT_OPTIONAL_LOCKS: '0', GIT_NO_LAZY_FETCH: '1', GIT_NO_REPLACE_OBJECTS: '1', GIT_ALLOW_PROTOCOL: '', GIT_LFS_SKIP_SMUDGE: '1' }
  for (const name of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_COMMON_DIR', 'GIT_INDEX_FILE', 'GIT_OBJECT_DIRECTORY', 'GIT_NAMESPACE']) delete env[name]
  // Nobody sits in front of it: what would ask for a password fails instead.
  const net: NodeJS.ProcessEnv = { ...env, GIT_ALLOW_PROTOCOL: 'https:ssh:file', GIT_ASKPASS: '', SSH_ASKPASS_REQUIRE: 'never' }
  const run: SafeGit['run'] = (cwd, args, o = {}) => new Promise((resolve, reject) => {
    execFile(deps.git, ['--no-optional-locks', '-c', 'core.fsmonitor=false', '-c', `core.hooksPath=${o.hooks ?? '/dev/null'}`, '-c', 'submodule.recurse=false', ...args],
      { cwd, env: o.net ? net : env, timeout: o.timeout ?? 10_000, killSignal: 'SIGKILL', maxBuffer: 8_000_000, windowsHide: true },
      (err, out, stderr) => !err ? resolve(out) : typeof err.code === 'number' && o.ok?.includes(err.code) ? resolve('') : reject(Object.assign(err, { stderr })))
  })
  return {
    run,
    async off(cwd) {
      const found = (await run(cwd, ['config', '-z', '--show-scope', '--name-only', '--get-regexp', '^filter\\..*\\.(clean|smudge|process|required)$|^lfs\\.extension\\.|^hook\\.'], { ok: [1] })).split('\0')
      const off: string[] = []
      for (let i = 0; i + 1 < found.length; i += 2) {
        if (found[i] !== 'local' && found[i] !== 'worktree') continue
        const key = found[i + 1]
        // Hooks written into the config do not listen to core.hooksPath. -c ends a name at the first "=".
        if (key.includes('=') || key.startsWith('lfs.') || key.startsWith('hook.')) throw new Error('unsafe git config in this folder')
        off.push('-c', `${key}=${key.endsWith('.required') ? 'false' : ''}`)
      }
      return off
    }
  }
}
