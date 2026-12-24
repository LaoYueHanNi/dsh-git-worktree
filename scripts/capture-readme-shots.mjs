#!/usr/bin/env node
/**
 * One-command bilingual README screenshot capturer for dsh-git-worktree.
 *
 * Pipeline (no manual clicking):
 *   1. Builds the deterministic demo repository (`scripts/demo-repo.mjs`).
 *   2. Provisions an isolated `DSH_HOME` whose `web` profile links this plugin,
 *      so the developer's real `~/.dsh` is never read.
 *   3. Boots `dsh web` on a fixed port with an overlay that turns the native
 *      directory chooser into the in-page picker, parses the login URL.
 *   4. Drives the page through Kimi WebBridge (`http://127.0.0.1:10086`):
 *      onboarding dialogs, add workspace, switch language, open each view and
 *      capture its bounding box with CDP `Page.captureScreenshot` at DPR 2.
 *   5. Closes the tab and stops the server.
 *
 * Usage:
 *   node scripts/capture-readme-shots.mjs
 *   node scripts/capture-readme-shots.mjs --only push-dialog,commit-graph --lang zh
 *   node scripts/capture-readme-shots.mjs --no-build --keep
 *   node scripts/capture-readme-shots.mjs --url http://127.0.0.1:3190/?token=…   (reuse a running server)
 *
 * Output: docs/images/<shot>.png (en) and docs/images/<shot>_zh.png (zh).
 */
import { spawn, execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { buildDemoRepo, DEMO_ROOT_DEFAULT } from './demo-repo.mjs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = path.resolve(__dirname, '..')
const OUT_DIR = path.join(REPO_ROOT, 'docs', 'images')
const IS_WIN = process.platform === 'win32'
let KIMI_BASE = process.env.KIMI_WEBBRIDGE_URL || 'http://127.0.0.1:10086'
const SESSION_NAME = 'dsh-git-worktree-readme-shots'
const PROFILE = 'web'
const ALL_SHOTS = ['commit-graph', 'branch-menu', 'push-dialog', 'worktree-group', 'checkout-pr', 'worktree-manager']
const DEMO_FAVORITES = ['main', 'feature/checkout-flow']

const PICKER_OVERLAY = `# Makes the adaptive directory picker resolve the in-browser dialog (mirrors deepseek-harness apps/web/tests/pin-browse-picker.overlay.yml).
- id: connection
  config:
    trustedHosts: !!js ctx.webStartup.trustedHosts.concat(['directory-picker.preview.invalid'])
`

function parseArgs(argv) {
  const o = {
    url: '', webbridge: KIMI_BASE, only: [...ALL_SHOTS], langs: ['en', 'zh'], port: 3190, home: '/tmp/dsh-gwt-shots-home',
    demoRoot: DEMO_ROOT_DEFAULT, width: 1560, height: 1180, dpr: 2, build: true, keep: false,
  }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--url') o.url = argv[++i]
    else if (a === '--webbridge') o.webbridge = argv[++i]
    else if (a === '--only') o.only = argv[++i].split(',').map(s => s.trim()).filter(Boolean)
    else if (a === '--lang') { const v = argv[++i]; o.langs = v === 'both' ? ['en', 'zh'] : v.split(',') }
    else if (a === '--port') o.port = Number(argv[++i])
    else if (a === '--home') o.home = argv[++i]
    else if (a === '--demo-root') o.demoRoot = argv[++i]
    else if (a === '--width') o.width = Number(argv[++i])
    else if (a === '--height') o.height = Number(argv[++i])
    else if (a === '--dpr') o.dpr = Number(argv[++i])
    else if (a === '--no-build') o.build = false
    else if (a === '--keep') o.keep = true
    else if (a === '--help' || a === '-h') {
      console.log(`Usage: node scripts/capture-readme-shots.mjs [--only ${ALL_SHOTS.join(',')}] [--lang en|zh|both] [--port 3190] [--home <dir>] [--url <running-server-url>] [--webbridge http://127.0.0.1:10087] [--no-build] [--keep]`)
      process.exit(0)
    }
  }
  o.home = path.resolve(o.home)
  o.demoRoot = path.resolve(o.demoRoot)
  return o
}

