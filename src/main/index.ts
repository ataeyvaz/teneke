import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { app, BaseWindow, dialog, Menu, powerMonitor, screen, shell, webContents } from 'electron'
import { UI_ORIGIN } from '@shared/constants'
import { searchTemplateOf } from '@shared/settings'
import {
  AdBlocker,
  FILTERS_TEST_ENV,
  hostnameOf,
  isCoveredBy,
  withSiteBlocking
} from './blocker/AdBlocker'
import { parseListsInWorker } from './blocker/parse-in-worker'
import { PageShield } from './blocker/PageShield'
import { chooseSavePath, confirmKeepDangerous } from './downloads/download-dialogs'
import { DownloadManager } from './downloads/DownloadManager'
import { googleAiRule } from './sessions/google-ai'
import { HttpsUpgrader } from './sessions/https-upgrade'
import { RequestPipeline } from './sessions/request-pipeline'
import { NetworkActivity } from './tabs/network-quiet'
import { applySpellcheck } from './sessions/spellcheck'
import { DarkPages, isDarkFor, webHostOf, withSiteDark } from './tabs/dark-pages'
import { Vault } from './passwords/Vault'
import { PasswordService } from './passwords/PasswordService'
import { readImportFile } from './passwords/import-dialog'
import { KNOWN_SITES, lookalikeOf } from './safety/lookalike'
import { CookieBanners } from './blocker/cookie-banners'
import { BackupService } from './backup/BackupService'
import {
  chooseBackupOpenPath,
  chooseBackupSavePath,
  readBackupFile,
  writeBackupFile
} from './backup/backup-dialogs'
import { loginSite } from './fire/login-watch'
import { trackingParamsRule } from './sessions/tracking-params'
import { FireService } from './fire/FireService'
import { isProtected, withFireproof } from './fire/fire-policy'
import { hostResolverOptions, secureDnsTestTemplate } from './sessions/secure-dns'
import { searchPlaces } from './weather/geocoding'
import { SettingsStore } from './settings/SettingsStore'
import { openDatabase, type Database } from './storage/database'
import { buildDevCsp } from './app/csp'
import { registerAppProtocol, registerAppSchemePrivileges } from './app/protocol'
import { createMainWindow, type UiSource, type WindowDeps } from './app/window'
import type { SavedWindow } from './session/session-state'
import { IpcRouter } from './ipc/IpcRouter'
import { PermissionManager } from './permissions/PermissionManager'
import { PermissionPrompts } from './permissions/PermissionPrompts'
import { HistoryStore } from './history/HistoryStore'
import { BookmarkStore } from './bookmarks/BookmarkStore'
import { BookmarkImporter } from './bookmarks/BookmarkImporter'
import { chooseBookmarksHtmlPath } from './bookmarks/import-dialog'
import { ReadingListStore } from './reading/ReadingListStore'
import { autoUpdater } from 'electron-updater'
import { testEngine, Updater, UPDATE_TEST_ENV } from './updater/Updater'
import { IpcChannel } from '@shared/ipc'
import type { LookalikeWarning } from '@shared/lookalike'
import { SafeBrowsing, THREATS_TEST_ENV } from './safety/SafeBrowsing'
import { SessionRecorder, SessionStore } from './session/SessionRecorder'
import { WindowStateStore, windowPlacement } from './app/window-state'
import { historyCutoff } from './history/history-policy'

/** How often visits past the retention setting are deleted while running. */
const HISTORY_PRUNE_INTERVAL_MS = 6 * 60 * 60 * 1000
import { PermissionStore } from './permissions/PermissionStore'
import { SitePermissions } from './permissions/SitePermissions'
import { DisplayCaptureGate } from './permissions/display-capture-gate'
import { SessionManager } from './sessions/SessionManager'
import { WeatherService } from './weather/WeatherService'
import { createTranslator } from './translation/translation-service'
import { PageTranslation } from './translation/PageTranslation'

// --- Must happen before 'ready' -------------------------------------------
// Every renderer is sandboxed, even if a view forgets to ask for it.
app.enableSandbox()
registerAppSchemePrivileges()

// Safety net for ANY web contents (including ones we did not create on purpose):
// no <webview> tags, no native pop-up windows. Views override the window
// open handler with their own (stricter or tab-opening) rules.
app.on('web-contents-created', (_event, contents) => {
  contents.on('will-attach-webview', (event) => {
    event.preventDefault()
    console.warn('[security] Blocked <webview> attachment')
  })
  contents.setWindowOpenHandler(() => ({ action: 'deny' }))
})

