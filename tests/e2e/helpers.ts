import { execFileSync } from 'node:child_process'
import {
  appendFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync
} from 'node:fs'
import { createServer, type Server } from 'node:http'
import { createServer as createHttpsServer } from 'node:https'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { _electron as electron, type ElectronApplication, type Page } from '@playwright/test'
import type { TenekeApi } from '../../src/preload/index'
import type { TabList } from '../../src/shared/ipc'

// Inside ui.evaluate() the code runs in the browser UI, where the preload
// exposes `window.teneke`; tests record pushed tab lists in `__tabList`.
declare global {
  interface Window {
    teneke: TenekeApi
    __tabList?: TabList
  }
}

/** Tiny local website so tests never depend on the internet. */
export interface TestSite {
  origin: string
  close: () => Promise<void>
  /** Range headers of the requests for /ranged.bin ("none" without one). */
  rangeRequests?: () => string[]
}

/** A 1x1 PNG served as a site icon. */
export const TEST_ICON_PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg=='

const PAGES: Record<string, { title: string; body: string }> = {
  '/': { title: 'Teneke Test Page', body: '<h1>first</h1>' },
  '/second': { title: 'Second Page', body: '<h1>second</h1>' },
  // Reader mode: an article among menus and an ad, and a page with little text.
  '/long-article': {
    title: 'Kombi bakımı rehberi',
    body: '<nav><a href="/">Ana sayfa</a> <a href="/second">Haberler</a></nav><div class="ad">REKLAM ALANI</div><article><h1>Kombi bakımı rehberi</h1><p>Kombinin yıllık bakımı, cihazın ömrünü uzatır ve faturayı düşürür. Uzman servis petekleri temizler, basıncı ayarlar ve gaz kaçağını kontrol eder. Kombinin yıllık bakımı, cihazın ömrünü uzatır ve faturayı düşürür. Uzman servis petekleri temizler, basıncı ayarlar ve gaz kaçağını kontrol eder. </p><p>Kombinin yıllık bakımı, cihazın ömrünü uzatır ve faturayı düşürür. Uzman servis petekleri temizler, basıncı ayarlar ve gaz kaçağını kontrol eder. Kombinin yıllık bakımı, cihazın ömrünü uzatır ve faturayı düşürür. Uzman servis petekleri temizler, basıncı ayarlar ve gaz kaçağını kontrol eder. </p><p>Kombinin yıllık bakımı, cihazın ömrünü uzatır ve faturayı düşürür. Uzman servis petekleri temizler, basıncı ayarlar ve gaz kaçağını kontrol eder. Kombinin yıllık bakımı, cihazın ömrünü uzatır ve faturayı düşürür. Uzman servis petekleri temizler, basıncı ayarlar ve gaz kaçağını kontrol eder. </p><p>Kombinin yıllık bakımı, cihazın ömrünü uzatır ve faturayı düşürür. Uzman servis petekleri temizler, basıncı ayarlar ve gaz kaçağını kontrol eder. Kombinin yıllık bakımı, cihazın ömrünü uzatır ve faturayı düşürür. Uzman servis petekleri temizler, basıncı ayarlar ve gaz kaçağını kontrol eder. </p><p>Kombinin yıllık bakımı, cihazın ömrünü uzatır ve faturayı düşürür. Uzman servis petekleri temizler, basıncı ayarlar ve gaz kaçağını kontrol eder. Kombinin yıllık bakımı, cihazın ömrünü uzatır ve faturayı düşürür. Uzman servis petekleri temizler, basıncı ayarlar ve gaz kaçağını kontrol eder. </p><p>Kombinin yıllık bakımı, cihazın ömrünü uzatır ve faturayı düşürür. Uzman servis petekleri temizler, basıncı ayarlar ve gaz kaçağını kontrol eder. Kombinin yıllık bakımı, cihazın ömrünü uzatır ve faturayı düşürür. Uzman servis petekleri temizler, basıncı ayarlar ve gaz kaçağını kontrol eder. </p><script>window.pageScript = 1</script></article><footer>Telif hakkı</footer>'
  },
  // History text search: an article, and a login page with the same words.
  '/article': {
    title: 'Kombi rehberi',
    body: '<h1>Kombi rehberi</h1><p>Kombinin yıllık bakımı nasıl yapılır? Petek temizliği ve basınç ayarı adım adım anlatılıyor.</p>'
  },
  '/login-article': {
    title: 'Giriş',
    body: '<p>Petek temizliği hesabınıza giriş yapın, basınç ayarı üyelere özeldir ve uzun bir açıklama.</p><input type="password">'
  },
  // Cookie banners: which button was pressed lands in body[data-choice].
  '/cookie-known': {
    title: 'Known CMP',
    body: `<div id="onetrust-banner-sdk"><p>We use cookies.</p><button id="onetrust-accept-btn-handler" data-c="accept" onclick="document.body.dataset.choice=this.dataset.c">Accept</button><button id="onetrust-reject-all-handler" data-c="reject" onclick="document.body.dataset.choice=this.dataset.c">Reject All</button></div>`
  },
  '/cookie-late': {
    title: 'Late banner',
    body: `<script>setTimeout(() => { document.body.insertAdjacentHTML('beforeend', '<div class="kvkk-cerez-bildirimi"><p>Sitemizde çerezler kullanılır.</p><button data-c="accept" onclick="document.body.dataset.choice=this.dataset.c">Kabul et</button><button data-c="reject" onclick="document.body.dataset.choice=this.dataset.c">Tümünü reddet</button></div>') }, 800)</script>`
  },
  '/cookie-accept-only': {
    title: 'Accept only',
    body: `<div class="cookie-bar"><p>Bu site çerez kullanır.</p><button data-c="accept" onclick="document.body.dataset.choice=this.dataset.c">Kabul et</button></div>`
  },
  '/not-cookies': {
    title: 'Friend request',
    body: `<div role="dialog" class="privacy-box"><p>Ali seni arkadaş olarak eklemek istiyor.</p><button data-c="reject" onclick="document.body.dataset.choice=this.dataset.c">Reddet</button></div>`
  },
  // Dark mode for websites: a site that is dark by itself.
  '/dark-site': {
    title: 'Dark Site',
    body: '<style>body { background: #111; color: #eee }</style><h1>dark already</h1>'
  },
  // Site icons in the tab strip.
  // Spelling: one text box with room for a word.
  '/spelling': {
    title: 'Spelling',
    body: '<input id="w" style="font-size:40px;width:300px" spellcheck="true">'
  },
  // Load indicator: a web app that fetches its content after "loaded".
  '/web-app': {
    title: 'Web App',
    body: '<h1 id="app">loading</h1><script>addEventListener("load", () => setTimeout(() => fetch("/late-data").then((r) => r.text()).then((t) => { document.getElementById("app").textContent = t }), 50))</script>'
  },
  '/with-icon': {
    title: 'Icon Page',
    body: '<link rel="icon" href="/broken-icon.png"><link rel="icon" href="/icon.png"><h1>icon</h1>'
  },
  // Fire button login suggestion: a sign-in form that moves on to another page.
  '/login': {
    title: 'Sign in',
    body: '<form action="/second" method="get"><input id="user" name="user"><input id="pass" type="password"><button id="go">Sign in</button></form>'
  },
  // Screenshots: a page much taller than the window (full-page capture).
  '/tall': {
    title: 'Tall Page',
    body: '<div style="height:3000px;background:linear-gradient(#f00,#00f)">tall</div>'
  },
  // Page translation: English text with a link (its click handler must
  // survive), code and a "notranslate" part that must stay as they are.
  '/english': {
    title: 'English Page',
    body: `<h1>Welcome to the test page</h1>
      <p id="para">This is a page that you can read in your own language, and it is <a id="link" href="#x">easy to use</a> for all of the people who visit it.</p>
      <p>The weather is good today and the park is open for you and your family.</p>
      <pre id="code">const value = 1</pre>
      <p id="keep" class="notranslate">Teneke brand name</p>
      <script>document.getElementById('link').addEventListener('click', () => { window.linkClicks = (window.linkClicks || 0) + 1 })</script>`
  },
  '/turkish': {
    title: 'Türkçe Sayfa',
    body: `<p>Bu sayfa bir test sayfasıdır ve için çok daha kolay bir şekilde ile okunur. Her gün bu sayfada yeni bir şey var ama çok değil.</p>`
  },
  '/german': {
    title: 'Deutsche Seite',
    body: `<p>Dies ist eine Testseite. Das Wetter ist heute schön und der Park ist geöffnet.</p>
      <script>document.documentElement.lang = 'de'</script>`
  },
  '/unsaved': {
    title: 'Unsaved',
    body: `<script>addEventListener('beforeunload', (e) => { e.preventDefault(); e.returnValue = '' })</script>
      <input id="field"><p>has unsaved changes</p>`
  },
  // A plain form without a "leave page?" question (tab sleeping).
  '/form': { title: 'Form', body: '<input id="field">' },
  // Opens pop-ups as soon as it loads, without any click (pop-up spam).
  '/popup-auto': {
    title: 'Popup Auto',
    body: `<script>for (let i = 0; i < 5; i++) window.open('/second?n=' + i)</script>`
  },
  // Opens one pop-up by itself, a moment after loading (blocked pop-up mark).
  '/popup-once': {
    title: 'Popup Once',
    body: `<p>popup once</p><script>setTimeout(() => { window.open('/child') }, 300)</script>`
  },
  // Pop-ups opened by the user: links with target=_blank and window.open().
  '/opener': {
    title: 'Opener',
    body: `
      <a id="blank" href="/second" target="_blank">blank</a>
      <a id="noopener" href="/second?noopener" target="_blank" rel="noopener">noopener</a>
      <button id="open">open</button>
      <script>
        document.getElementById('open').onclick = () => { window.open('/child') }
        addEventListener('message', (e) => { window.received = e.data })
      </script>`
  },
  // A page with an ad element and a third-party "tracker" script (ad blocker).
  '/ads': {
    title: 'Ads',
    body: `<div class="ad-banner">AD</div><p class="content">content</p>
      <script>
        const s = document.createElement('script')
        s.src = 'http://ads.test-site.com:' + location.port + '/tracker.js'
        document.head.appendChild(s)
      </script>`
  },
  // Offline stand-ins for the two dual search engines.
  '/fake-ddg': { title: 'Fake DDG', body: '<h1>ddg results</h1>' },
  '/fake-google': { title: 'Fake Google', body: '<h1>google results</h1>' },
  // Talks back to the page that opened it (sign-in pop-ups work like this).
  '/child': {
    title: 'Child',
    body: `<script>window.opener && window.opener.postMessage('hello-from-child', '*')</script>`
  },
  // Site permissions the user is asked about. Every click starts at "asking".
  '/ask': {
    title: 'Ask',
    body: `
      <button id="notify">notify</button><button id="camera">camera</button>
      <button id="both">both</button><button id="read">read</button>
      <button id="fullscreen">fullscreen</button>
      <script>
        document.getElementById('fullscreen').onclick = () => document.documentElement.requestFullscreen()
        const ask = (key, start) => () => {
          window[key] = 'asking'
          start().then((value) => { window[key] = value }, (e) => { window[key] = 'error:' + e.name })
        }
        const media = (constraints) => () =>
          navigator.mediaDevices.getUserMedia(constraints).then((stream) => {
            stream.getTracks().forEach((track) => track.stop())
            return 'ok'
          })
        document.getElementById('notify').onclick = ask('notify', () => Notification.requestPermission())
        document.getElementById('camera').onclick = ask('camera', media({ video: true }))
        document.getElementById('both').onclick = ask('both', media({ video: true, audio: true }))
        document.getElementById('read').onclick = ask('read', () => navigator.clipboard.readText().then(() => 'ok'))
      </script>`
  },
  // Embeds another site (same server under the name "localhost") that asks
  // for the camera by itself; the page hands it the feature (allow="camera").
  '/framed': {
    title: 'Framed',
    body: `<p>framed</p><script>
        addEventListener('message', (e) => { window.frame = e.data })
        const frame = document.createElement('iframe')
        frame.allow = 'camera'
        frame.src = 'http://localhost:' + location.port + '/frame-camera'
        document.body.appendChild(frame)
      </script>`
  },
  '/frame-camera': {
    title: 'Frame Camera',
    body: `<script>
        navigator.mediaDevices.getUserMedia({ video: true }).then(
          (stream) => { stream.getTracks().forEach((track) => track.stop()); return 'ok' },
          (e) => 'error:' + e.name
        ).then((value) => { parent.postMessage(value, '*') })
      </script>`
  },
  // Buttons give Chromium a real user gesture (required by these permissions).
  '/permissions': {
    title: 'Permissions',
    body: `
      <button id="copy">copy</button><button id="read">read</button>
      <button id="fullscreen">fullscreen</button><button id="lock">lock</button>
      <script>
        const done = (key) => (value) => { window[key] = value }
        document.getElementById('copy').onclick = () =>
          navigator.clipboard.writeText('teneke-e2e').then(() => 'ok', (e) => 'error:' + e.name).then(done('copy'))
        document.getElementById('read').onclick = () =>
          navigator.clipboard.readText().then(() => 'ok', (e) => 'error:' + e.name).then(done('read'))
        document.getElementById('fullscreen').onclick = () =>
          document.documentElement.requestFullscreen().then(() => 'ok', (e) => 'error:' + e.name).then(done('fullscreen'))
        document.addEventListener('pointerlockchange', () => done('lock')(document.pointerLockElement ? 'ok' : 'released'))
        document.addEventListener('pointerlockerror', () => done('lock')('error'))
        document.getElementById('lock').onclick = () => document.body.requestPointerLock()
      </script>`
  }
}