const sleep = ms => new Promise(r => setTimeout(r, ms))

// ───────────────────────── WebBridge helpers ─────────────────────────

let TAB_ID
/** '' for English, '_zh' for Chinese output files. */
let LANG_SUFFIX = ''

async function kimiCmd(action, args = {}) {
  const body = { action, args: TAB_ID && action !== 'navigate' ? { ...args, tabId: TAB_ID } : args, session: SESSION_NAME }
  const r = await fetch(`${KIMI_BASE}/command`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(35000),
  })
  const json = await r.json()
  if (!json.ok) throw new Error(`Kimi ${action} failed: ${json.error?.code || ''} ${json.error?.message || JSON.stringify(json)}`)
  return json.data
}
const evalJs = async code => (await kimiCmd('evaluate', { code }))?.value
const cdp = (method, params = {}) => kimiCmd('cdp', { method, params })

async function waitFor(expr, timeoutMs = 8000, label = expr) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (await evalJs(`(() => { try { return Boolean(${expr}) } catch { return false } })()`)) return true
    await sleep(150)
  }
  throw new Error(`Timed out waiting for: ${label}`)
}

/** In-page helpers installed once per navigation; all text matching is exact on trimmed text/aria-label. */
const PAGE_HELPERS = `(() => {
  if (window.__gwt) return true
  const visible = el => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none' }
  const label = el => ((el.getAttribute('aria-label') || '') + '\\u0000' + (el.textContent || '').replace(/\\s+/g, ' ').trim())
  const exact = (el, texts) => { const [a, t] = label(el).split('\\u0000'); return texts.some(x => a === x || t === x) }
  const prefix = (el, texts) => { const [a, t] = label(el).split('\\u0000'); return texts.some(x => a.startsWith(x) || t.startsWith(x)) }
  const SEL = 'button,[role=button],[role=menuitem],[role=option],[role=tab],a'
  window.__gwt = {
    visible,
    find(texts, root) { const all = [...(root || document).querySelectorAll(SEL)].filter(visible); return all.find(el => exact(el, texts)) || all.find(el => prefix(el, texts)) },
    click(texts, root) { const el = this.find(texts, root); if (!el) return false; el.click(); return true },
    rect(els) {
      const rs = els.filter(Boolean).map(e => e.getBoundingClientRect())
      if (!rs.length) return null
      const l = Math.min(...rs.map(r => r.left)), t = Math.min(...rs.map(r => r.top))
      const rr = Math.max(...rs.map(r => r.right)), b = Math.max(...rs.map(r => r.bottom))
      return { x: l, y: t, width: rr - l, height: b - t }
    },
    chip() { return this.find(['main']) },
    composer() { let el = this.chip(); while (el && el.parentElement && el.getBoundingClientRect().width < 640) el = el.parentElement; return el },
    menus() { return [...document.querySelectorAll('[role=menu]')].filter(visible) },
    dialogs() { return [...document.querySelectorAll('[role=dialog]')].filter(visible) },
    sidebarRight() { const s = document.querySelector('[data-sidebar-scrollport]'); if (!s) return 0; let el = s; while (el.parentElement && el.getBoundingClientRect().height < innerHeight * 0.6) el = el.parentElement; return el.getBoundingClientRect().right },
  }
  return true
})()`
const ensureHelpers = () => evalJs(PAGE_HELPERS)
const clickText = async (texts, root = 'document') => evalJs(`(() => window.__gwt.click(${JSON.stringify(texts)}, ${root}))()`)
const mustClick = async (texts, what, root = 'document') => {
  if (!(await clickText(texts, root))) throw new Error(`Could not click ${what || texts.join('/')}`)
}
const escape = () => evalJs(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`)

// ───────────────────────── Page setup ─────────────────────────

async function dismissOnboarding() {
  for (let i = 0; i < 6; i++) {
    await sleep(500)
    const acted = await evalJs(`(() => {
      const g = window.__gwt, d = g.dialogs()[0]
      if (!d) return 'none'
      if (g.click(['继续', 'Continue'], d)) return 'continue'
      if (g.click(['关闭', 'Close'], d)) return 'close'
      return 'unknown'
    })()`)
    if (acted === 'none') return
  }
}

async function addWorkspace(repoPath) {
  await mustClick(['添加工作区', 'Add workspace'], 'Add workspace')
  await waitFor(`window.__gwt.dialogs().length`, 6000, 'directory picker dialog')
  await sleep(300)
  await evalJs(`(() => {
    const d = window.__gwt.dialogs()[0]
    window.__gwt.click(['编辑路径', 'Edit path'], d)
  })()`)
  await waitFor(`(() => { const d = window.__gwt.dialogs()[0]; return Boolean(d && [...d.querySelectorAll('input')].find(window.__gwt.visible)) })()`, 4000, 'path input')
  const set = await evalJs(`(() => {
    const d = window.__gwt.dialogs()[0]
    const input = [...d.querySelectorAll('input')].find(i => window.__gwt.visible(i))
    if (!input) return false
    input.focus()
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, ${JSON.stringify(repoPath)})
    input.dispatchEvent(new Event('input', { bubbles: true }))
    return true
  })()`)
  if (!set) throw new Error('Directory picker has no path input')
  await sleep(200)
  await evalJs(`(() => {
    const d = window.__gwt.dialogs()[0]
    const input = [...d.querySelectorAll('input')].find(i => window.__gwt.visible(i))
    input?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true }))
  })()`)
  await waitFor(`(() => { const d = window.__gwt.dialogs()[0]; return Boolean(d && !d.querySelector('input')) })()`, 5000, 'picker navigated to path')
  await sleep(300)
  await mustClick(['打开', 'Open'], 'picker Open', 'window.__gwt.dialogs()[0]')
  await waitFor(`!window.__gwt.dialogs().length && document.body.innerText.includes('acme-shop')`, 15000, 'workspace acme-shop in sidebar')
  await sleep(600)
}

async function switchLocale(target) {
  const cur = await evalJs(`(document.documentElement.lang || '').toLowerCase().startsWith('zh') ? 'zh' : 'en'`)
  if (cur === target) return
  await escape(); await sleep(150)
  await evalJs(`document.querySelector('button[aria-label="账号菜单"], button[aria-label="Account menu"]')?.click()`)
  await waitFor(`document.querySelector('[role=menuitem]')`, 3000, 'account menu')
  await mustClick(['设置', 'Settings'], 'Settings')
  await waitFor(`window.__gwt.dialogs().length`, 4000, 'settings dialog')
  await clickText(['通用设置', 'General'], 'window.__gwt.dialogs()[0]')
  await sleep(300)
  const opened = await evalJs(`(() => {
    const d = window.__gwt.dialogs()[0]
    const b = [...d.querySelectorAll('button[aria-haspopup=menu]')].find(x => /中文|English/.test(x.textContent || ''))
    if (!b) return false
    b.click(); return true
  })()`)
  if (!opened) throw new Error('Language dropdown not found')
  await sleep(250)
  await mustClick(target === 'en' ? ['English'] : ['中文', '简体中文'], 'language option')
  await waitFor(`(document.documentElement.lang || '').toLowerCase().startsWith('${target}')`, 5000, 'locale switch')
  await escape(); await sleep(200)
  await evalJs(`window.__gwt.click(['关闭', 'Close'], window.__gwt.dialogs()[0] || document)`)
  await sleep(500)
}

async function resetUi() {
  for (let i = 0; i < 4; i++) {
    await escape()
    await sleep(180)
    const open = await evalJs(`window.__gwt.menus().length + window.__gwt.dialogs().length`)
    if (!open) break
  }
  await sleep(250)
}

/** Stars the demo favorite branches via real UI buttons so the Favorites group is visible. */
async function ensureDemoFavorites() {
  for (const branch of DEMO_FAVORITES) {
    await evalJs(`(() => {
      const btn = document.querySelector('button[data-branch-star=' + ${JSON.stringify(JSON.stringify(branch))} + ']')
      if (btn && btn.getAttribute('aria-pressed') !== 'true') btn.click()
    })()`)
    await sleep(120)
  }
}

/** Opens the composer branch popup; `graph` forces the commit graph open/closed. */
async function openBranchPopup(graph) {
  await resetUi()
  await evalJs(`window.__gwt.chip()?.click()`)
  await waitFor(`window.__gwt.menus().length + window.__gwt.dialogs().length`, 5000, 'branch popup')
  await sleep(500)
  const wantClose = graph ? ['打开图谱', 'Open graph'] : ['关闭图谱', 'Close graph']
  const toggled = await clickText(wantClose)
  if (toggled) await sleep(500)
  if (graph && toggled) {
    await waitFor(`window.__gwt.find(['关闭图谱', 'Close graph'])`, 4000, 'graph opened')
    await resetUi()
    await evalJs(`window.__gwt.chip()?.click()`)
    await waitFor(`window.__gwt.dialogs().length`, 5000, 'branch graph popup')
    await sleep(400)
  } else if (graph) {
    await waitFor(`window.__gwt.find(['关闭图谱', 'Close graph'])`, 4000, 'graph opened')
  }
  if (graph) {
    // Ensure the left branch tree column is visible whenever the commit graph is open.
    if (await clickText(['显示分支列表', 'Show branches'])) await sleep(250)
  }
  await clickText(['全部展开', 'Expand all'])
  await sleep(250)
  await ensureDemoFavorites()
  await waitFor(`!document.body.innerText.includes('Loading commits') && !document.body.innerText.includes('正在读取提交')`, 6000, 'graph loaded')
  await sleep(400)
}

// ───────────────────────── Capture ─────────────────────────

async function capture(clipExpr, outName, pad = 24) {
  const clip = await evalJs(`(() => { const c = ${clipExpr}; return c ? JSON.stringify(c) : null })()`).then(v => (v ? JSON.parse(v) : null))
  if (!clip) throw new Error(`No clip for ${outName}`)
  const vw = await evalJs('innerWidth'), vh = await evalJs('innerHeight')
  const sidebar = await evalJs('window.__gwt.sidebarRight()')
  const lm = await cdp('Page.getLayoutMetrics')
  const zoom = lm?.cssVisualViewport?.zoom || 1
  const x = Math.max(sidebar + 4, Math.floor(clip.x - pad))
  const y = Math.max(0, Math.floor(clip.y - pad))
  const w = Math.min(vw - x, Math.ceil(clip.x + clip.width + pad - x))
  const h = Math.min(vh - y, Math.ceil(clip.y + clip.height + pad - y))
  await evalJs(`(() => { const el = document.getElementById('kimi-webbridge-agent-visuals'); if (el) el.style.setProperty('display', 'none', 'important') })()`)
  await sleep(200)
  const res = await cdp('Page.captureScreenshot', {
    format: 'png',
    fromSurface: true,
    clip: { x: x * zoom, y: y * zoom, width: w * zoom, height: h * zoom, scale: 1 },
  })
  await evalJs(`document.getElementById('kimi-webbridge-agent-visuals')?.style.removeProperty('display')`)
  const b64 = res?.data || res?.result?.data
  if (!b64) throw new Error(`No image data for ${outName}`)
  const fileName = `${outName}${LANG_SUFFIX}.png`
  const outPath = path.join(OUT_DIR, fileName)
  fs.mkdirSync(OUT_DIR, { recursive: true })
  fs.writeFileSync(outPath, Buffer.from(b64, 'base64'))
  console.log(`  [saved] docs/images/${fileName} (${w}x${h} css px, zoom=${zoom.toFixed(2)}, ${Math.round(fs.statSync(outPath).size / 1024)} KB)`)
}

const POPUP_CLIP = `window.__gwt.rect([...window.__gwt.menus(), ...window.__gwt.dialogs(), window.__gwt.composer()])`

const SHOTS = {
  async 'commit-graph'() {
    await openBranchPopup(true)
    await capture(POPUP_CLIP, 'commit-graph')
  },
  async 'branch-menu'() {
    await openBranchPopup(true)
    const ok = await evalJs(`(() => {
      const row = [...document.querySelectorAll('[role=menuitem]')].find(e => (e.textContent || '').trim().startsWith('coupon-engine'))
      if (!row) return false
      const r = row.getBoundingClientRect()
      row.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.left + 30, clientY: r.top + r.height / 2, button: 2 }))
      return true
    })()`)
    if (!ok) throw new Error('coupon-engine row not found')
    await waitFor(`window.__gwt.menus().length >= 1`, 4000, 'row context menu')
    await sleep(300)
    await capture(POPUP_CLIP, 'branch-menu')
  },
  async 'push-dialog'() {
    await openBranchPopup(true)
    await evalJs(`(() => {
      const row = [...document.querySelectorAll('[role=menuitem]')].find(e => (e.textContent || '').trim().startsWith('coupon-engine'))
      const r = row.getBoundingClientRect()
      row.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.left + 30, clientY: r.top + r.height / 2, button: 2 }))
    })()`)
    await waitFor(`window.__gwt.menus().length >= 1`, 4000, 'row context menu')
    await mustClick(['推送…', 'Push…', '推送', 'Push'], 'Push menu item')
    await waitFor(`window.__gwt.dialogs().some(d => /Push|推送/.test(d.textContent || ''))`, 6000, 'push dialog')
    await waitFor(`!document.body.innerText.match(/Checking remote|正在校验|Loading/)`, 6000, 'push preview loaded').catch(() => {})
    await sleep(800)
    await capture(`window.__gwt.rect([window.__gwt.dialogs()[0]])`, 'push-dialog', 40)
    await clickText(['取消', 'Cancel'], 'window.__gwt.dialogs()[0]')
  },
  async 'worktree-group'() {
    await openBranchPopup(false)
    // Collapse `feature` and `release` folders (spaced out past the layout-shift guard)
    // so Favorites, Local, Worktrees and Remote groups all appear cleanly in one frame.
    for (const folder of ['release', 'feature']) {
      await sleep(350)
      await evalJs(`(() => {
        const btn = [...document.querySelectorAll('button[aria-expanded="true"]')].find(el => new RegExp('^\\\\s*' + ${JSON.stringify(folder)} + '\\\\b', 'i').test(el.textContent || ''))
        if (btn) btn.click()
      })()`)
    }
    await sleep(350)
    await capture(POPUP_CLIP, 'worktree-group')
  },
  async 'checkout-pr'() {
    await openBranchPopup(false)
    await mustClick(['检出 PR / MR', 'Checkout PR / MR'], 'Checkout PR / MR')
    await waitFor(`window.__gwt.dialogs().length`, 5000, 'checkout PR dialog')
    await sleep(900)
    await capture(`window.__gwt.rect([window.__gwt.dialogs()[0]])`, 'checkout-pr', 40)
    await clickText(['取消', 'Cancel'], 'window.__gwt.dialogs()[0]')
  },
  async 'worktree-manager'() {
    await resetUi()
    const opened = await evalJs(`(() => {
      const b = [...document.querySelectorAll('button')].find(x => /acme-shop/.test(x.getAttribute('aria-label') || '') && !/New session|新会话|新建会话/.test(x.getAttribute('aria-label') || ''))
      if (!b) return false
      b.click(); return true
    })()`)
    if (!opened) throw new Error('Workspace actions button not found')
    await waitFor(`window.__gwt.menus().length`, 3000, 'workspace actions menu')
    await mustClick(['管理工作树…', 'Manage worktrees…'], 'Manage worktrees…')
    await waitFor(`window.__gwt.dialogs().length`, 6000, 'worktree manager dialog')
    await waitFor(`document.body.innerText.includes('feature/search-suggest')`, 8000, 'manager rows')
    await sleep(700)
    await capture(`window.__gwt.rect([window.__gwt.dialogs()[0]])`, 'worktree-manager', 40)
    await resetUi()
  },
}

// ───────────────────────── Environment ─────────────────────────

function sh(cmd, args, env = {}) {
  const bin = IS_WIN ? `${cmd}.cmd` : cmd
  return execFileSync(bin, args, { cwd: REPO_ROOT, env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'inherit'], encoding: 'utf8', shell: IS_WIN })
}

function ensureProfile(home) {
  fs.mkdirSync(home, { recursive: true })
  const pkgPath = path.join(home, 'profiles', PROFILE, 'package.json')
  const pkg = fs.existsSync(pkgPath) ? JSON.parse(fs.readFileSync(pkgPath, 'utf8')) : {}
  if (!pkg.dependencies?.['@laoyuehanni/dsh-git-worktree']) {
    console.log('• Linking plugin into the profile …')
    sh('dsh', ['plugin', '--profile', PROFILE, 'add', `link:${REPO_ROOT}`], { DSH_HOME: home })
  }
}

function startServer(home, port) {
  fs.rmSync(path.join(home, 'storages'), { recursive: true, force: true })
  fs.rmSync(path.join(home, 'sessions'), { recursive: true, force: true })
  const overlay = path.join(home, 'picker.overlay.yml')
  fs.writeFileSync(overlay, PICKER_OVERLAY)
  const child = spawn(IS_WIN ? 'dsh.cmd' : 'dsh', ['--profile', PROFILE, '--patch', overlay, '--no-open', '--port', String(port)], {
    env: { ...process.env, DSH_HOME: home }, stdio: ['ignore', 'pipe', 'pipe'], shell: IS_WIN,
  })
  return new Promise((resolve, reject) => {
    let buf = ''
    const timer = setTimeout(() => reject(new Error(`dsh web did not print its URL in 90s:\n${buf}`)), 90000)
    const onData = d => {
      buf += d.toString()
      const m = buf.match(/dsh web: (http:\/\/\S+)/)
      if (m) { clearTimeout(timer); resolve({ child, url: m[1] }) }
    }
    child.stdout.on('data', onData)
    child.stderr.on('data', onData)
    child.on('exit', code => reject(new Error(`dsh exited early (${code}):\n${buf}`)))
  })
}

async function main() {
  const opts = parseArgs(process.argv.slice(2))
  KIMI_BASE = opts.webbridge
  const status = await fetch(`${KIMI_BASE}/status`, { signal: AbortSignal.timeout(8000) }).then(r => r.json()).catch(() => null)
  if (!status?.extension_connected) throw new Error(`Kimi WebBridge extension is not connected at ${KIMI_BASE}`)

  let server
  let url = opts.url
  try {
    if (!url) {
      if (opts.build) { console.log('• Building plugin …'); sh('pnpm', ['run', 'build:all']) }
      console.log('• Building demo repository …')
      const repo = buildDemoRepo(opts.demoRoot)
      ensureProfile(opts.home)
      console.log('• Starting dsh web …')
      server = await startServer(opts.home, opts.port)
      url = server.url
      opts.repo = fs.realpathSync(repo)
    }
    const nav = await kimiCmd('navigate', { url, newTab: true, group_title: 'git-worktree README shots' })
    TAB_ID = nav.tabId
    await cdp('Emulation.setDeviceMetricsOverride', { width: opts.width, height: opts.height, deviceScaleFactor: opts.dpr, mobile: false })
    await sleep(2500)
    await ensureHelpers()
    await dismissOnboarding()
    if (!opts.url) await addWorkspace(opts.repo)
    for (const lang of opts.langs) {
      console.log(`• Language: ${lang}`)
      await switchLocale(lang)
      LANG_SUFFIX = lang === 'zh' ? '_zh' : ''
      await ensureHelpers()
      for (const name of opts.only) {
        if (!SHOTS[name]) throw new Error(`Unknown shot "${name}"`)
        console.log(` - ${name}`)
        await SHOTS[name]()
        await resetUi()
      }
    }
  } finally {
    try { await cdp('Emulation.clearDeviceMetricsOverride') } catch { /* tab may already be closed */ }
    if (TAB_ID && !opts.keep) { try { await kimiCmd('close_tab') } catch { /* already closed */ } }
    if (server && !opts.keep) {
      if (IS_WIN && server.child.pid) {
        try { execFileSync('taskkill', ['/PID', String(server.child.pid), '/T', '/F'], { stdio: 'ignore' }) } catch { /* already exited */ }
      } else {
        server.child.kill('SIGTERM')
      }
    }
  }
}

main().catch(err => { console.error(err); process.exit(1) })
