// „Kiadás” window: what is live on haszno.com, what waits, and one button that releases it now.
// Only on the machine that releases Haszno: elsewhere the release script does not exist and neither does the menu item.
// Same page pattern as diagnostics.ts: a data: URL without preload; its console lines are read only from its own webContents.
import { BrowserWindow } from 'electron'
import { execFile } from 'node:child_process'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import type { AppContext } from './context'
import { describeRelease, lastSentence, lockHeld, parseLive, parseProperties, type ReleaseView } from './release-window-logic'

const UNIT = 'haszno-daily-release'
const REF = 'refs/haszno-app/main'
const REFRESH_MS = 5000
const FETCH_MS = 60_000

export const releaseRoot = (home = os.homedir()): string => path.join(home, '.local', 'share', 'haszno-release')
/** This machine releases Haszno. */
export const canRelease = (root = releaseRoot()): boolean =>
  process.platform === 'linux' && fs.existsSync(path.join(root, 'daily-release.sh'))

function run(file: string, args: string[], timeout = 15_000): Promise<string> {
  const env: NodeJS.ProcessEnv = { ...process.env, GIT_TERMINAL_PROMPT: '0' }
  // The AppImage's own libraries are not for the system's programs.
  delete env.LD_LIBRARY_PATH
  return new Promise((resolve, reject) => {
    execFile(file, args, { env, timeout, maxBuffer: 2_000_000 }, (err, out) => (err ? reject(err) : resolve(out)))
  })
}
const read = (file: string): string => {
  try { return fs.readFileSync(file, 'utf8') } catch { return '' }
}

/** The list is only true after a fetch that worked: an old one could say that everything is live. */
let fetched = false

async function collect(root: string, fetchNow: boolean): Promise<ReleaseView> {
  const repo = path.join(root, 'repo')
  const live = parseLive(read(path.join(root, 'live.json')))
  let inode = -1
  try { inode = fs.statSync(path.join(root, 'lock')).ino } catch { /* no release yet */ }
  const locked = lockHeld(read('/proc/locks'), inode)
  const quiet = (p: Promise<string>): Promise<string> => p.catch(() => '')
  const [service, timer, lastLine, waiting] = await Promise.all([
    quiet(run('systemctl', ['--user', 'show', `${UNIT}.service`, '-p', 'ActiveState', '-p', 'SubState', '-p', 'ExecMainExitTimestamp'])),
    quiet(run('systemctl', ['--user', 'show', `${UNIT}.timer`, '-p', 'NextElapseUSecRealtime'])),
    quiet(run('journalctl', ['--user', '-u', UNIT, '-n', '200', '-o', 'cat', '--no-pager'])),
    (async (): Promise<string[] | null> => {
      if (!live) return null
      try {
        if (fetchNow) {
          fetched = false
          await run('git', ['-C', repo, 'fetch', '-q', '--no-write-fetch-head', '--refmap=', 'origin', `+refs/heads/main:${REF}`], 45_000)
          fetched = true
        }
        if (!fetched) return null
        const out = await run('git', ['-C', repo, 'log', '--format=%s', `${live.commit}..${REF}`])
        return out.split('\n').filter(Boolean)
      } catch {
        return null
      }
    })()
  ])
  return describeRelease({
    live, locked, waiting,
    service: parseProperties(service),
    lastLine: lastSentence(lastLine),
    next: /(\d\d:\d\d):\d\d/.exec(parseProperties(timer).NextElapseUSecRealtime ?? '')?.[1] ?? ''
  })
}