export async function startTestSite(): Promise<TestSite> {
  const ranged: string[] = []
  const server: Server = createServer((req, res) => {
    // A file download (the name tries to escape the download folder).
    if (req.url === '/download.txt') {
      res.writeHead(200, {
        'Content-Type': 'text/plain; charset=utf-8',
        'Content-Disposition': 'attachment; filename="..\\..\\teneke-indirme.txt"'
      })
      res.end('teneke e2e download')
      return
    }
    // A slow download (2 MB in 64 KB steps every 100 ms, about 3 s) so the
    // panel can show progress and pause / resume / cancel can be tried.
    // 6 MB that a server sends at 1 MB/s per connection, in pieces on request
    // (Range) with a validator: what parallel downloading needs.
    if (req.url === '/ranged.bin') {
      const size = 6 * 1024 * 1024
      ranged.push(req.headers.range ?? 'none')
      const match = /bytes=(\d+)-(\d*)/.exec(req.headers.range ?? '')
      const start = match ? Number(match[1]) : 0
      const end = match?.[2] ? Number(match[2]) : size - 1
      const headers = {
        'Content-Type': 'application/octet-stream',
        'Accept-Ranges': 'bytes',
        ETag: '"ranged-1"',
        'Content-Disposition': 'attachment; filename="ranged.bin"',
        'Content-Length': String(end - start + 1)
      }
      res.writeHead(
        match ? 206 : 200,
        match
          ? { ...headers, 'Content-Range': `bytes ${String(start)}-${String(end)}/${String(size)}` }
          : headers
      )
      let at = start
      const timer = setInterval(() => {
        if (at > end || res.destroyed) {
          clearInterval(timer)
          res.end()
          return
        }
        const next = Math.min(end + 1, at + 100 * 1024)
        res.write(Buffer.alloc(next - at, 3))
        at = next
      }, 100)
      req.on('close', () => {
        clearInterval(timer)
      })
      return
    }
    // Content a web app asks for after its page loaded (answers in 2 s).
    if (req.url === '/late-data') {
      const timer = setTimeout(() => {
        res.writeHead(200, { 'Content-Type': 'text/plain' })
        res.end('ready')
      }, 2000)
      req.on('close', () => {
        clearTimeout(timer)
      })
      return
    }
    if (req.url === '/slow.bin') {
      const chunk = Buffer.alloc(64 * 1024, 7)
      const steps = 32
      res.writeHead(200, {
        'Content-Type': 'application/octet-stream',
        'Content-Length': String(chunk.length * steps),
        'Content-Disposition': 'attachment; filename="slow.bin"'
      })
      let sent = 0
      const timer = setInterval(() => {
        if (sent === steps || res.destroyed) {
          clearInterval(timer)
          res.end()
          return
        }
        sent++
        res.write(chunk)
      }, 100)
      req.on('close', () => {
        clearInterval(timer)
      })
      return
    }
    // Site icons: a real 1x1 PNG, and a "PNG" that is no image.
    if (req.url === '/icon.png' || req.url === '/broken-icon.png') {
      res.writeHead(200, { 'Content-Type': 'image/png' })
      res.end(req.url === '/icon.png' ? Buffer.from(TEST_ICON_PNG, 'base64') : 'not an image')
      return
    }
    if (req.url === '/tracker.js') {
      res.writeHead(200, { 'Content-Type': 'text/javascript' })
      res.end('window.trackerRan = true')
      return
    }
    // A "program" (dangerous type): must wait for the user's Keep / Delete.
    if (req.url === '/setup.exe') {
      res.writeHead(200, {
        'Content-Type': 'application/octet-stream',
        'Content-Disposition': 'attachment; filename="setup.exe"'
      })
      res.end('teneke e2e program')
      return
    }
    const page = PAGES[(req.url ?? '/').split('?')[0] ?? '/']
    if (!page) {
      res.writeHead(404).end('not found')
      return
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
    res.end(`<!doctype html><title>${page.title}</title>${page.body}`)
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address() as AddressInfo
  return {
    origin: `http://127.0.0.1:${String(port)}`,
    rangeRequests: () => [...ranged],
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((error) => {
          if (error) reject(error)
          else resolve()
        })
      })
  }
}

/**
 * HTTPS site with a self-signed certificate (made fresh by openssl for each
 * run, never stored in the repository): the browser must refuse it.
 * `requests` counts requests that actually reached the server.
 */
export async function startBadCertificateSite(): Promise<TestSite & { requests: () => number }> {
  const dir = mkdtempSync(join(tmpdir(), 'teneke-cert-'))
  const key = join(dir, 'key.pem')
  const cert = join(dir, 'cert.pem')
  execFileSync(
    'openssl',
    [
      'req',
      '-x509',
      '-newkey',
      'rsa:2048',
      '-nodes',
      '-keyout',
      key,
      '-out',
      cert,
      '-days',
      '1',
      '-subj',
      '/CN=127.0.0.1',
      '-addext',
      'subjectAltName=IP:127.0.0.1'
    ],
    { stdio: 'ignore' }
  )
  let requests = 0
  const server = createHttpsServer(
    { key: readFileSync(key), cert: readFileSync(cert) },
    (_req, res) => {
      requests++
      res.writeHead(200, { 'Content-Type': 'text/html' }).end('<title>Should not open</title>')
    }
  )
  rmSync(dir, { recursive: true, force: true })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address() as AddressInfo
  return {
    origin: `https://127.0.0.1:${String(port)}`,
    requests: () => requests,
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections()
        server.close(() => {
          resolve()
        })
      })
  }
}

