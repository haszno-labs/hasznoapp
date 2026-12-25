// The list of BLUE's earlier side chats (userData/agent-chats.json). The conversations themselves are kept by the owner's
// Claude Code, which also replays them; here is only what the list needs, separately for every Haszno account.
import { randomUUID } from 'node:crypto'
import { readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'

export interface Chat {
  /** The session of Claude Code. */
  id: string
  /** The beginning of the owner's first message. */
  title: string
  at: number
  /** GitHub repositories attached to it. */
  repos: number[]
}

const MAX = 50
const TITLE_MAX = 80

export const chatTitle = (text: string): string => {
  const line = text.replace(/\s+/g, ' ').trim()
  return line.length > TITLE_MAX ? line.slice(0, TITLE_MAX - 1).trimEnd() + '…' : line
}

function parse(raw: unknown): Record<string, Chat[]> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
  return Object.fromEntries(Object.entries(raw).map(([account, chats]) => [account, (Array.isArray(chats) ? chats : []).flatMap((chat: Partial<Chat> | null) =>
    chat && typeof chat.id === 'string' && /^[\w-]{1,100}$/.test(chat.id) && typeof chat.title === 'string' && typeof chat.at === 'number'
      ? [{
        id: chat.id, title: chatTitle(chat.title), at: chat.at,
        repos: (Array.isArray(chat.repos) ? chat.repos : []).filter((id) => typeof id === 'number')
      }] : []).slice(0, MAX)]))
}

export function createChats(file: string, log: (text: string, error?: unknown) => void) {
  let all: Record<string, Chat[]>
  try {
    all = parse(JSON.parse(readFileSync(file, 'utf8')))
  } catch {
    all = {}
  }

  function save(account: number, chats: Chat[]): void {
    all = { ...all, [account]: chats }
    const temp = `${file}.${randomUUID()}.tmp`
    try {
      writeFileSync(temp, JSON.stringify(all), { mode: 0o600, flag: 'wx' })
      renameSync(temp, file)
    } catch (error) {
      rmSync(temp, { force: true })
      log('A beszélgetések listáját nem sikerült menteni.', error)
    }
  }

  const list = (account: number): Chat[] => all[account] ?? []
  return {
    /** The newest first. */
    list,
    put: (account: number, chat: Chat): void => save(account, [chat, ...list(account).filter(({ id }) => id !== chat.id)].slice(0, MAX)),
    remove: (account: number, id: string): void => save(account, list(account).filter((chat) => chat.id !== id))
  }
}