// Certificate errors are NOT overridden: without preventDefault Electron
// rejects the connection. We only log it. (Warning page: Phase 4.)
// Electronegativity CERTIFICATE_ERROR_EVENT_JS_CHECK: reviewed - nothing is trusted here.
app.on('certificate-error', (_event, _contents, url, error) => {
  console.warn(`[security] Certificate error for ${url}: ${error}`)
})

const sessions = new SessionManager(new PermissionManager(), new DisplayCaptureGate())

/**
 * The user's database in the profile folder. If it cannot be opened (damaged,
 * locked), the browser still starts with a temporary in-memory one: settings
 * then fall back to their defaults for this run, and the problem is logged.
 */
function openUserDatabase(): Database {
  const file = join(app.getPath('userData'), 'teneke.db')
  try {
    return openDatabase(file)
  } catch (error) {
    console.error(`[storage] Could not open ${file}; using a temporary database:`, error)
    return openDatabase(':memory:')
  }
}

/**
 * "İndirme klasörü" in the settings: the folder is picked in the OS dialog
 * (the UI never sends a path), then stored like any other setting.
 */
async function chooseDownloadDirectory(parent: BaseWindow, settings: SettingsStore): Promise<void> {
  const current = settings.get().downloadDirectory
  const result = await dialog.showOpenDialog(parent, {
    title: 'İndirme klasörünü seç',
    ...(current === null ? {} : { defaultPath: current }),
    properties: ['openDirectory', 'createDirectory']
  })
  const [folder] = result.filePaths
  if (result.canceled || folder === undefined) return
  settings.set('downloadDirectory', folder)
}

/** e2e: a local filter list instead of downloading (ignored when packaged). */
function testFilterList(): string | null {
  const path = process.env[FILTERS_TEST_ENV]
  if (app.isPackaged || path === undefined) return null
  try {
    return readFileSync(path, 'utf8')
  } catch (error) {
    console.warn('[blocker] Test filter list unreadable:', error)
    return null
  }
}

function resolveUiSource(): UiSource {
  const devServerUrl = process.env['ELECTRON_RENDERER_URL']
  if (!app.isPackaged && devServerUrl) {
    return { url: devServerUrl, origin: new URL(devServerUrl).origin, isDev: true }
  }
  return { url: `${UI_ORIGIN}/index.html`, origin: UI_ORIGIN, isDev: false }
}

function prepareUiSession(ui: UiSource): void {
  if (ui.isDev) {
    // Dev server responses get the (slightly relaxed) dev CSP as a header.
    // Electronegativity CSP_GLOBAL_CHECK: reviewed - dev server only; packaged builds
    // use UI_CSP_PRODUCTION (no inline, no eval). See tests/unit/csp.test.ts.
    const csp = buildDevCsp(ui.origin)
    sessions.uiSession.webRequest.onHeadersReceived(
      { urls: [`${ui.origin}/*`] },
      (details, callback) => {
        callback({
          responseHeaders: { ...details.responseHeaders, 'Content-Security-Policy': [csp] }
        })
      }
    )
  } else {
    registerAppProtocol(sessions.uiSession, join(__dirname, '../renderer'))
  }
}