let emptyList: string | null = null

/** An empty filter list file, written once per test process. */
function emptyFilterList(): string {
  if (emptyList === null) {
    emptyList = join(mkdtempSync(join(tmpdir(), 'teneke-empty-filters-')), 'filters.txt')
    writeFileSync(emptyList, '! no rules\n')
  }
  return emptyList
}

/**
 * Launches the built app (run `electron-vite build` first; `npm run test:e2e`
 * does) with its own throw-away profile: tests never see or change the
 * owner's real browsing data (cookies, logins), and they do not collide with
 * a Teneke the owner has open (the single-instance lock is per profile).
 */
export async function launchApp(
  options: {
    env?: Record<string, string>
    args?: string[]
    /** A profile folder kept across launches (the caller removes it). */
    profile?: string
    /** Download the real ad-block lists (compat tests); otherwise an empty local list. */
    onlineFilterLists?: boolean
  } = {}
): Promise<ElectronApplication> {
  const kept = options.profile
  const profile = kept ?? mkdtempSync(join(tmpdir(), 'teneke-e2e-'))
  const env: Record<string, string> = {}
  for (const [key, value] of Object.entries(process.env)) if (value !== undefined) env[key] = value
  // Offline by default: a fresh profile would otherwise download and load the
  // full ad-block lists right at startup (seen on CI 2026-11-15: the first
  // page of a test then hung "connecting" until the test gave up).
  if (options.onlineFilterLists !== true) env['TENEKE_E2E_FILTERS'] = emptyFilterList()
  const app = await electron.launch({
    args: ['.', `--user-data-dir=${profile}`, ...(options.args ?? [])],
    env: { ...env, ...options.env },
    timeout: 20_000
  })
  // The main process' log of this run, kept in test-results/main-logs (CI
  // uploads test-results when a test fails): rare failures leave evidence.
  const logDir = join('test-results', 'main-logs')
  mkdirSync(logDir, { recursive: true })
  const logFile = join(logDir, `${String(Date.now())}-${String(app.process().pid ?? 0)}.log`)
  const keep = (chunk: Buffer): void => {
    try {
      appendFileSync(logFile, chunk)
    } catch {
      // A log is only evidence; never fail a test over it.
    }
  }
  app.process().stdout?.on('data', keep)
  app.process().stderr?.on('data', keep)
  // 'close' fires after the app process exited, so no file is locked any more.
  // Synchronous on purpose: the test runner may exit right after the last test.
  app.once('close', () => {
    if (kept !== undefined) return
    try {
      rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
    } catch (error) {
      console.warn(`Could not remove test profile ${profile}:`, error)
    }
  })
  return app
}

