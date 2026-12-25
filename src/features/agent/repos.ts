// The owner's GitHub repositories in BLUE's side chat: link one to Haszno, attach it to the conversation.
// Asked with the app's own signed-in session, as on the Kód-repók page: BLUE's key cannot link anything by itself.

export interface LinkedRepo { id: number; fullName: string }

export interface ReposView {
  phase: 'loading' | 'ready' | 'no-github' | 'error'
  /** Why there is no list, or why the last linking failed. */
  message: string
  linked: LinkedRepo[]
  /** The owner's repositories that are not linked yet. */
  available: { fullName: string }[]
  /** Linked repositories BLUE should work with now. */
  attached: number[]
  /** Being linked at the moment. */
  linking: string | null
  /** GitHub Actions of this repository could run on BLUE's branches: the owner has to accept it first. */
  risk: { fullName: string; risks: string[]; fingerprint: string } | null
}

const emptyRepos = (): ReposView =>
  ({ phase: 'loading', message: '', linked: [], available: [], attached: [], linking: null, risk: null })

const NAME = /^[\w.-]{1,100}\/[\w.-]{1,100}$/
const FAILED = 'A repók most nem érhetők el. Próbáld újra.'

type Answer = { ok: boolean; status: number; body: Record<string, unknown> }

/** Told to the agent together with the message; the owner sees only the labels above the box. */
function repoContext(repos: LinkedRepo[]): string {
  return 'A bolt tulajdonosa most ezeket a kapcsolt GitHub-repókat csatolta a beszélgetéshez: ' +
    repos.map((repo) => `${repo.fullName} (repoId: ${repo.id})`).join(', ') +
    '. Ha a kérés kódról szól, ezekben dolgozz a haszno_repo_* eszközökkel; módosítást csak pull requestben javasolj.'
}

