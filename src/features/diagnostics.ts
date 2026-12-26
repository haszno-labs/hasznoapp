// „Diagnosztika” window: environment / connectivity summary the user can copy or export for support.
// Adapted from stablyai/orca (MIT, Copyright (c) 2026 Lovecast Inc.) diagnostics / environment doctor idea.
// Rendered as a small BrowserWindow with a data: URL page, no preload; buttons talk to main through
// console.log('haszno-diag:…') lines accepted only from that window's own webContents.
// NEVER put cookies, tokens or URLs with query strings in the report (see diagnostics-logic redact/stripUrl).
import { app, BrowserWindow, clipboard, shell } from 'electron'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import type { AppContext } from './context'
import { within } from './within'
import { lastSessionEnd } from './session-keep'
import { escapeHtml } from './whats-new-logic'
import {
  describeProbe,
  formatBytesMb,
  formatReport,
  probeText,
  reportFileName,
  stripUrl,
  type DiagRow,
  type DiagSection,
  type ProbeResult
} from './diagnostics-logic'

export interface DiagnosticsOptions {
  /** Short human text of the updater state, e.g. „naprakész”. Optional; the planner may pass it from the updater. */
  getUpdateStatus?: () => string
  /** Extra rows for a „Google Ads” section (CLI state, weekly review last run / skip reason). */
  getAdsRows?: () => DiagRow[]
}

async function probe(ctx: AppContext, urlPath: string, withSession: boolean): Promise<ProbeResult> {
  const started = Date.now()
  try {
    const win = ctx.getWindow()
    const fetcher = withSession && win ? win.webContents.session.fetch.bind(win.webContents.session) : fetch
    const res = await fetcher(ctx.appOrigin + urlPath, {
      method: 'GET',
      headers: { 'User-Agent': 'Haszno-desktop-diagnostics' },
      signal: AbortSignal.timeout(6000)
    })
    await res.body?.cancel().catch(() => undefined)
    return { ok: res.ok, status: res.status, ms: Date.now() - started }
  } catch (err) {
    return { ok: false, ms: Date.now() - started, error: err instanceof Error ? err.name : 'hiba' }
  }
}

function packageType(): string {
  try {
    return fs.readFileSync(path.join(process.resourcesPath, 'package-type'), 'utf8').trim() || 'ismeretlen'
  } catch {
    return process.env.APPIMAGE ? 'AppImage' : 'ismeretlen'
  }
}

async function collect(ctx: AppContext, opts: DiagnosticsOptions): Promise<DiagSection[]> {
  const s = ctx.settings.get()
  const [health, me] = await Promise.all([probe(ctx, '/api/health', false), probe(ctx, '/api/auth/me', true)])
  let printers = 'ismeretlen'
  try {
    const win = ctx.getWindow()
    if (win) printers = String((await within(win.webContents.getPrintersAsync(), 5000, null))?.length ?? 'nem válaszol')
  } catch {
    /* printers unavailable */
  }
  let ramKb = 0
  try {
    ramKb = app.getAppMetrics().reduce((sum, m) => sum + (m.memory?.workingSetSize ?? 0), 0)
  } catch {
    /* metrics unavailable */
  }
  return [
    {
      title: 'Alkalmazás',
      rows: [
        { label: 'Haszno verzió', value: app.getVersion() },
        { label: 'Electron', value: process.versions.electron ?? '?' },
        { label: 'Chrome', value: process.versions.chrome ?? '?' },
        { label: 'Rendszer', value: `${os.type()} ${os.release()} (${process.arch})` },
        { label: 'Csomag típusa', value: packageType() },
        { label: 'Memóriahasználat', value: ramKb ? formatBytesMb(ramKb) : 'ismeretlen' }
      ]
    },
    {
      title: 'Kapcsolat',
      rows: [
        { label: 'Szerver', value: stripUrl(ctx.appOrigin) },
        { label: 'haszno.com elérhetőség', value: probeText(health), level: describeProbe(health) },
        // Signed out answers 401 — that is reachable, just "no".
        me.error
          ? { label: 'Bejelentkezve', value: 'nem ellenőrizhető', level: 'warn' as const }
          : { label: 'Bejelentkezve', value: me.status === 200 ? 'igen' : 'nem', level: me.status === 200 ? ('ok' as const) : undefined },
        { label: 'Utolsó kijelentkezés', value: lastSessionEnd(app.getPath('userData')) ?? 'nincs feljegyezve' }
      ]
    },
    {
      title: 'Beállítások',
      rows: [
        { label: 'Frissítési csatorna', value: s.updateChannel === 'beta' ? 'béta' : 'stabil' },
        { label: 'Frissítés állapota', value: opts.getUpdateStatus?.() ?? 'ismeretlen' },
        { label: 'Nyomtatók száma', value: printers },
        { label: 'Címkenyomtató', value: s.labelPrinter ?? 'nincs beállítva' },
        { label: 'Közvetlen címkenyomtatás', value: s.directLabelPrint ? 'be' : 'ki' },
        { label: 'Háttérben futás', value: s.runInBackground ? 'be' : 'ki' },
        { label: 'Indítás bejelentkezéskor', value: s.launchAtLogin ? 'be' : 'ki' },
        { label: 'Értesítések', value: s.notifications ? 'be' : 'ki' },
        { label: 'Gyorskeresés', value: s.quickSearchShortcut },
        { label: 'Memóriakímélés (perc)', value: String(s.unloadWhenHiddenMinutes) }
      ]
    },
    ...(opts.getAdsRows ? [{ title: 'Google Ads', rows: opts.getAdsRows() }] : [])
  ]
}