// --- Single instance --------------------------------------------------------
if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  // The database and the settings are read before Chromium starts: some
  // settings are startup switches that cannot change while it runs.
  const db = openUserDatabase()
  const settings = new SettingsStore(db)
  // "Hızlı indirme" (owner decision 2026-11-12: measure, then a setting that
  // is off by default). Measured 2026-11-15: Chromium's own parallel
  // downloading works in Electron 45 (3 connections, 2.4x faster from a
  // server that limits each connection; no harm from servers without ranges).
  if (settings.get().parallelDownloads) {
    app.commandLine.appendSwitch('enable-features', 'ParallelDownloading')
  }

  app.on('second-instance', () => {
    const [win] = BaseWindow.getAllWindows()
    if (win) {
      if (win.isMinimized()) win.restore()
      win.focus()
    }
  })

  app
    .whenReady()
    .then(() => {
      // Site permissions (camera, microphone...): remembered answers come
      // from the database; anything undecided is asked in the question bar
      // of the window showing the tab.
      const permissionStore = new PermissionStore(db)
      const sitePermissions = new SitePermissions(permissionStore)
      const prompts = new PermissionPrompts(sitePermissions, permissionStore)
      sessions.setGlobalPrivacyControl(() => settings.get().globalPrivacyControl)
      sessions.init(sitePermissions)
      // No default Electron menu bar (File/Edit/View/Window): its shortcuts
      // (reload, DevTools) would bypass ours. macOS needs a menu for
      // copy/paste, so it gets its own one later (Phase 7).
      if (process.platform !== 'darwin') Menu.setApplicationMenu(null)
      const ui = resolveUiSource()
      prepareUiSession(ui)
      // Browsing history: visits older than the setting allows are deleted at
      // startup, every few hours and when the setting changes.
      const history = new HistoryStore(db)
      const bookmarks = new BookmarkStore(db)
      const readingList = new ReadingListStore(db)
      // Session restore: the tabs of last time (owner decision 2026-11-15: on
      // by default). Read once at startup, then kept up to date.
      const sessionStore = new SessionStore(db)
      const windowStateStore = new WindowStateStore(db)
      const savedSession = settings.get().restoreSession ? sessionStore.load() : null
      const sessionRecorder = new SessionRecorder(sessionStore, () => settings.get().restoreSession)
      app.on('before-quit', () => {
        sessionRecorder.save()
      })
      const pruneHistory = (): void => {
        const cutoff = historyCutoff(settings.get().historyDays, Date.now())
        if (cutoff === null) return
        try {
          const removed = history.prune(cutoff)
          if (removed > 0) console.info(`[history] ${String(removed)} old visits deleted`)
        } catch (error) {
          console.warn('[history] Deleting old visits failed:', error)
        }
      }
      pruneHistory()
      setInterval(pruneHistory, HISTORY_PRUNE_INTERVAL_MS).unref()
      let historyDays = settings.get().historyDays
      settings.subscribe((current) => {
        // Turned off: the saved session is deleted right away.
        if (!current.restoreSession) sessionRecorder.save()
        if (current.historyDays === historyDays) return
        historyDays = current.historyDays
        pruneHistory()
      })
      const place = settings.get().weather.place
      const weather = new WeatherService(sessions.servicesSession, place.latitude, place.longitude)
      if (settings.get().weather.enabled) weather.start()
      settings.subscribe((current, changed) => {
        if (changed !== 'weather') return
        weather.setPlace(current.weather.place.latitude, current.weather.place.longitude)
        if (current.weather.enabled) weather.start()
        else weather.pause()
      })
      // Encrypted DNS: applied now and whenever the setting changes.
      const dohTestTemplate = secureDnsTestTemplate(app.isPackaged, process.env)
      const applySecureDns = (): void => {
        try {
          app.configureHostResolver(hostResolverOptions(settings.get().secureDns, dohTestTemplate))
        } catch (error) {
          console.error('[dns] Could not apply the encrypted DNS setting:', error)
        }
      }
      applySecureDns()
      settings.subscribe((_current, changed) => {
        if (changed === 'secureDns') applySecureDns()
      })
      // Spelling check in websites' text boxes (private windows apply it too).
      applySpellcheck(sessions.contentSession, settings.get().spellcheck)
      settings.subscribe((current, changed) => {
        if (changed === 'spellcheck') applySpellcheck(sessions.contentSession, current.spellcheck)
      })
      // Settings that act on every website request.
      // One pipeline: Electron allows a single webRequest listener per session.
      const requests = new RequestPipeline()
      // Privacy dashboard: what the blocker cancelled on each page (memory only).
      const shield = new PageShield()
      const blocker = new AdBlocker({
        isEnabled: () => settings.get().adBlocker.enabled,
        isAllowedSite: (host) => isCoveredBy(host, settings.get().adBlocker.allowedSites),
        cachePath: join(app.getPath('userData'), 'filter-lists.bin'),
        fetch: (url) => sessions.servicesSession.fetch(url),
        testFilters: testFilterList(),
        parseLists: parseListsInWorker,
        onBlocked: (contentsId, url) => {
          shield.noteBlocked(contentsId, url)
        }
      })
      void blocker.load()
      // Dark mode for websites: a stylesheet per page, changed without a reload.
      const darkPages = new DarkPages((pageUrl) => {
        const host = webHostOf(pageUrl)
        return host !== null && isDarkFor(settings.get().darkPages, host)
      })
      // Cookie banners answered "reject" (not where the user turned the
      // ad blocker off: such a site needs to work as it is).
      const cookieBanners = new CookieBanners((pageUrl) => {
        const host = webHostOf(pageUrl)
        return (
          host !== null &&
          settings.get().cookieBanners &&
          !isCoveredBy(host, settings.get().adBlocker.allowedSites)
        )
      })
      app.on('web-contents-created', (_event, contents) => {
        if (sessions.isWebSession(contents.session)) {
          blocker.attach(contents)
          cookieBanners.attach(contents)
          shield.track(contents)
          darkPages.attach(contents)
        }
      })
      settings.subscribe((_current, changed) => {
        if (changed !== 'darkPages') return
        for (const contents of webContents.getAllWebContents()) {
          if (sessions.isWebSession(contents.session)) darkPages.update(contents)
        }
      })
      // Deceptive / malicious sites: checked first, against lists kept on this
      // computer (owner decision 2026-11-15); stopped pages show a warning.
      const safeBrowsing = new SafeBrowsing({
        enabled: () => settings.get().safeBrowsing,
        directory: join(app.getPath('userData'), 'Safe Browsing'),
        fetchList: async (url, etag) => {
          const response = await sessions.servicesSession.fetch(url, {
            signal: AbortSignal.timeout(10 * 60 * 1000),
            credentials: 'omit',
            headers: etag === null ? {} : { 'If-None-Match': etag }
          })
          return {
            status: response.status,
            text: response.status === 200 ? await response.text() : '',
            etag: response.headers.get('etag')
          }
        }
      })
      void safeBrowsing.start(app.isPackaged ? undefined : process.env[THREATS_TEST_ENV])
      // Load indicator: when each page last made a request (never decides).
      const networkActivity = new NetworkActivity()
      requests.addBeforeRequest('network-activity', (details) => {
        networkActivity.touch(details.webContentsId)
        return null
      })
      requests.addObserver('network-activity', {
        onCompleted: (details) => {
          networkActivity.touch(details.webContentsId)
        },
        onErrorOccurred: (details) => {
          networkActivity.touch(details.webContentsId)
        }
      })
      requests.addBeforeRequest('safe-browsing', safeBrowsing.rule)
      requests.addBeforeRequest('ad-blocker', blocker.rule)
      requests.addHeadersReceived('ad-blocker', blocker.headersRule)
      const httpsUpgrader = new HttpsUpgrader(() => settings.get().httpsOnly)
      requests.addBeforeRequest('https-only', httpsUpgrader.rule)
      requests.addObserver('https-only', httpsUpgrader.observer)
      requests.addBeforeRequest(
        'tracking-params',
        trackingParamsRule(() => settings.get().stripTrackingParams)
      )
      requests.addBeforeRequest(
        'google-ai',
        googleAiRule(() => settings.get().hideGoogleAi)
      )
      requests.install(sessions.contentSession)
      const downloads = new DownloadManager({
        session: sessions.contentSession,
        pendingDirectory: join(app.getPath('userData'), 'Pending Downloads'),
        downloadDirectory: () => settings.get().downloadDirectory,
        confirmKeep: confirmKeepDangerous,
        chooseSavePath,
        openPath: (path) => shell.openPath(path),
        showItemInFolder: (path) => {
          shell.showItemInFolder(path)
        }
      })
      downloads.install()
      // Fire button: normal windows' browsing data (private windows have their own).
      const fire = new FireService({
        session: sessions.contentSession,
        history,
        fireproof: () => settings.get().fireproofSites,
        clearDownloads: () => {
          downloads.clearFinished()
        }
      })
      // On-device page translation (process starts on first use).
      const translator = createTranslator(sessions.servicesSession)
      const pageTranslation = new PageTranslation(
        translator,
        () => settings.get().translationTarget
      )

      // Right-click "turn the ad blocker off / on for this site".
      const siteAdBlock = (
        pageUrl: string
      ): { blocked: boolean; setBlocked: (on: boolean) => void } | null => {
        const host = hostnameOf(pageUrl)
        if (host === null || !settings.get().adBlocker.enabled) return null
        return {
          blocked: !isCoveredBy(host, settings.get().adBlocker.allowedSites),
          setBlocked: (on) => {
            const current = settings.get().adBlocker
            settings.set('adBlocker', {
              ...current,
              allowedSites: withSiteBlocking(current.allowedSites, host, on)
            })
          }
        }
      }

      // Right-click "protect this site from the fire button".
      const siteFireproof = (
        pageUrl: string
      ): { protected: boolean; setProtected: (on: boolean) => void } | null => {
        const host = hostnameOf(pageUrl)
        if (host === null) return null
        return {
          protected: isProtected(host, settings.get().fireproofSites),
          setProtected: (on) => {
            settings.set('fireproofSites', withFireproof(settings.get().fireproofSites, host, on))
          }
        }
      }

      // Right-click "dark mode on / off for this site".
      const siteDarkMode = (
        pageUrl: string
      ): { dark: boolean; setDark: (on: boolean) => void } | null => {
        const host = webHostOf(pageUrl)
        if (host === null) return null
        return {
          dark: isDarkFor(settings.get().darkPages, host),
          setDark: (on) => {
            settings.set('darkPages', withSiteDark(settings.get().darkPages, host, on))
          }
        }
      }

      // Automatic updates from the GitHub releases: the packaged app only (and
      // a stand-in for e2e tests of the toolbar mark).
      const updateTest = app.isPackaged ? undefined : process.env[UPDATE_TEST_ENV]
      const updater =
        app.isPackaged || updateTest !== undefined
          ? new Updater(updateTest === undefined ? autoUpdater : testEngine(updateTest), {
              onReady: (version) => {
                for (const contents of webContents.getAllWebContents()) {
                  if (contents.getURL().startsWith(`${ui.origin}/`)) {
                    contents.send(IpcChannel.updateReady, version)
                  }
                }
              },
              ...(updateTest === undefined ? {} : { firstCheckMs: 500 })
            })
          : null
      updater?.start()
      // Password vault (owner decisions 2026-11-17): opened with the master
      // password when first needed; locked again when Teneke closes (the key
      // lives only in memory) and when Windows locks or goes to sleep.
      const vault = new Vault(db)
      const passwords = new PasswordService(vault, {
        readImportFile: (parent) => readImportFile(parent as BaseWindow)
      })
      powerMonitor.on('lock-screen', () => {
        vault.lock()
      })
      powerMonitor.on('suspend', () => {
        vault.lock()
      })
      // Look-alike guard: sites the user trusts are those with a saved
      // password or a bookmark, plus well-known ones (all on this computer).
      const lookalikeFor = (pageUrl: string): LookalikeWarning | null => {
        if (!settings.get().lookalikeGuard) return null
        let hostname: string
        try {
          const url = new URL(pageUrl)
          if (url.protocol !== 'https:' && url.protocol !== 'http:') return null
          hostname = url.hostname
        } catch {
          return null
        }
        const sites = new Set<string>(KNOWN_SITES)
        for (const address of [
          ...vault.savedOrigins(),
          ...bookmarks.list().map((entry) => entry.url)
        ]) {
          try {
            const site = loginSite(new URL(address).hostname)
            if (site !== null) sites.add(site)
          } catch {
            // Not an address: nothing to trust.
          }
        }
        return lookalikeOf(hostname, [...sites], settings.get().lookalikeTrusted)
      }
      // Searching the history by page text: never login pages (checked in the
      // page), sites with a saved password, banks / e-mail / well-known
      // accounts, state sites (.gov.tr) — their pages hold private details.
      const pageTextAllowed = (pageUrl: string): boolean => {
        if (!settings.get().historyTextSearch) return false
        let url: URL
        try {
          url = new URL(pageUrl)
        } catch {
          return false
        }
        const site = loginSite(url.hostname)
        if (site === null || KNOWN_SITES.includes(site) || site.endsWith('.gov.tr')) return false
        return !vault.savedOrigins().some((origin) => origin === url.origin)
      }
      settings.subscribe((current, changed) => {
        if (changed === 'historyTextSearch' && !current.historyTextSearch) history.clearPageText()
      })
      // Bookmarks from Chrome (owner decision 2026-11-17): its file on this
      // computer, read only; when following, checked again on every start.
      const bookmarkImport = new BookmarkImporter({
        store: bookmarks,
        localAppData: process.env.LOCALAPPDATA ?? join(app.getPath('home'), 'AppData', 'Local'),
        chooseHtmlFile: (parent) => chooseBookmarksHtmlPath(parent as BaseWindow),
        following: () => settings.get().chromeBookmarksFollow
      })
      setTimeout(() => {
        void bookmarkImport.followAtStartup()
      }, 5000)
      const backup = new BackupService({
        bookmarks,
        readingList,
        settings,
        vault,
        chooseSavePath: (parent) => chooseBackupSavePath(parent as BaseWindow, new Date()),
        chooseOpenPath: (parent) => chooseBackupOpenPath(parent as BaseWindow),
        writeFile: writeBackupFile,
        readFile: readBackupFile
      })
      const ipc = new IpcRouter(ui.origin, {
        updates: updater,
        passwords,
        backup,
        bookmarkImport,
        searchTemplate: () => searchTemplateOf(settings.get().searchEngine),
        settings: () => settings.get(),
        setSetting: (key, value) => settings.set(key, value),
        chooseDownloadDirectory: (parent) => chooseDownloadDirectory(parent, settings),
        searchWeatherPlaces: (query) => searchPlaces(sessions.servicesSession, query),
        downloads: () => downloads.list(),
        downloadAction: (action, id) => downloads.act(action, id),
        clearDownloads: () => {
          downloads.clearFinished()
        },
        history,
        bookmarks,
        readingList,
        fire,
        sitePermissions: () => prompts.entries(),
        forgetSitePermission: (site, kind) => prompts.forget(site, kind)
      })
      ipc.register()
      app.on('will-quit', () => {
        updater?.stop()
        sessionRecorder.stop()
        safeBrowsing.stop()
        weather.stop()
        downloads.dispose()
        translator.dispose()
        try {
          db.close()
        } catch (error) {
          console.warn('[storage] Closing the database failed:', error)
        }
      })
      const normalWindow = (restore: SavedWindow | null): void => {
        createMainWindow(windowDeps, {
          prompts,
          history,
          session: { recorder: sessionRecorder, restore },
          privateSession: null,
          saveWindowState: (state) => {
            windowStateStore.save(state)
          }
        })
      }
      // Ctrl+Shift+N: its own in-memory session with every rule of the
      // websites' session (requests, blocker, downloads, permissions); its
      // permission answers are kept only for the window (owner decision
      // 2026-11-14: never the normal ones). Emptied when the window closes.
      const openPrivateWindow = (): void => {
        const privateStore = new PermissionStore(openDatabase(':memory:'))
        const privateSite = new SitePermissions(privateStore)
        const privatePrompts = new PermissionPrompts(privateSite, privateStore)
        const ses = sessions.createPrivateSession(privateSite)
        requests.install(ses)
        applySpellcheck(ses, settings.get().spellcheck)
        downloads.watch(ses)
        const win = createMainWindow(windowDeps, {
          prompts: privatePrompts,
          history: null,
          session: null,
          privateSession: ses,
          saveWindowState: null
        })
        win.on('closed', () => {
          void sessions.disposePrivateSession(ses)
        })
      }
      const windowDeps: WindowDeps = {
        sessions,
        ipc,
        ui,
        weather,
        settings,
        downloads,
        httpsFallback: httpsUpgrader,
        safeBrowsing,
        siteAdBlock,
        siteFireproof,
        siteDarkMode,
        vault,
        passwords,
        lookalikeFor,
        pageTextAllowed,
        shield,
        networkActivity,
        bookmarks,
        readingList,
        pageTranslation,
        openPrivateWindow,
        fire,
        windowPlacement: () =>
          windowPlacement(
            windowStateStore.load(),
            screen.getAllDisplays().map((display) => display.workArea),
            screen.getPrimaryDisplay().workArea
          )
      }
      normalWindow(savedSession?.windows[0] ?? null)
      // More windows were open last time: each comes back with its tabs.
      for (const restore of savedSession?.windows.slice(1) ?? []) normalWindow(restore)

      // macOS: re-create a window when the dock icon is clicked.
      app.on('activate', () => {
        if (BaseWindow.getAllWindows().length === 0) {
          normalWindow(null)
        }
      })
    })
    .catch((error: unknown) => {
      console.error('[app] Startup failed:', error)
      app.quit()
    })

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit()
  })
}
