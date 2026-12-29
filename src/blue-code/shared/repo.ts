import { realpath } from 'node:fs/promises'
import { createGh, githubRepo, type GhDeps } from './github'
import { createSafeGit } from './git'
import { cleanText, oneLine, visible } from './logic'
import type { BluePull } from './protocol'

export class RepoError extends Error {}

export const SIZES = 'number,title,state,isDraft,additions,deletions,changedFiles,headRefName,isCrossRepository'
/** There is no such thing, or this gh may not see it: asking again changes nothing. */
export const unseen = (err: unknown): boolean => /could not resolve to a (?:pullrequest|repository)/i.test((err as { stderr?: string }).stderr ?? '')
export const PLAIN_REPO = /^[A-Za-z0-9][\w.-]*\/[\w.-]+$/
export const said = (v: unknown, max: number): string => oneLine(visible(cleanText(v, max)))
export function parsed(text: string): unknown {
  try { return JSON.parse(text) as unknown } catch { throw new RepoError('GitHub\'s answer could not be read.') }
}

export const sizeOf = (repo: string, raw: Record<string, unknown>): BluePull => ({
  repo, number: Number(raw.number), title: said(raw.title, 200), state: raw.state === 'MERGED' ? 'merged' : raw.state === 'CLOSED' ? 'closed' : raw.isDraft === true ? 'draft' : 'open',
  additions: Number(raw.additions), deletions: Number(raw.deletions), files: Number(raw.changedFiles)
})

export function createBranchReader(deps: GhDeps & { git: string }) {
  const git = createSafeGit(deps)
  const gh = createGh(deps)
  return {
    async place(folder: string) {
      const at = await realpath(folder)
      const one = async (args: string[]): Promise<string> => (await git.run(at, args, { ok: [1] })).trim()
      return { repo: githubRepo(await one(['config', '--get', 'remote.origin.url'])), branch: await one(['symbolic-ref', '--quiet', '--short', 'HEAD']) || null,
        main: (await one(['symbolic-ref', '--quiet', '--short', 'refs/remotes/origin/HEAD'])).replace(/^origin\//, '') || null }
    },
    async onBranch(repo: string, branch: string, since: number): Promise<BluePull[]> {
      if (!gh) throw new RepoError('The gh program is not on this computer.')
      if (!PLAIN_REPO.test(repo)) return []
      let text: string
      try { text = await gh(['pr', 'list', `--repo=${repo}`, `--head=${branch}`, '--state=all', '--limit=10', '--json', `${SIZES},updatedAt`]) } catch (err) {
        if (unseen(err)) return []
        throw new RepoError('GitHub gave no answer.')
      }
      const list = parsed(text)
      // A fork can have a branch of the same name.
      return (Array.isArray(list) ? list as Record<string, unknown>[] : []).filter((p) => p.headRefName === branch && p.isCrossRepository === false && Date.parse(String(p.updatedAt)) >= since)
        .map((p) => sizeOf(repo, p)).sort((a, b) => a.number - b.number)
    }
  }
}