/** The text of „Diagnosztika”, as it is copied and exported. */
export const reportText = async (ctx: AppContext, opts: DiagnosticsOptions): Promise<string> => formatReport(await collect(ctx, opts), new Date())

function pageHtml(sections: DiagSection[]): string {
  const body = sections
    .map(
      (sec) =>
        `<h2>${escapeHtml(sec.title)}</h2><table>${sec.rows
          .map(
            (r) =>
              `<tr><td>${escapeHtml(r.label)}</td><td class="${r.level ?? ''}">${escapeHtml(r.value)}</td></tr>`
          )
          .join('')}</table>`
    )
    .join('')
  return `<!doctype html><html lang="hu"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'">
<style>
:root{--bg:#fff;--fg:#111827;--muted:#6b7280;--border:#e5e7eb;--primary:#0f766e;--code:#f3f4f6}
@media (prefers-color-scheme:dark){:root{--bg:#1f2329;--fg:#f3f4f6;--muted:#9ca3af;--border:#363c45;--code:#2a2f37}}
body{margin:0;padding:16px;background:var(--bg);color:var(--fg);font:13px/1.45 Inter,system-ui,sans-serif}
h1{font-size:16px;margin:0 0 8px}h2{font-size:12px;text-transform:uppercase;letter-spacing:.04em;color:var(--muted);margin:14px 0 4px}
table{width:100%;border-collapse:collapse}td{padding:4px 0;border-bottom:1px solid var(--border);vertical-align:top}td:first-child{color:var(--muted);width:46%}
.ok{color:#15803d}.warn{color:#b45309}.bad{color:#b91c1c}
.bar{display:flex;gap:8px;margin-top:16px;align-items:center}
button{height:32px;padding:0 12px;border:0;border-radius:8px;background:var(--primary);color:#fff;font:600 13px Inter,system-ui,sans-serif;cursor:pointer}
button.sec{background:var(--code);color:var(--fg)}#msg{color:var(--muted);font-size:12px}
</style></head><body><h1>Diagnosztika</h1>${body}
<div class="bar"><button data-c="copy">Másolás a vágólapra</button><button data-c="export">Napló exportálása</button><button class="sec" data-c="close">Bezárás</button></div>
<p id="msg"></p>
<script>document.addEventListener('click',e=>{const b=e.target.closest('[data-c]');if(b)console.log('haszno-diag:'+b.dataset.c);});</script>
</body></html>`
}

export function installDiagnostics(ctx: AppContext, opts: DiagnosticsOptions = {}): { open(): void } {
  let diagWin: BrowserWindow | null = null
  let opening = false // probes take up to ~6 s: a second click must not open a second window

  const open = (): void => {
    if (diagWin && !diagWin.isDestroyed()) {
      diagWin.show()
      diagWin.focus()
      return
    }
    if (opening) return
    opening = true
    void (async () => {
      const sections = await collect(ctx, opts).finally(() => {
        opening = false
      })
      const report = formatReport(sections, new Date())
      const parent = ctx.getWindow() ?? undefined
      const w = new BrowserWindow({
        width: 520,
        height: 640,
        title: 'Haszno — Diagnosztika',
        parent,
        autoHideMenuBar: true,
        minimizable: false,
        webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true }
      })
      diagWin = w
      w.removeMenu()
      w.on('closed', () => {
        diagWin = null
      })
      w.webContents.on('will-navigate', (e) => e.preventDefault())
      w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
      const say = (text: string): void => {
        if (!w.isDestroyed()) {
          void w.webContents.executeJavaScript(`document.getElementById('msg').textContent=${JSON.stringify(text)}`)
        }
      }
      w.webContents.on('console-message', (...args: unknown[]) => {
        const first = args[0] as { message?: string } | undefined
        const msg = typeof first?.message === 'string' ? first.message : String(args[2] ?? '')
        if (!msg.startsWith('haszno-diag:')) return
        const cmd = msg.slice('haszno-diag:'.length)
        if (cmd === 'close') w.close()
        else if (cmd === 'copy') {
          clipboard.writeText(report)
          say('Vágólapra másolva.')
        } else if (cmd === 'export') {
          try {
            const dir = app.getPath('downloads')
            const file = path.join(dir, reportFileName(new Date()))
            fs.writeFileSync(file, report, 'utf8')
            const crash = path.join(app.getPath('userData'), 'crash-log.jsonl')
            if (fs.existsSync(crash)) {
              fs.copyFileSync(crash, path.join(dir, file.replace(/\.txt$/, '').split(path.sep).pop() + '-crash-log.jsonl'))
            }
            shell.showItemInFolder(file)
            say('Elmentve: ' + path.basename(file))
          } catch (err) {
            ctx.log('diagnostics: export failed', err)
            say('Az exportálás nem sikerült.')
          }
        }
      })
      void w.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(pageHtml(sections)))
    })().catch((err) => ctx.log('diagnostics: open failed', err))
  }

  return { open }
}