const PAGE = `<!doctype html><html lang="hu"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'">
<style>
:root{color-scheme:light dark;--bg:#fff;--fg:#111827;--muted:#6b7280;--border:#e5e7eb;--primary:#0f766e;--code:#f3f4f6}
@media (prefers-color-scheme:dark){:root{--bg:#1f2329;--fg:#f3f4f6;--muted:#9ca3af;--border:#363c45;--code:#2a2f37}}
body{margin:0;padding:20px;background:var(--bg);color:var(--fg);font:14px/1.45 Inter,system-ui,sans-serif}
h1{font-size:18px;margin:0 0 4px}p{margin:0 0 8px;color:var(--muted);overflow-wrap:anywhere}
button{height:44px;width:100%;border:0;border-radius:10px;background:var(--primary);color:#fff;font:600 15px Inter,system-ui,sans-serif;cursor:pointer;margin:12px 0}
button:hover{filter:brightness(1.08)}button:disabled{background:var(--code);color:var(--muted);cursor:default;filter:none}
dl{display:grid;grid-template-columns:auto 1fr;gap:6px 16px;margin:8px 0 16px}dt{color:var(--muted)}dd{margin:0}
h2{font-size:14px;margin:0 0 4px}ul{margin:0;padding:0;list-style:none}li{padding:6px 0;border-top:1px solid var(--border);overflow-wrap:anywhere}
</style></head><body><div aria-live="polite"><h1 id="t">Egy pillanat…</h1><p id="d"></p></div>
<button id="go" disabled>Kiadás most</button>
<dl><dt>Most élesben</dt><dd id="live"></dd><dt>Következő automatikus kiadás</dt><dd id="next"></dd></dl>
<h2 id="lh" hidden>Ami kiadásra vár</h2><ul id="list"></ul>
<script>
const $=i=>document.getElementById(i);
window.show=v=>{
  $('t').textContent=v.title;$('d').textContent=v.detail;$('live').textContent=v.live;$('next').textContent=v.next||'ismeretlen';
  $('go').disabled=!v.canStart;$('lh').hidden=!v.waiting.length;
  $('list').replaceChildren(...v.waiting.concat(v.more?['és még '+v.more+' változás']:[]).map(t=>{const li=document.createElement('li');li.textContent=t;return li;}));
};
$('go').addEventListener('click',()=>{$('go').disabled=true;console.log('haszno-release:start');});
</script></body></html>`

export function installReleaseWindow(ctx: AppContext): { open(): void } {
  let win: BrowserWindow | null = null
  const open = (): void => {
    if (win && !win.isDestroyed()) {
      win.show()
      win.focus()
      return
    }
    const w = new BrowserWindow({
      width: 520, height: 640, title: 'Haszno — Kiadás', parent: ctx.getWindow() ?? undefined,
      autoHideMenuBar: true, minimizable: false,
      webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true }
    })
    win = w
    w.removeMenu()
    w.webContents.on('will-navigate', (e) => e.preventDefault())
    w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))

    let busy = false
    let fetchedAt = 0
    const refresh = async (): Promise<void> => {
      if (busy || w.isDestroyed()) return
      busy = true
      try {
        const fetchNow = Date.now() - fetchedAt >= FETCH_MS
        if (fetchNow) fetchedAt = Date.now()
        const view = await collect(releaseRoot(), fetchNow)
        if (!w.isDestroyed()) await w.webContents.executeJavaScript(`show(${JSON.stringify(view)})`)
      } catch (err) {
        ctx.log('release window', err)
      } finally {
        busy = false
      }
    }
    const start = async (): Promise<void> => {
      try {
        await run('systemctl', ['--user', 'start', '--no-block', `${UNIT}.service`])
      } catch (err) {
        ctx.log('release window: start failed', err)
        if (!w.isDestroyed()) {
          void w.webContents.executeJavaScript(`$('d').textContent='A kiadást nem sikerült elindítani. Próbáld újra egy perc múlva.'`)
        }
        return
      }
      await refresh()
    }
    w.webContents.on('console-message', (e) => {
      if (e.message === 'haszno-release:start') void start()
    })
    w.webContents.on('did-finish-load', () => void refresh())
    const timer = setInterval(() => void refresh(), REFRESH_MS)
    w.on('closed', () => {
      clearInterval(timer)
      win = null
    })
    void w.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(PAGE))
  }
  return { open }
}
