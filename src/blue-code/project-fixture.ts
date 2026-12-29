import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import * as path from 'node:path'

export const git = (cwd: string, ...args: string[]): string => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...args], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
/** A repository with a branch: one file changed in a commit, one not committed, one new. */
export function project(dir: string): string {
  const at = path.join(dir, 'bolt')
  mkdirSync(path.join(at, 'src'), { recursive: true })
  git(at, 'init', '-q', '-b', 'main')
  writeFileSync(path.join(at, 'src', 'kosar.ts'), 'a\nb\n')
  writeFileSync(path.join(at, 'olvass.md'), 'x\n')
  git(at, 'add', '.')
  git(at, 'commit', '-qm', 'első')
  git(at, 'update-ref', 'refs/remotes/origin/main', 'HEAD')
  git(at, 'checkout', '-q', '-b', 'claude/kosar')
  writeFileSync(path.join(at, 'src', 'kosar.ts'), 'a\nc\nd\n')
  git(at, 'commit', '-qam', 'második')
  writeFileSync(path.join(at, 'olvass.md'), 'x\ny\n')
  writeFileSync(path.join(at, 'új fájl.txt'), 'egy\nkettő')
  return at
}