export function createRepos(appOrigin: string, sessionFetch: typeof fetch, changed: () => void) {
  let view = emptyRepos()
  /** Grows when the account changes: a late answer belongs to the one before. */
  let round = 0
  let loading: Promise<void> | null = null
  let told = false
  /** Attached to the opened conversation, until the list of the linked ones is there. */
  let wanted: number[] = []

  async function call(path: string, body?: unknown): Promise<Answer> {
    const response = await sessionFetch(new URL('/api/shop/code-repos/my' + path, appOrigin).href, {
      method: body === undefined ? 'GET' : 'POST',
      headers: {
        Accept: 'application/json',
        'Accept-Language': 'hu',
        // Same-origin marker for haszno.com's CSRF check on cookie-authenticated writes.
        ...(body !== undefined && { 'Content-Type': 'application/json', Origin: appOrigin })
      },
      ...(body !== undefined && { body: JSON.stringify(body) }),
      credentials: 'include',
      redirect: 'error',
      signal: AbortSignal.timeout(30_000)
    })
    const value: unknown = await response.json().catch(() => null)
    return { ok: response.ok, status: response.status, body: value && typeof value === 'object' ? value as Record<string, unknown> : {} }
  }

  const said = (answer: Answer): string =>
    typeof answer.body.error === 'string' && answer.body.error ? answer.body.error.slice(0, 300) : FAILED
  const noGithub = (answer: Answer): boolean =>
    answer.status === 409 && (answer.body.code === 'github_not_connected' || answer.body.code === 'github_token_invalid')

  function linkedOf(value: unknown): LinkedRepo[] {
    return (Array.isArray(value) ? value : []).flatMap((repo: Partial<LinkedRepo> | null) =>
      repo && typeof repo.id === 'number' && typeof repo.fullName === 'string' && NAME.test(repo.fullName)
        ? [{ id: repo.id, fullName: repo.fullName }] : [])
  }

  async function read(mine: number): Promise<void> {
    const show = (next: Partial<ReposView>): void => {
      if (mine !== round) return
      // A repository may have been taken off meanwhile, or unlinked on the page.
      const linked = next.linked ?? view.linked
      const attached = next.linked && wanted.length ? wanted : view.attached
      if (next.linked) wanted = []
      view = { ...view, ...next, attached: attached.filter((id) => linked.some((repo) => repo.id === id)) }
      changed()
    }
    show({ phase: view.phase === 'ready' ? 'ready' : 'loading', message: '' })
    try {
      const my = await call('')
      // Signed out or not the owner: nothing to show. Any other trouble passes, and the attached ones stay.
      if (my.status === 401 || my.status === 403) return show({ phase: 'error', message: said(my), linked: [], available: [] })
      if (!my.ok) return show(view.linked.length ? { phase: 'ready', message: said(my) } : { phase: 'error', message: said(my) })
      const linked = linkedOf(my.body.repos)
      if (my.body.githubConnected !== true) return show({ phase: 'no-github', linked, available: [] })
      const all = await call('/available')
      if (noGithub(all)) return show({ phase: 'no-github', linked, available: [] })
      // The linked ones still work without the list of the others.
      if (!all.ok) return show({ phase: 'ready', linked, available: [], message: said(all) })
      const taken = new Set(linked.map((repo) => repo.fullName.toLowerCase()))
      const available = (Array.isArray(all.body.repos) ? all.body.repos : []).flatMap((repo: { fullName?: unknown } | null) =>
        repo && typeof repo.fullName === 'string' && NAME.test(repo.fullName) && !taken.has(repo.fullName.toLowerCase())
          ? [{ fullName: repo.fullName }] : [])
      show({ phase: 'ready', linked, available })
    } catch {
      show(view.linked.length ? { phase: 'ready', message: FAILED } : { phase: 'error', message: FAILED })
    }
  }

  function load(): Promise<void> {
    // A list read during a linking could miss the new repository.
    if (view.linking) return Promise.resolve()
    const task = loading ??= read(round).finally(() => { if (loading === task) loading = null })
    return task
  }

  return {
    view: (): ReposView => view,
    load,
    toggle(id: number): void {
      if (!view.linked.some((repo) => repo.id === id)) return
      view = { ...view, attached: view.attached.includes(id) ? view.attached.filter((one) => one !== id) : [...view.attached, id] }
      changed()
    },
    /** Only a repository from the list; `accept`: the owner has read what its GitHub Actions may do. */
    async link(fullName: string, accept = false): Promise<void> {
      const risk = view.risk?.fullName === fullName ? view.risk : null
      if (view.linking || !view.available.some((repo) => repo.fullName === fullName) || (accept && !risk)) return
      const mine = round
      view = { ...view, linking: fullName, risk: null, message: '' }
      changed()
      await loading
      if (mine !== round) return
      let next: Partial<ReposView> = {}
      try {
        const answer = await call('', { repo: fullName, ...(accept && risk && { ciRiskAcknowledged: true, ciRiskFingerprint: risk.fingerprint }) })
        const [repo] = linkedOf([answer.body])
        const { risks, fingerprint } = answer.body
        if (answer.ok && repo) {
          wanted = []
          next = {
            linked: [...view.linked, repo],
            available: view.available.filter((one) => one.fullName !== fullName),
            // Linked from the chat, so it is meant for the chat.
            attached: [...view.attached, repo.id]
          }
        } else if (answer.body.code === 'ci_risk_ack_required' && typeof fingerprint === 'string') {
          next = { risk: { fullName, fingerprint, risks: (Array.isArray(risks) ? risks : []).filter((one) => typeof one === 'string') } }
        } else if (noGithub(answer)) next = { phase: 'no-github' }
        else next = { message: said(answer) }
      } catch {
        next = { message: 'Nem sikerült kapcsolni a repót. Próbáld újra.' }
      }
      if (mine !== round) return
      view = { ...view, ...next, linking: null }
      changed()
      if (!next.message) return
      // It may be linked after all (a lost answer, or done on the page): the list tells.
      await load()
      if (mine !== round || view.linking || !view.available.some((repo) => repo.fullName === fullName)) return
      view = { ...view, message: next.message }
      changed()
    },
    dropRisk(): void {
      view = { ...view, risk: null }
      changed()
    },
    attached: (): number[] => wanted.length ? wanted : view.attached,
    /** Another conversation: the repositories that were attached to it, as far as they are still linked. */
    restore(ids: number[]): void {
      told = false
      wanted = view.linked.length ? [] : ids
      view = { ...view, attached: ids.filter((id) => view.linked.some((repo) => repo.id === id)) }
      changed()
      if (wanted.length) void load()
    },
    /** For the message being sent. Once a repository was named, taking all of them off is said too. */
    context(): string {
      const attached = view.linked.filter((repo) => view.attached.includes(repo.id))
      const before = told
      told = attached.length > 0
      return told ? repoContext(attached) : before ? 'A bolt tulajdonosa levette a beszélgetésről a csatolt GitHub-repókat.' : ''
    },
    reset(): void {
      round++
      wanted = []
      loading = null
      told = false
      view = emptyRepos()
    }
  }
}