/** Waits until a page matching `predicate` exists and returns it. */
async function findPage(
  app: ElectronApplication,
  predicate: (url: string) => boolean
): Promise<Page> {
  for (let attempt = 0; attempt < 100; attempt++) {
    const page = app.windows().find((p) => predicate(p.url()))
    if (page) return page
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
  throw new Error('Expected page did not appear')
}

export function uiPage(app: ElectronApplication): Promise<Page> {
  return findPage(app, (url) => url.startsWith('app://ui/'))
}

/** The (single, Phase 1) web content tab. */
export function contentPage(app: ElectronApplication): Promise<Page> {
  return findPage(app, (url) => url !== '' && !url.startsWith('app://'))
}

/**
 * URL of the web content tab as the main process sees it (source of truth).
 * Playwright's own page URL can read "" after a navigation was blocked.
 */
export function tabUrl(app: ElectronApplication): Promise<string> {
  return app.evaluate(({ webContents }) => {
    const tab = webContents.getAllWebContents().find((w) => !w.getURL().startsWith('app://'))
    return tab?.getURL() ?? ''
  })
}

/**
 * Real input, delivered like the operating system does (Playwright's own
 * mouse and keyboard go through CDP and skip Electron's input events, which
 * the pop-up blocker, split view focus and the shortcuts rely on).
 */
export async function sendInput(
  app: ElectronApplication,
  urlPrefix: string,
  events: Record<string, unknown>[]
): Promise<void> {
  await app.evaluate(
    ({ webContents }, { urlPrefix, events }) => {
      // Exact address first (".../" must not pick ".../opener").
      const all = webContents.getAllWebContents()
      const target =
        all.find((w) => w.getURL() === urlPrefix) ??
        all.find((w) => w.getURL().startsWith(urlPrefix))
      if (!target) throw new Error(`no web contents at ${urlPrefix}`)
      target.focus()
      for (const event of events) target.sendInputEvent(event as never)
    },
    { urlPrefix, events }
  )
}

/** A real mouse click in the middle of `selector` inside a web content page. */
export async function realClick(
  app: ElectronApplication,
  page: Page,
  selector: string,
  button = 'left'
): Promise<void> {
  const box = await page.locator(selector).boundingBox()
  if (!box) throw new Error(`${selector} is not visible`)
  const x = Math.round(box.x + box.width / 2)
  const y = Math.round(box.y + box.height / 2)
  await sendInput(app, page.url(), [
    { type: 'mouseDown', x, y, button, clickCount: 1 },
    { type: 'mouseUp', x, y, button, clickCount: 1 }
  ])
}

export function keyPress(keyCode: string, modifiers: string[]): Record<string, unknown>[] {
  return [
    { type: 'keyDown', keyCode, modifiers },
    { type: 'keyUp', keyCode, modifiers }
  ]
}

/**
 * The web content page (Playwright) at `url`: an exact match first (".../"
 * must not pick ".../opener"), else one whose address starts with `url`.
 */
export async function pageAt(app: ElectronApplication, url: string): Promise<Page> {
  for (let attempt = 0; attempt < 100; attempt++) {
    const pages = app.windows()
    const page = pages.find((p) => p.url() === url) ?? pages.find((p) => p.url().startsWith(url))
    if (page) return page
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
  throw new Error(`no page at ${url}`)
}

/** Types into the address bar like a user and presses Enter. */
export async function typeAddress(ui: Page, text: string): Promise<void> {
  const input = ui.getByLabel('Adres çubuğu')
  await input.click()
  await input.fill(text)
  await input.press('Enter')
}

/** Website views on screen (pages the UI draws, like the start page, are not views). */
export function visibleSiteViews(app: ElectronApplication): Promise<number> {
  return app.evaluate(({ BaseWindow, WebContentsView }) => {
    const win = BaseWindow.getAllWindows()[0]
    if (!win) return -1
    return win.contentView.children.filter(
      (view) =>
        view instanceof WebContentsView &&
        view.getVisible() &&
        !view.webContents.getURL().startsWith('app://')
    ).length
  })
}

/** Bounds of the active website view (where the UI draws its own pages too). */
export function siteViewBounds(
  app: ElectronApplication
): Promise<{ x: number; y: number; width: number; height: number } | null> {
  return app.evaluate(({ BaseWindow, WebContentsView }) => {
    const win = BaseWindow.getAllWindows()[0]
    const view = win?.contentView.children.find(
      (child) =>
        child instanceof WebContentsView && !child.webContents.getURL().startsWith('app://')
    )
    return view ? view.getBounds() : null
  })
}
