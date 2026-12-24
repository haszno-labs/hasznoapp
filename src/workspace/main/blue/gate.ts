// The one door between the team and Haszno: a small MCP server on this computer. Every agent has its own key, so who
// speaks is certain; the Haszno key stays in the app and never reaches an agent, a file or a command line.
import { createHash, timingSafeEqual } from 'node:crypto'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import type { ToolDef } from './logic'
import { ReportBusy } from './report'

export type ToolContent = { type: 'text'; text: string } | { type: 'image'; data: string; mimeType: string; text?: undefined }
export interface ToolResult { content: ToolContent[]; isError?: boolean }
export const ok = (value: unknown): ToolResult => ({ content: [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value) }] })
export const refused = (message: string): ToolResult => ({ content: [{ type: 'text', text: message }], isError: true })

const BODY_MAX = 2_000_000
const hash = (s: string): Buffer => createHash('sha256').update(s).digest()

export interface GateHandlers {
  tools(agentId: string): Promise<readonly ToolDef[]>
  call(agentId: string, tool: string, args: unknown): Promise<ToolResult>
  log(message: string, err?: unknown): void
}

export interface Gate { port: number; close(): void }

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const parts: Buffer[] = []
    let size = 0
    req.on('data', (d: Buffer) => {
      size += d.length
      if (size > BODY_MAX) { reject(new Error('too large')); req.destroy() } else parts.push(d)
    })
    req.on('end', () => resolve(Buffer.concat(parts).toString('utf8')))
    req.on('error', reject)
  })
}

/** keys: agent id → key; read on each request, so a closed agent's key stops working at once. */
export function openGate(port: number | null, keys: () => Readonly<Record<string, string>>, handlers: GateHandlers): Promise<Gate> {
  const agentOf = (req: IncomingMessage): string | null => {
    const given = hash(/^Bearer (\S+)$/.exec(req.headers.authorization ?? '')?.[1] ?? '')
    let found: string | null = null
    for (const [id, key] of Object.entries(keys())) if (timingSafeEqual(hash(key), given)) found = id
    return found
  }
  async function answer(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const send = (status: number, body?: unknown): void => {
      if (res.headersSent) return
      res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' })
      res.end(body === undefined ? undefined : JSON.stringify(body))
    }
    // A web page in a browser always sends Origin; an agent never does.
    if (req.headers.origin !== undefined || req.url !== '/mcp') return send(403)
    const agent = agentOf(req)
    if (!agent) return send(401)
    if (req.method !== 'POST') return send(405)
    let m: { id?: unknown; method?: unknown; params?: Record<string, unknown> }
    try { m = JSON.parse(await readBody(req)) as typeof m } catch { return send(400, { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }) }
    if (typeof m !== 'object' || m === null || Array.isArray(m)) return send(400, { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid request' } })
    if (m.id === undefined) return send(202)
    const reply = (result: unknown): void => send(200, { jsonrpc: '2.0', id: m.id, result })
    if (m.method === 'initialize') {
      const asked = m.params?.protocolVersion
      return reply({ protocolVersion: typeof asked === 'string' ? asked : '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'blue', title: 'BLUE', version: '1' } })
    }
    if (m.method === 'ping') return reply({})
    if (m.method === 'tools/list') return reply({ tools: await handlers.tools(agent) })
    if (m.method === 'tools/call') {
      const name = m.params?.name
      if (typeof name !== 'string') return reply(refused('No tool name.'))
      return reply(await handlers.call(agent, name, m.params?.arguments).catch((err: unknown) => {
        handlers.log(`blue: ${name}`, err)
        return refused(err instanceof Error ? err.message : 'Unknown error.')
      }))
    }
    send(200, { jsonrpc: '2.0', id: m.id, error: { code: -32601, message: 'Method not found' } })
  }
  const server = createServer((req, res) => {
    void answer(req, res).catch((err) => { handlers.log('blue: request', err); if (!res.headersSent) res.writeHead(500); res.end() })
  })
  return new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(port ?? 0, '127.0.0.1', () => {
      server.off('error', reject)
      server.on('error', (err) => handlers.log('blue: server', err))
      resolve({ port: (server.address() as AddressInfo).port, close: () => { server.close(); server.closeAllConnections() } })
    })
  })
}

/** JSON or one server-sent event with the JSON-RPC answer in it. */
export function parseRpc(body: string): { result?: unknown; error?: { message?: unknown } } {
  const line = body.split('\n').find((l) => l.startsWith('data:'))
  return JSON.parse(line ? line.slice(5) : body) as ReturnType<typeof parseRpc>
}

/** Haszno's own MCP server; stateless, so one request is one call. */
export function createHaszno(url: string, fetcher: typeof fetch = fetch) {
  let id = 0
  async function rpc(token: string, method: string, params: unknown): Promise<Record<string, unknown>> {
    const res = await fetcher(url, {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(60_000),
      // 'x-haszno-client' tells Haszno's diagnostics that the call is BLUE's (admin: BLUE diagnosztika).
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', accept: 'application/json, text/event-stream', 'x-haszno-client': 'blue' },
      body: JSON.stringify({ jsonrpc: '2.0', id: ++id, method, params })
    })
    const body = await res.text()
    if (res.status === 401 || res.status === 403) throw new Error('A Haszno nem fogadta el a kulcsot. Csatlakoztasd újra az asztali appot.')
    if (!res.ok) throw new Error(`A Haszno most nem válaszol (${res.status}).`)
    const m = parseRpc(body)
    if (m.error) throw new Error(typeof m.error.message === 'string' ? m.error.message : 'Haszno-hiba.')
    return (m.result ?? {}) as Record<string, unknown>
  }
  return {
    tools: async (token: string): Promise<ToolDef[]> => {
      const { tools } = await rpc(token, 'tools/list', {})
      return Array.isArray(tools) ? tools as ToolDef[] : []
    },
    /** Saves an earlier version as the newest draft; refused when the draft is no longer at `expected`. */
    restore: async (token: string, webshopId: number, version: number, expected: number): Promise<void> => {
      const res = await fetcher(new URL('/api/webshop/theme/restore', url).href, {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(60_000),
        headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', 'x-webshop-id': String(webshopId) },
        body: JSON.stringify({ version, expectedVersion: expected })
      })
      if (res.status === 409) throw new Error('A vázlat azóta újra változott, ezért a visszavonás elvinné azt is. A szerkesztő előzményeiben választhatsz verziót.')
      if (!res.ok) throw new Error(`A visszavonás nem sikerült (${res.status}). A szerkesztő előzményeiben is visszaállíthatod.`)
    },
    /** For the team's diagnostics: names and categories only (report.ts). An older Haszno answers 404, which is fine. */
    report: async (token: string, events: readonly unknown[]): Promise<void> => {
      const res = await fetcher(new URL('/api/blue/device/report', url).href, {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(15_000),
        headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
        body: JSON.stringify({ events })
      })
      if (res.status === 429) throw new ReportBusy('report 429')
      if (!res.ok && res.status !== 404) throw new Error(`report ${res.status}`)
    },
    call: async (token: string, name: string, args: unknown): Promise<ToolResult> => {
      const r = await rpc(token, 'tools/call', { name, arguments: args })
      return Array.isArray(r.content) ? r as unknown as ToolResult : refused('A Haszno üres választ adott.')
    }
  }
}
export type Haszno = ReturnType<typeof createHaszno>
