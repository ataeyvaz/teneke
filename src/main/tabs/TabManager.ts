import type { TabTranslation, TranslateAction, TranslationLanguage } from '@shared/translation'
import { toggleReader } from '../reading/reader-mode'
import {
  clipboard,
  dialog,
  Menu,
  WebContentsView,
  type BaseWindow,
  type Rectangle,
  type Session
} from 'electron'
import type {
  Threat,
  LoadPhase,
  PageArea,
  Rect,
  SplitPair,
  TabList,
  TabLoadError,
  TabState,
  TabSummary,
  UiPanel
} from '@shared/ipc'
import { orderPair, splitLayout } from './split-layout'
import { FaviconLoader } from './favicons'
import { ASSISTANT_URL, isAssistantUrl } from './assistant'
import { settleDelay, type NetworkActivity } from './network-quiet'
import { decodeInPage } from './page-icon-decode'
import type { CapturePane, CaptureSource } from '../capture/ScreenCapture'
import { contentWebPreferences } from '../app/web-preferences'
import { buildContextMenu } from '../app/context-menu'
import { attachShortcuts, tabDigitOf, type ShortcutAction } from '../app/shortcuts'
import { guardWebContentNavigation } from '../app/navigation-guard'
import { classifyWebNavigation, searchUrl, type AddressInput } from '../app/url-policy'
import type { DualSearchTemplates } from '../app/dual-search-config'
import type { NavigationTarget } from '../ipc/IpcRouter'
import { googleTranslateUrl, type PageTranslation } from '../translation/PageTranslation'
import { isActivatingInput, PopupGate } from './popup-gate'
import { siteOf } from '../permissions/permission-policy'
import { isFragmentChange } from '../history/history-policy'
import { savableHistory, type SavedTab, type SavedWindow } from '../session/session-state'
import { nextZoom, type FindResult, type ZoomAction } from '@shared/page-tools'
import { isTypingInput, shouldSleep } from './tab-sleep'
import {
  activeAfterClose,
  ClosedTabStack,
  cycle,
  idForNumberKey,
  insertIndexForChild,
  moveTo
} from './tab-order'

interface Tab {
  id: number
  view: WebContentsView
  /** Set after a failed main-frame load; cleared by the next navigation. */
  error: TabLoadError | null
  /** Last committed address, kept for "reopen closed tab". */
  lastUrl: string
  /** The user asked to close this tab (it may still be asking beforeunload). */
  closeRequested: boolean
  /** Stage of the current main-page load (toolbar load indicator). */
  phase: LoadPhase
  /** Waiting for the page's requests to go quiet before "done" (network-quiet.ts). */
  settleTimer: ReturnType<typeof setTimeout> | null
  /** Tab this one was opened from (link, pop-up), for placing it next to it. */
  openerId: number | null
  /** Allows pop-ups only right after the user clicked or typed in the page. */
  popupGate: PopupGate
  /** HTTPS-only: the http:// address offered after a failed upgrade. */
  httpFallbackUrl: string | null
  /** Tab sleeping: set while the page is unloaded to free memory. */
  asleep: SleepingPage | null
  /** On screen at the last layout (active tab or a split pane). */
  shown: boolean
  /** When the tab was last on screen (or opened), ms since epoch. */
  lastShownAt: number
  /** The user typed into the page since it loaded (never put it to sleep). */
  typedInto: boolean
  /** The history visit of the page shown (its title is filled in later). */
  visitId: number | null
  visitUrl: string | null
  /** Pop-ups this page tried to open without a click (count, and the last address). */
  blockedPopups: number
  lastBlockedPopup: string | null
  /**
   * Opened by a page (target=_blank, window.open). Such a tab never shows the
   * start page: its blank document may be filled in by the opener.
   */
  fromPage: boolean
  /** Showed the start page at the last check (layout changes when it flips). */
  onStartPage: boolean
  /** Hidden by the user: not in the strip, skipped by Ctrl+Tab and Ctrl+1..9. */
  hidden: boolean
  /**
   * A new tab's blank start page is still loading, and an address the user
   * asked for meanwhile waits for it (see openTab): loading it on top of the
   * unfinished blank page could let the blank page win.
   */
  blankLoading: boolean
  queuedUrl: string | null
  /** The fire button reloads the page: that reload is no new visit in the history. */
  skipVisit: boolean
  /** Site icon for the strip (a PNG data: address made by main), or null. */
  favicon: string | null
  /** Counts icon loads, so a slow answer for an earlier page is dropped. */
  faviconRequest: number
}

/** Address of a new tab that shows the browser's start page. */
export const START_PAGE_URL = 'about:blank'

/** An address typed while a new tab's blank page loads waits at most this long. */
const BLANK_WAIT_MS = 1500

/** What a sleeping tab keeps to come back exactly where it was. */
interface SleepingPage {
  entries: Electron.NavigationEntry[]
  index: number
  title: string
  url: string
}

/** HTTPS-only mode hooks (HttpsUpgrader). */
export interface HttpsFallback {
  fallbackFor(webContentsId: number, failedUrl: string): string | null
  allowHttp(webContentsId: number, httpUrl: string): void
  forget(webContentsId: number): void
}

/** Where a new tab goes and whether it becomes the active one. */
interface TabPlacement {
  background: boolean
  openerId: number | null
}

export interface TabManagerOptions {
  window: BaseWindow
  contentSession: Session
  /** The home page setting (an http(s) address). */
  homepage: () => string
  /**
   * Address a new tab (Ctrl+T, "+") opens: START_PAGE_URL for the start page,
   * or the home page. Defaults to the home page.
   */
  newTabUrl?: () => string
  /** The dual search setting (searches open DuckDuckGo and Google side by side). */
  isDualSearchEnabled: () => boolean
  /** The two engines of dual search (left, right). */
  dualSearchTemplates: DualSearchTemplates
  onActiveStateChange: (state: TabState) => void
  /** The tab strip changed (a tab opened, closed, moved, or its title/loading changed). */
  onTabListChange?: (list: TabList) => void
  /** A page entered/left HTML fullscreen (e.g. a video player). */
  onHtmlFullscreenChange?: (fullscreen: boolean) => void
  /** Asked to focus the address bar (a UI concern). */
  onFocusAddress?: () => void
  /** F1 / Ctrl+H: asked to show one of the UI's panels (a UI concern). */
  onOpenPanel?: (panel: UiPanel) => void
  /** The search in the active tab found something (find bar). */
  onFindResult?: (result: FindResult) => void
  /**
   * Ctrl+D / Ctrl+Shift+B / Ctrl+Shift+N: bookmark the page / switch the
   * bookmark bar / open a private window (window concerns).
   */
  onWindowShortcut?: (action: 'bookmark' | 'bookmarkBar' | 'privateWindow') => void
  /**
   * A page was visited (main frame committed, or an in-page navigation to
   * another address): returns the visit's id, or null when not recorded.
   * Not given for the private window.
   */
  recordVisit?: (url: string, title: string) => number | null
  /** The title of visit `id` became known. */
  visitTitle?: (id: number, title: string) => void
  /** The user closed the last tab; the window should close (Chrome behaviour). */
  onLastTabClosed?: () => void
  /**
   * Load indicator: when this page last made a request (network-quiet.ts);
   * without it the indicator turns green on Chromium's "loaded".
   */
  networkActivity?: Pick<NetworkActivity, 'lastActivity' | 'forget'>
  /** Real input in a page: the event type and, for keys, the key ("Enter"). */
  onPageInput?: (type: string, key: string | undefined, contents: Electron.WebContents) => void
  /** A tab's page (web contents) was created, or replaced after sleep (password manager). */
  onPageCreated?: (contents: Electron.WebContents) => void
  /** The user agent a site gets (SessionManager.userAgentFor). */
  userAgentFor?: (url: string) => string
  /** HTTPS-only mode: failed upgrades offer "continue over HTTP". */
  httpsFallback?: HttpsFallback
  /** Deceptive / malicious site check (SafeBrowsing). */
  safeBrowsing?: {
    threatFor(webContentsId: number, failedUrl: string): Threat | null
    allow(url: string): void
    forget(webContentsId: number): void
  }
  /**
   * Ad blocker state for a page's site (right-click menu); null when the
   * blocker is off or the page is not a website.
   */
  siteAdBlock?: (pageUrl: string) => { blocked: boolean; setBlocked: (on: boolean) => void } | null
  /** Fire button: whether this page's site is protected, with a switch (null: no menu item). */
  siteFireproof?: (
    pageUrl: string
  ) => { protected: boolean; setProtected: (on: boolean) => void } | null
  /**
   * Dark mode for websites: whether this page's site is shown dark, with a
   * switch (right-click menu; applied without a reload). null: no menu item.
   */
  siteDarkMode?: (pageUrl: string) => { dark: boolean; setDark: (on: boolean) => void } | null
  /** Tab sleeping: hidden tabs are unloaded after this many ms (0 = never). */
  sleepAfterMs?: () => number
  /** The page in this tab (webContents id) was let use the camera or microphone. */
  holdsMedia?: (contentsId: number) => boolean
  /** The user allowed this site (origin) to open pop-ups without a click. */
  popupsAllowed?: (site: string) => boolean
  /** Something the toolbar shows about a page changed (blocked pop-ups). */
  onSiteStatusChange?: () => void
  /** Page translation (address bar button); null = not offered. */
  pageTranslation?: PageTranslation | null
  /** Language pages are translated into (also for Google Translate). */
  translationTarget?: () => TranslationLanguage
}

const noop = (): void => undefined

/** Owns the web content views (tabs) of one window. */
export class TabManager implements NavigationTarget, CaptureSource {
  private tabs: Tab[] = []
  private activeTabId: number | null = null
  /** Tab currently in HTML fullscreen, if any. */
  private fullscreenTabId: number | null = null
  /** Called once every tab has closed after requestCloseAll(). */
  private onAllClosed: (() => void) | null = null
  private nextId = 1
  private contentBounds: Rectangle = { x: 0, y: 0, width: 0, height: 0 }
  private readonly closedTabs = new ClosedTabStack()
  /** Two tabs side by side; the active tab is the focused one of them. */
  private split: SplitPair | null = null
  /** The settings panel (drawn by the UI view) covers the page area. */
  private settingsPanelOpen = false
  /** A screenshot selection is on: the UI draws a frozen picture of the pages. */
  private captureFrozen = false
  /** Last page area sent to the UI (it draws start pages, ring, panels there). */
  private lastArea = ''
  private sleepTimer: NodeJS.Timeout | null = null
  /** The page being searched by the find bar. */
  private findContents: Electron.WebContents | null = null
  /** The tabs as they were when closing them all started (session restore). */
  private closingSnapshot: SavedWindow | null = null
  private readonly window: BaseWindow
  private readonly options: Required<TabManagerOptions>
  private readonly favicons: FaviconLoader

  constructor(options: TabManagerOptions) {
    this.window = options.window
    this.options = {
      onTabListChange: noop,
      onHtmlFullscreenChange: noop,
      onFocusAddress: noop,
      onOpenPanel: noop,
      onWindowShortcut: noop,
      onFindResult: noop,
      recordVisit: () => null,
      visitTitle: noop,
      onLastTabClosed: noop,
      onPageInput: noop,
      onPageCreated: noop,
      userAgentFor: (): string => '',
      httpsFallback: { fallbackFor: () => null, allowHttp: noop, forget: noop },
      safeBrowsing: { threatFor: () => null, allow: noop, forget: noop },
      siteAdBlock: () => null,
      siteFireproof: () => null,
      siteDarkMode: () => null,
      sleepAfterMs: () => 0,
      holdsMedia: () => false,
      popupsAllowed: () => false,
      onSiteStatusChange: noop,
      pageTranslation: null,
      networkActivity: { lastActivity: () => null, forget: noop },
      translationTarget: () => 'tr',
      newTabUrl: options.homepage,
      ...options
    }
    const contentSession = this.options.contentSession
    this.favicons = new FaviconLoader({
      fetch: (url, signal) => contentSession.fetch(url, { credentials: 'omit', signal })
    })
    this.scheduleSleepCheck()
  }

  /**
   * Opens `url` (an already-validated http(s) URL) in a new tab, active unless
   * `background` (link opened from the context menu).
   */
  openTab(url: string, placement: TabPlacement = { background: false, openerId: null }): number {
    const view = this.createContentView()
    const tab = this.addTab(view, url, placement)
    if (url === START_PAGE_URL) {
      // Measured 2026-11-15: an address loaded while the blank page is still
      // committing could be lost (the tab stayed blank). It waits instead —
      // for the blank page to stop loading, or at most BLANK_WAIT_MS (seen
      // on CI: the tab stuck "loading" with the address never loaded).
      tab.blankLoading = true
      let released = false
      const release = (why: string): void => {
        if (released) return
        released = true
        clearTimeout(fallback)
        tab.blankLoading = false
        const queued = tab.queuedUrl
        tab.queuedUrl = null
        if (queued === null) return
        console.info(`[tabs] Tab ${String(tab.id)}: loading the waiting address (${why})`)
        if (tab.view === view && isAlive(tab)) this.load(view, queued)
      }
      const fallback = setTimeout(() => {
        release('blank page still loading')
      }, BLANK_WAIT_MS)
      view.webContents.once('did-stop-loading', () => {
        release('blank page loaded')
      })
    }
    this.load(view, url)
    return tab.id
  }

  /** Loads an address in a tab, after its blank start page if that is still loading. */
  private loadInTab(tab: Tab, url: string): void {
    if (tab.blankLoading) {
      console.info(`[tabs] Tab ${String(tab.id)}: address waits for the blank page`)
      tab.queuedUrl = url
    } else this.load(tab.view, url)
  }

  /**
   * A page asked for a pop-up (target=_blank link, window.open). It becomes a
   * tab next to its opener, never a native window. Without a recent click or
   * key press in the opener the pop-up is blocked (Electron has no blocker).
   */
  private handlePopup(
    opener: Tab,
    url: string,
    disposition: Electron.HandlerDetails['disposition']
  ): Electron.WindowOpenHandlerResponse {
    if (this.closingAll || this.window.isDestroyed()) return { action: 'deny' }
    const now = Date.now()
    if (!opener.popupGate.tryOpen(now)) {
      // No click: only for a site the user allowed pop-ups for (the page in
      // the address bar decides, like every site permission), and not endlessly.
      const site = siteOf(opener.view.webContents.getURL())
      const allowed =
        site !== '' && this.options.popupsAllowed(site) && opener.popupGate.tryOpenAllowed(now)
      if (!allowed) {
        console.warn('[tabs] Blocked pop-up without a user click:', url)
        opener.blockedPopups++
        opener.lastBlockedPopup = url
        this.options.onSiteStatusChange()
        return { action: 'deny' }
      }
    }
    return {
      action: 'allow',
      // Closing a tab must not close the tabs opened from it (Chrome behaviour).
      outlivesOpener: true,
      // Explicit, even though Chromium copies the opener's settings: the new
      // page gets exactly the locked-down web content preferences, no preload.
      overrideBrowserWindowOptions: { webPreferences: contentWebPreferences() },
      createWindow: (options) => {
        // Electron passes the pop-up's own web contents (already tied to the
        // opener's session and to window.opener, which sign-in pop-ups need)
        // and loads `url` into it itself. Measured 2026-11-12, Electron 45.
        const guest = (options as { webContents?: Electron.WebContents }).webContents
        if (!guest) throw new Error('Pop-up has no web contents to adopt')
        const view = new WebContentsView({ webContents: guest })
        const tab = this.addTab(view, url, {
          background: disposition === 'background-tab',
          openerId: opener.id
        })
        tab.fromPage = true
        tab.onStartPage = false
        return guest
      }
    }
  }

  /** Wires a web content view up as a tab and puts it into the strip. */
  private addTab(view: WebContentsView, url: string, placement: TabPlacement): Tab {
    const tab: Tab = {
      id: this.nextId++,
      view,
      error: null,
      lastUrl: url,
      closeRequested: false,
      phase: 'idle',
      settleTimer: null,
      openerId: placement.openerId,
      popupGate: new PopupGate(),
      httpFallbackUrl: null,
      asleep: null,
      shown: false,
      lastShownAt: Date.now(),
      typedInto: false,
      blockedPopups: 0,
      lastBlockedPopup: null,
      visitId: null,
      visitUrl: null,
      fromPage: false,
      onStartPage: url === START_PAGE_URL,
      hidden: false,
      blankLoading: false,
      skipVisit: false,
      queuedUrl: null,
      favicon: null,
      faviconRequest: 0
    }
    this.wireView(tab, view)

    const index =
      placement.openerId === null
        ? this.tabs.length
        : insertIndexForChild(this.tabs, placement.openerId)
    this.tabs.splice(index, 0, tab)
    this.window.contentView.addChildView(view)
    view.setBounds(this.contentBounds)
    if (placement.background && this.activeTabId !== null) {
      view.setVisible(false)
      this.emitList()
    } else {
      // A new foreground tab outside the split (Ctrl+T, a pop-up) leaves split view.
      this.activate(tab.id)
    }
    return tab
  }

  private createContentView(): WebContentsView {
    return new WebContentsView({
      webPreferences: { ...contentWebPreferences(), session: this.options.contentSession }
    })
  }

  /**
   * All the page events a tab listens to. A tab's view is replaced when it
   * wakes from sleep, so everything here refers to `view`, never `tab.view`
   * at call time, and events of a replaced view are ignored.
   */
  private wireView(tab: Tab, view: WebContentsView): void {
    this.options.onPageCreated(view.webContents)
    view.webContents.on('before-input-event', (_event, input) => {
      if (isTypingInput(input)) tab.typedInto = true
    })
    guardWebContentNavigation(view.webContents, (popupUrl, disposition) =>
      this.handlePopup(tab, popupUrl, disposition)
    )
    // Clicks and key presses in the page allow one pop-up shortly after.
    view.webContents.on('input-event', (_event, input) => {
      if (isActivatingInput(input.type)) tab.popupGate.noteActivation(Date.now())
      // Key events carry `key` at run time ("Enter", " "; measured 2026-11-14),
      // which the typings do not know: read defensively.
      const key = (input as unknown as Record<string, unknown>).key
      this.options.onPageInput(
        input.type,
        typeof key === 'string' ? key : undefined,
        view.webContents
      )
      // Split view: clicking into a pane makes it the one the toolbar controls.
      if (input.type === 'mouseDown') this.focusPane(tab.id)
    })

    const changed = (): void => {
      this.emitIfActive(tab)
      this.emitList()
    }
    const translation = this.options.pageTranslation
    if (translation) {
      view.webContents.on('did-start-navigation', (details) => {
        if (!details.isMainFrame || details.isSameDocument) return
        translation.pageChanged(view.webContents)
        this.emitIfActive(tab)
      })
      view.webContents.on('did-finish-load', () => {
        translation
          .detect(view.webContents)
          .then(() => {
            this.emitIfActive(tab)
          })
          .catch((error: unknown) => {
            console.warn('[translation] Language detection failed:', error)
          })
      })
    }
    const stopSettling = (): void => {
      if (tab.settleTimer !== null) clearTimeout(tab.settleTimer)
      tab.settleTimer = null
    }
    const setPhase = (phase: LoadPhase): void => {
      stopSettling()
      if (tab.phase === phase) return
      tab.phase = phase
      changed()
    }
    // Chromium's "loaded" is often early for web apps: stay light green
    // until the page's own requests go quiet (capped), then green.
    const settle = (stoppedAt: number): void => {
      if (view.webContents.isDestroyed()) return
      const activity = this.options.networkActivity.lastActivity(view.webContents.id)
      const wait = settleDelay(Date.now(), stoppedAt, activity)
      if (wait === 0) {
        setPhase('done')
        return
      }
      tab.settleTimer = setTimeout(() => {
        tab.settleTimer = null
        settle(stoppedAt)
      }, wait)
    }
    view.webContents.on('did-start-loading', changed)
    view.webContents.on('did-stop-loading', () => {
      stopSettling()
      // Stopped before the server answered (Stop button, blocked redirect):
      // the old page is still shown, so the indicator goes back to neutral.
      if (tab.error !== null) tab.phase = 'failed'
      else if (tab.phase === 'started') tab.phase = 'idle'
      else if (tab.phase !== 'idle' && tab.phase !== 'done') {
        tab.phase = 'ready'
        settle(Date.now())
      }
      changed()
    })
    // Find in page: results of the active tab go to the find bar.
    view.webContents.on('found-in-page', (_event, result) => {
      if (tab.id !== this.activeTabId) return
      this.options.onFindResult({ active: result.activeMatchOrdinal, matches: result.matches })
    })
    // Ctrl + mouse wheel (or pinch): Electron leaves the zoom to the app.
    view.webContents.on('zoom-changed', (_event, direction) => {
      this.zoomContents(view.webContents, direction === 'in' ? 'in' : 'out')
      this.emitIfActive(tab)
    })
    // The hidden tabs list shows which hidden tab plays sound.
    view.webContents.on('audio-state-changed', () => {
      if (tab.hidden) this.emitList()
    })
    view.webContents.on('page-title-updated', (_event, title) => {
      if (tab.visitId !== null) this.options.visitTitle(tab.visitId, title)
      changed()
    })
    const recordVisit = (url: string): void => {
      tab.visitId = this.options.recordVisit(url, view.webContents.getTitle())
      tab.visitUrl = url
    }
    // The page names its icons; main loads one (see favicons.ts).
    view.webContents.on('page-favicon-updated', (_event, urls) => {
      const request = ++tab.faviconRequest
      void this.favicons
        .load(urls, (source) => decodeInPage(view.webContents, source))
        .then((icon) => {
          if (request !== tab.faviconRequest || icon === tab.favicon) return
          tab.favicon = icon
          this.emitList()
        })
    })
    view.webContents.on('did-navigate', (_event, url, httpResponseCode) => {
      // Another site: its icon is not the last one (same site: kept until the new one).
      if (hostOf(url) !== hostOf(tab.lastUrl)) {
        tab.faviconRequest++
        tab.favicon = null
      }
      // Only pages a server answered: a failed load (our error page) is no visit.
      if (httpResponseCode > 0 && !tab.skipVisit) recordVisit(url)
      else tab.visitId = null
      tab.skipVisit = false
      tab.lastUrl = url
      tab.typedInto = false
      if (tab.blockedPopups > 0) {
        tab.blockedPopups = 0
        tab.lastBlockedPopup = null
        this.options.onSiteStatusChange()
      }
      if (tab.phase === 'started') tab.phase = 'responded'
      // The start page stays until the new site's page commits, then the
      // site's view shows (and back to the blank page shows it again).
      const onStartPage = showsStartPage(tab)
      if (onStartPage !== tab.onStartPage) {
        tab.onStartPage = onStartPage
        if (!this.closingAll) this.applyLayout()
      }
      changed()
    })
    view.webContents.on('did-navigate-in-page', (_event, url, isMainFrame) => {
      // A page that changes its address itself (most web apps) is a new
      // visit; jumping to a #section of the same page is not.
      if (isMainFrame && !isFragmentChange(tab.visitUrl, url)) recordVisit(url)
      if (isMainFrame) tab.lastUrl = url
      changed()
    })
    view.webContents.on('dom-ready', () => {
      if (tab.phase === 'started' || tab.phase === 'responded') setPhase('ready')
    })
    // A failed main-frame load shows our own error page (rendered by the
    // browser UI, never inside the web content view). ERR_ABORTED (-3) is not
    // an error: the user navigated again or a guard blocked a redirect.
    view.webContents.on('did-fail-load', (_event, code, description, failedUrl, isMainFrame) => {
      if (!isMainFrame || code === -3) return
      // Loads are aborted while the window closes; never touch dying views then.
      if (this.closingAll || this.window.isDestroyed() || view.webContents.isDestroyed()) return
      tab.httpFallbackUrl = this.options.httpsFallback.fallbackFor(view.webContents.id, failedUrl)
      tab.error = {
        code,
        description,
        url: failedUrl,
        httpsUpgradeFailed: tab.httpFallbackUrl !== null,
        threat: this.options.safeBrowsing.threatFor(view.webContents.id, failedUrl)
      }
      tab.lastUrl = failedUrl
      stopSettling()
      tab.phase = 'failed'
      this.applyLayout()
      changed()
    })
    // Any new main-frame navigation (retry, back, forward, typing) clears the
    // error. Chromium's own internal error document is not a "new" navigation.
    view.webContents.on('did-start-navigation', (details) => {
      if (!details.isMainFrame || details.isSameDocument) return
      if (details.url.startsWith('chrome-error://')) return
      setPhase('started')
      // A stale "continue over HTTP" address must never outlive its warning.
      tab.httpFallbackUrl = null
      if (tab.error === null) return
      tab.error = null
      this.applyLayout()
    })
    view.webContents.on('render-process-gone', (_event, details) => {
      console.error(`[tabs] Renderer of tab ${String(tab.id)} gone:`, details.reason)
      stopSettling()
      tab.phase = 'failed'
      changed()
    })
    // A page with a beforeunload handler ("unsaved changes") would otherwise
    // silently block closing or navigating. Ask the user, like Chrome does.
    view.webContents.on('will-prevent-unload', (event) => {
      if (this.window.isDestroyed()) return
      // The window must be visible on that tab for the question to make sense.
      if (tab.id !== this.activeTabId) this.activate(tab.id)
      const choice = dialog.showMessageBoxSync(this.window, {
        type: 'question',
        buttons: ['Ayrıl', 'Kal'],
        defaultId: 0,
        cancelId: 1,
        title: 'Bu siteden ayrılmak istiyor musunuz?',
        message: 'Bu siteden ayrılmak istiyor musunuz?',
        detail: 'Yaptığınız değişiklikler kaydedilmemiş olabilir.'
      })
      if (choice === 0) {
        event.preventDefault() // ignore beforeunload and leave
        return
      }
      // "Stay": the tab (and the window, if it was closing) stays open.
      tab.closeRequested = false
      this.onAllClosed = null
      this.closingSnapshot = null
    })
    // Per-site identity: choose the site's user agent before each main-frame
    // navigation, so the page's navigator.userAgent matches its requests.
    view.webContents.on('will-navigate', (details) => {
      this.applyUserAgent(view.webContents, details.url)
    })
    view.webContents.on('did-start-navigation', (details) => {
      if (details.isMainFrame && !details.isSameDocument) {
        this.applyUserAgent(view.webContents, details.url)
      }
    })
    attachShortcuts(view.webContents, (action) => {
      this.runShortcut(action)
    })
    view.webContents.on('context-menu', (_event, params) => {
      if (this.window.isDestroyed()) return
      const contents = view.webContents
      const adBlock = this.options.siteAdBlock(contents.getURL())
      const fireproof = this.options.siteFireproof(contents.getURL())
      const darkMode = this.options.siteDarkMode(contents.getURL())
      const menu = Menu.buildFromTemplate(
        buildContextMenu(params, {
          ...(adBlock && {
            siteAdBlock: {
              blocked: adBlock.blocked,
              // The page reloads so the change shows at once.
              toggle: () => {
                adBlock.setBlocked(!adBlock.blocked)
                if (!contents.isDestroyed()) contents.reload()
              }
            }
          }),
          ...(darkMode && {
            siteDarkMode: {
              dark: darkMode.dark,
              toggle: () => {
                darkMode.setDark(!darkMode.dark)
              }
            }
          }),
          ...(fireproof && {
            siteFireproof: {
              protected: fireproof.protected,
              toggle: () => {
                fireproof.setProtected(!fireproof.protected)
              }
            }
          }),
          findInPage: () => {
            this.options.onOpenPanel('find')
          },
          print: () => {
            this.printContents(contents)
          },
          readerMode: () => {
            void toggleReader(contents)
          },
          replaceMisspelling: (word) => {
            contents.replaceMisspelling(word)
          },
          // In-memory (private) sessions cannot keep added words (Electron).
          ...(contents.session.isPersistent() && {
            addToDictionary: (word: string) => {
              contents.session.addWordToSpellCheckerDictionary(word)
            }
          }),
          canGoBack: contents.navigationHistory.canGoBack(),
          canGoForward: contents.navigationHistory.canGoForward(),
          goBack: () => {
            this.goBack()
          },
          goForward: () => {
            this.goForward()
          },
          reload: () => {
            contents.reload()
          },
          copyText: (text) => {
            clipboard.writeText(text).catch((error: unknown) => {
              console.warn('[tabs] Clipboard write failed:', error)
            })
          },
          saveImage: (url) => {
            contents.downloadURL(url)
          },
          // Like Chrome: the link opens behind, next to this tab.
          openLinkInNewTab: (url) => {
            if (classifyWebNavigation(url) !== 'allow') return
            this.openTab(url, { background: true, openerId: tab.id })
          }
        })
      )
      menu.popup({ window: this.window })
    })
    view.webContents.on('enter-html-full-screen', () => {
      this.fullscreenTabId = tab.id
      if (tab.id === this.activeTabId) this.options.onHtmlFullscreenChange(true)
    })
    view.webContents.on('leave-html-full-screen', () => {
      if (this.fullscreenTabId === tab.id) this.fullscreenTabId = null
      if (tab.id === this.activeTabId) this.options.onHtmlFullscreenChange(false)
    })

    const webContentsId = view.webContents.id
    view.webContents.once('destroyed', () => {
      if (tab.view === view && tab.settleTimer !== null) {
        clearTimeout(tab.settleTimer)
        tab.settleTimer = null
      }
      this.options.networkActivity.forget(webContentsId)
      this.options.httpsFallback.forget(webContentsId)
      this.options.safeBrowsing.forget(webContentsId)
      this.options.pageTranslation?.forget({ id: webContentsId })
      // The page of a tab put to sleep: the tab itself stays.
      if (tab.view !== view) return
      this.removeTab(tab)
    })
  }

  /** New tab (start page or home page); the address bar gets the focus (Ctrl+T, "+"). */
  /** The active tab's page, when it shows a website (not asleep, no error, no start page). */
  private activePageContents(): Electron.WebContents | null {
    const tab = this.activeTab()
    if (!tab || !isAlive(tab) || tab.asleep !== null || tab.error !== null || tab.onStartPage) {
      return null
    }
    return tab.view.webContents
  }

  /** Find in page (find bar). An empty text clears the highlights. */
  findInPage(text: string, forward: boolean, again: boolean): void {
    const contents = this.activePageContents()
    if (!contents || text === '') {
      this.stopFind('clearSelection')
      this.options.onFindResult({ active: 0, matches: 0 })
      return
    }
    if (this.findContents !== contents) this.stopFind('clearSelection')
    this.findContents = contents
    contents.findInPage(text, { forward, findNext: !again })
  }

  /** The find bar closed (or the search moved to another tab). */
  stopFind(action: 'clearSelection' | 'keepSelection' = 'keepSelection'): void {
    const contents = this.findContents
    this.findContents = null
    if (contents && !contents.isDestroyed()) contents.stopFindInPage(action)
  }

  /** Ctrl + / - / 0 and the zoom indicator: the active tab's page. */
  zoom(action: ZoomAction): void {
    const contents = this.activePageContents()
    if (!contents) return
    this.zoomContents(contents, action)
    const tab = this.activeTab()
    if (tab) this.emitIfActive(tab)
  }

  private zoomContents(contents: Electron.WebContents, action: ZoomAction): void {
    if (contents.isDestroyed()) return
    const percent = Math.round(contents.getZoomFactor() * 100)
    contents.setZoomFactor(nextZoom(percent, action) / 100)
  }

  /** Ctrl+P: the operating system's print dialog for the active tab's page. */
  print(): void {
    const contents = this.activePageContents()
    if (contents) this.printContents(contents)
  }

  private printContents(contents: Electron.WebContents): void {
    if (contents.isDestroyed()) return
    contents.print({}, (success, reason) => {
      if (!success && reason !== 'Print job canceled' && reason !== 'cancelled') {
        console.warn('[tabs] Printing failed:', reason)
      }
    })
  }

  openInNewTab(url: string): void {
    this.openTab(url, { background: false, openerId: this.activeTabId })
  }

  newTab(): void {
    this.openTab(this.options.newTabUrl())
    this.options.onFocusAddress()
  }

  /** Window of these tabs (parent for dialogs). */
  parentWindow(): BaseWindow {
    return this.window
  }

  /**
   * Fire button: every tab forgets its back/forward list and the closed tabs
   * are forgotten; the pages shown reload (their site data may be gone).
   * Sleeping tabs keep only the page they show.
   */
  forgetHistory(): void {
    this.closedTabs.clear()
    for (const tab of this.tabs) {
      if (tab.asleep) {
        const current = tab.asleep.entries[tab.asleep.index]
        if (current) {
          tab.asleep.entries = [current]
          tab.asleep.index = 0
        }
        continue
      }
      const contents = tab.view.webContents
      if (contents.isDestroyed()) continue
      contents.navigationHistory.clear()
      if (!tab.onStartPage && tab.error === null) {
        tab.skipVisit = true
        contents.reload()
      }
      this.emitIfActive(tab)
    }
    this.emitList()
  }

  /** Re-sends the tab strip state (e.g. after a setting it shows changed). */
  refreshList(): void {
    this.emitList()
  }

  /** Closes a tab, giving the page its beforeunload ("unsaved changes?") chance. */
  closeTab(id: number): boolean {
    const tab = this.find(id)
    if (!tab) return false
    const contents = tab.view.webContents
    if (contents.isDestroyed()) return false
    tab.closeRequested = true
    // A crashed page cannot answer beforeunload; close it directly.
    contents.close({ waitForBeforeUnload: !contents.isCrashed() })
    return true
  }

  /** Switches to a tab (tab strip click). The page gets the keyboard focus. */
  activateTab(id: number): boolean {
    const tab = this.find(id)
    // A hidden tab is shown through showHiddenTab only.
    if (!tab || tab.hidden) return false
    this.activate(id)
    // The start page and the error page live in the UI: the focus stays there.
    if (tab.error === null && !tab.onStartPage && !tab.view.webContents.isDestroyed()) {
      tab.view.webContents.focus()
    }
    return true
  }

  /** Moves a tab to another position in the strip (drag and drop). */
  moveTab(id: number, toIndex: number): boolean {
    const moved = this.find(id)
    if (!moved || moved.hidden) return false
    const order = moveTo(this.ids(), id, toIndex)
    // Hidden tabs keep their place after the visible ones.
    this.tabs = [
      ...order.map((tabId) => this.find(tabId)).filter((tab) => tab !== undefined),
      ...this.tabs.filter((tab) => tab.hidden)
    ]
    this.emitList()
    return true
  }

  /** Reopens the most recently closed tab (Ctrl+Shift+T). */
  reopenClosedTab(): void {
    const url = this.closedTabs.pop()
    if (url === null) return
    // Re-check the address: only what a tab may load is ever reopened.
    if (classifyWebNavigation(url) !== 'allow') {
      console.warn('[tabs] Not reopening blocked address:', url)
      return
    }
    this.openTab(url)
  }

  /**
   * Toolbar "Yan yana": shows the active tab next to its neighbour in the
   * strip (a new tab when it is the only one), or leaves split view.
   */
  toggleSplit(): void {
    if (this.split) {
      this.exitSplit()
      return
    }
    const active = this.activeTab()
    if (!active) return
    const ids = this.ids()
    const index = ids.indexOf(active.id)
    const partner = ids[index + 1] ?? ids[index - 1]
    if (partner !== undefined) {
      this.enterSplit(active.id, partner, active.id)
      return
    }
    // Only one tab: the right side gets a new tab, ready for an address.
    const newId = this.openTab(this.options.homepage(), { background: true, openerId: null })
    this.enterSplit(active.id, newId, newId)
    this.options.onFocusAddress()
  }

  /**
   * Toolbar "Claude": claude.ai (assistant.ts) in the right pane next to the
   * active tab, or closes that pane (the claude.ai tab stays in the strip and
   * is used again next time, so the conversation is kept).
   */
  toggleAssistant(): void {
    const split = this.split
    if (split?.assistant) {
      this.exitSplit()
      return
    }
    let active = this.activeTab()
    if (!active) return
    const existing = this.tabs.find(
      (tab) => tab.id !== active?.id && isAlive(tab) && isAssistantUrl(tab.lastUrl)
    )
    // The assistant itself is the active tab: put it next to the page before it.
    if (isAssistantUrl(active.lastUrl)) {
      const ids = this.ids()
      const index = ids.indexOf(active.id)
      const page = this.find(ids[index - 1] ?? ids[index + 1] ?? -1)
      if (!page) return
      this.split = { leftId: page.id, rightId: active.id, dualSearch: false, assistant: true }
      this.activate(page.id)
      return
    }
    let assistantId: number
    if (existing) {
      if (existing.hidden) existing.hidden = false
      assistantId = existing.id
    } else {
      assistantId = this.openTab(ASSISTANT_URL, { background: true, openerId: active.id })
      active = this.find(active.id)
      if (!active) return
    }
    this.split = { leftId: active.id, rightId: assistantId, dualSearch: false, assistant: true }
    this.activate(active.id)
  }

  /** Right-click on a tab in the strip: Chrome-like native menu. */
  showTabMenu(id: number): boolean {
    const tab = this.find(id)
    if (!tab || this.window.isDestroyed()) return false
    const split = this.split
    const inSplit = split !== null && (split.leftId === id || split.rightId === id)
    const items: Electron.MenuItemConstructorOptions[] = []
    if (inSplit) {
      items.push({
        label: 'Yan yana görünümden çık',
        click: () => {
          this.exitSplit()
        }
      })
    } else if (this.tabs.length > 1 || id === this.activeTabId) {
      items.push({
        label: 'Yan yana göster',
        click: () => {
          this.splitWithTab(id)
        }
      })
    }
    const hiddenCount = this.tabs.filter((t) => t.hidden).length
    items.push(
      { type: 'separator' },
      {
        label: 'Sekmeyi gizle',
        enabled: this.ids().length > 1,
        click: () => {
          this.hideTab(id)
        }
      },
      {
        label: `Gizli sekmeleri göster (${String(hiddenCount)}) — Ctrl+Shift+H`,
        enabled: hiddenCount > 0,
        click: () => {
          this.options.onOpenPanel('hiddenTabs')
        }
      },
      { type: 'separator' },
      {
        label: 'Sekmeyi kapat',
        click: () => {
          this.closeTab(id)
        }
      }
    )
    Menu.buildFromTemplate(items).popup({ window: this.window })
    return true
  }

  /**
   * Hides a tab: it leaves the strip and Ctrl+Tab / Ctrl+1..9 skip it; it
   * keeps running (sound plays on). The last visible tab cannot be hidden.
   */
  hideTab(id: number): boolean {
    const tab = this.find(id)
    if (!tab || tab.hidden || this.ids().length < 2) return false
    const split = this.split
    if (split && (split.leftId === id || split.rightId === id)) this.exitSplit()
    const next = this.activeTabId === id ? activeAfterClose(this.ids(), id) : null
    tab.hidden = true
    if (next !== null) this.activate(next)
    else {
      this.applyLayout()
      this.emitList()
    }
    return true
  }

  /** Shows a hidden tab again (where it was in the order) and switches to it. */
  showHiddenTab(id: number): boolean {
    const tab = this.find(id)
    if (!tab?.hidden) return false
    tab.hidden = false
    this.activateTab(id)
    return true
  }

  showAllHiddenTabs(): void {
    for (const tab of this.tabs) tab.hidden = false
    this.emitList()
  }

  /** Shows tab `id` next to the active tab (from the tab menu). */
  private splitWithTab(id: number): void {
    const active = this.activeTab()
    if (!active || id === active.id) {
      if (!this.split) this.toggleSplit()
      return
    }
    if (!this.find(id)) return
    this.enterSplit(active.id, id, active.id)
  }

  private enterSplit(a: number, b: number, focusId: number): void {
    this.split = { ...orderPair(this.ids(), a, b), dualSearch: false, assistant: false }
    // Lays out both panes and makes the focused one the active tab.
    this.activate(focusId)
  }

  private exitSplit(): void {
    if (!this.split) return
    this.split = null
    this.applyLayout()
    this.emitList()
  }

  /** Split view: the clicked pane becomes the active tab (toolbar follows it). */
  private focusPane(id: number): void {
    const split = this.split
    if (!split || id === this.activeTabId) return
    if (split.leftId !== id && split.rightId !== id) return
    this.activate(id)
  }

  /** Loads an already-validated http(s) URL in the active tab. */
  navigateActive(url: string): void {
    const tab = this.activeTab()
    if (tab) this.loadInTab(tab, url)
  }

  /**
   * Address bar input. A search goes to both engines side by side while dual
   * search is on; everything else loads in the active tab as usual.
   */
  navigateInput(input: AddressInput): void {
    const dual = input.kind === 'search' && this.options.isDualSearchEnabled()
    // Typed before the first tab opened (the window shows a moment before
    // it): open one with the address itself rather than losing it. (Loading
    // a blank page first and then the address could let the blank page win.)
    if (!this.activeTab()) {
      if (!dual) {
        this.openTab(input.url)
        return
      }
      this.openTab(START_PAGE_URL)
    }
    if (dual) this.dualSearch(input.query)
    else this.navigateActive(input.url)
  }

  /**
   * DuckDuckGo results in the active tab (left), Google results in the tab
   * next to it (right). A new search while a dual search pair is on screen
   * reuses both of its tabs.
   */
  private dualSearch(query: string): void {
    const templates = this.options.dualSearchTemplates
    const leftUrl = searchUrl(templates.left, query)
    const rightUrl = searchUrl(templates.right, query)
    const split = this.split
    const left = split?.dualSearch ? this.find(split.leftId) : undefined
    const right = split?.dualSearch ? this.find(split.rightId) : undefined
    if (left && right) {
      this.loadInTab(left, leftUrl)
      this.loadInTab(right, rightUrl)
      return
    }
    const active = this.activeTab()
    if (!active) return
    this.split = null
    this.loadInTab(active, leftUrl)
    const rightId = this.openTab(rightUrl, { background: true, openerId: active.id })
    this.split = { leftId: active.id, rightId, dualSearch: true, assistant: false }
    this.activate(active.id)
  }

  /** Keyboard shortcut dispatch (from the page or from the toolbar). */
  runShortcut(action: ShortcutAction): void {
    switch (action) {
      case 'back':
        this.goBack()
        break
      case 'forward':
        this.goForward()
        break
      case 'reload':
        this.reload()
        break
      case 'reloadIgnoringCache':
        this.activeTab()?.view.webContents.reloadIgnoringCache()
        break
      case 'stop':
        this.stop()
        break
      case 'focusAddress':
        this.options.onFocusAddress()
        break
      case 'newTab':
        this.newTab()
        break
      case 'closeTab':
        if (this.activeTabId !== null) this.closeTab(this.activeTabId)
        break
      case 'reopenClosedTab':
        this.reopenClosedTab()
        break
      case 'help':
      case 'history':
      case 'bookmarks':
      case 'hiddenTabs':
      case 'fire':
        this.options.onOpenPanel(action)
        break
      case 'bookmark':
      case 'bookmarkBar':
      case 'privateWindow':
        this.options.onWindowShortcut(action)
        break
      case 'find':
        this.options.onOpenPanel('find')
        break
      case 'print':
        this.print()
        break
      case 'reader': {
        const contents = this.activeTab()?.view.webContents
        if (contents) void toggleReader(contents)
        break
      }
      case 'zoomIn':
        this.zoom('in')
        break
      case 'zoomOut':
        this.zoom('out')
        break
      case 'zoomReset':
        this.zoom('reset')
        break
      case 'nextTab':
      case 'previousTab': {
        const id = cycle(this.ids(), this.activeTabId, action === 'nextTab' ? 1 : -1)
        if (id !== null && id !== this.activeTabId) this.activateTab(id)
        break
      }
      default: {
        const digit = tabDigitOf(action)
        const id = digit === null ? null : idForNumberKey(this.ids(), digit)
        if (id !== null && id !== this.activeTabId) this.activateTab(id)
      }
    }
  }

  goBack(): void {
    const history = this.activeTab()?.view.webContents.navigationHistory
    if (history?.canGoBack()) history.goBack()
  }

  goForward(): void {
    const history = this.activeTab()?.view.webContents.navigationHistory
    if (history?.canGoForward()) history.goForward()
  }

  reload(): void {
    this.activeTab()?.view.webContents.reload()
  }

  /**
   * HTTPS-only warning: the user chose to open the site over plain HTTP. The
   * address is the one main recorded for the failed upgrade (never from the UI).
   */
  /**
   * Deceptive site warning, "Riski anlıyorum, siteye git": the stopped page
   * opens (its site is let through until the browser closes). Only while the
   * warning is on screen, and only the address main stopped.
   */
  proceedPastThreat(): boolean {
    const tab = this.activeTab()
    const error = tab?.error
    if (!tab || !error || error.threat === null) return false
    console.warn(`[safety] The user opened a listed ${error.threat} site anyway`)
    this.options.safeBrowsing.allow(error.url)
    this.load(tab.view, error.url)
    return true
  }

  continueOverHttp(): boolean {
    const tab = this.activeTab()
    const url = tab?.httpFallbackUrl ?? null
    // Only while the warning is on screen.
    if (!tab || url === null || tab.error?.httpsUpgradeFailed !== true) return false
    tab.httpFallbackUrl = null
    this.options.httpsFallback.allowHttp(tab.view.webContents.id, url)
    this.load(tab.view, url)
    return true
  }

  stop(): void {
    this.activeTab()?.view.webContents.stop()
  }

  /**
   * Settings panel opened/closed. While open no website is visible, so a page
   * can never sit above (or imitate) the browser's own settings.
   */
  setSettingsPanelOpen(open: boolean): void {
    if (this.settingsPanelOpen === open) return
    this.settingsPanelOpen = open
    this.applyLayout()
  }

  /**
   * Screenshots: the page area and what is on screen in each pane (a website,
   * or null where the UI draws the page: start page, error page, panel).
   */
  capturePanes(): { content: Rect; panes: CapturePane[] } {
    const { content, panes } = this.pageArea()
    return {
      content,
      panes: panes.map(({ tabId, bounds }) => {
        const tab = this.find(tabId)
        const showsWebsite =
          tab !== undefined &&
          isAlive(tab) &&
          tab.asleep === null &&
          tab.error === null &&
          !tab.onStartPage &&
          !this.settingsPanelOpen
        return { bounds, page: showsWebsite ? tab.view.webContents : null }
      })
    }
  }

  /**
   * webContents ids of the tabs on screen (the active tab, or both tabs of
   * split view), the active one first.
   */
  shownContentsIds(): number[] {
    const ids = this.pageArea().panes.map((pane) => pane.tabId)
    ids.sort((a, b) => Number(b === this.activeTabId) - Number(a === this.activeTabId))
    return ids.flatMap((id) => {
      const tab = this.find(id)
      return tab && isAlive(tab) ? [tab.view.webContents.id] : []
    })
  }

  /**
   * The website in the active tab: its webContents id and its site (origin),
   * read from the page itself. Null when the tab shows no website (start
   * page, error page, asleep).
   */
  activePage(): {
    contentsId: number
    site: string
    blockedPopups: number
    /** Address of the last blocked pop-up (already checked by the navigation guard). */
    lastBlockedPopup: string | null
  } | null {
    const tab = this.activeTab()
    if (!tab || !isAlive(tab) || tab.asleep !== null || tab.error !== null || tab.onStartPage) {
      return null
    }
    const site = siteOf(tab.view.webContents.getURL())
    if (site === '') return null
    return {
      contentsId: tab.view.webContents.id,
      site,
      blockedPopups: tab.blockedPopups,
      lastBlockedPopup: tab.lastBlockedPopup
    }
  }

  /**
   * Site menu "open the blocked pop-up": the last one the active tab's page
   * tried to open, as a normal tab next to it (no window.opener link).
   */
  openBlockedPopup(): boolean {
    const tab = this.activeTab()
    const url = tab?.lastBlockedPopup
    if (!tab || url === null || url === undefined) return false
    tab.lastBlockedPopup = null
    this.openTab(url, { background: false, openerId: tab.id })
    return true
  }

  /** While a screenshot selection is on, the pages hide behind its picture. */
  setCaptureFrozen(frozen: boolean): void {
    if (this.captureFrozen === frozen) return
    this.captureFrozen = frozen
    this.applyLayout()
  }

  private stateOf(tab: Tab): TabState {
    const contents = tab.view.webContents
    const translation =
      tab.asleep || contents.isDestroyed()
        ? null
        : (this.options.pageTranslation?.stateOf(contents) ?? null)
    return stateOf(tab, translation)
  }

  /**
   * Address bar translate button (active tab): translate the page on this
   * computer, put the original back, or open it in Google Translate (other
   * languages; the page then goes through Google).
   */
  async translatePage(action: TranslateAction): Promise<boolean> {
    const tab = this.activeTab()
    const translation = this.options.pageTranslation
    if (!tab || tab.asleep || !translation) return false
    const contents = tab.view.webContents
    const changed = (): void => {
      this.emitIfActive(tab)
    }
    if (action === 'translate') return translation.translate(contents, changed)
    if (action === 'restore') return translation.restore(contents, changed)
    if (translation.stateOf(contents)?.language !== 'other') return false
    const url = googleTranslateUrl(contents.getURL(), this.options.translationTarget())
    if (url === null) return false
    this.load(tab.view, url)
    return true
  }

  /** State of the active tab, or null when there is none. */
  activeState(): TabState | null {
    const tab = this.activeTab()
    return tab ? this.stateOf(tab) : null
  }

  /** All tabs in strip order. */
  tabList(): TabList {
    return {
      tabs: this.tabs.filter((tab) => !tab.hidden).map(summaryOf),
      hidden: this.tabs
        .filter((tab) => tab.hidden)
        .map((tab) => ({
          ...summaryOf(tab),
          audible:
            tab.asleep === null &&
            !tab.view.webContents.isDestroyed() &&
            tab.view.webContents.isCurrentlyAudible()
        })),
      activeId: this.activeTabId,
      split: this.split ? { ...this.split } : null,
      dualSearchEnabled: this.options.isDualSearchEnabled(),
      area: this.pageArea()
    }
  }

  /**
   * Closes every tab the way Chrome does when a window closes: each page gets
   * its beforeunload ("unsaved changes?") chance first. `onAllClosed` runs only
   * once all tabs are gone; if the user chooses to stay on a page, it never
   * runs and the window stays open.
   */
  requestCloseAll(onAllClosed: () => void): void {
    // The session keeps the tabs as they are now, not as they close one by one.
    this.closingSnapshot = this.snapshot()
    if (this.tabs.length === 0) {
      onAllClosed()
      return
    }
    this.onAllClosed = onAllClosed
    for (const tab of [...this.tabs]) {
      const contents = tab.view.webContents
      if (contents.isDestroyed()) continue
      contents.close({ waitForBeforeUnload: !contents.isCrashed() })
    }
  }

  /**
   * The tabs to save for "restore the last session": each with its back /
   * forward list (addresses and titles only), the active tab and the split.
   */
  snapshot(): SavedWindow {
    if (this.closingSnapshot) return this.closingSnapshot
    const tabs: SavedTab[] = []
    const positions = new Map<number, number>()
    for (const tab of this.tabs) {
      const saved = savedTabOf(tab)
      if (!saved) continue
      positions.set(tab.id, tabs.length)
      tabs.push(saved)
    }
    const at = (id: number | null | undefined): number | undefined =>
      id === null || id === undefined ? undefined : positions.get(id)
    const left = at(this.split?.leftId)
    const right = at(this.split?.rightId)
    return {
      tabs,
      activeIndex: at(this.activeTabId) ?? 0,
      split: left !== undefined && right !== undefined ? [left, right] : null
    }
  }

  /**
   * Opens a saved window's tabs. They start asleep (nothing loads) and load
   * when shown: only the active tab (and the other split pane) loads now.
   */
  restore(saved: SavedWindow): void {
    // A tab the user already opened (typed an address right away) stays in front.
    const keep = this.activeTabId
    const ids: number[] = []
    for (const savedTab of saved.tabs) {
      if (savedTab.startPage) {
        const id = this.openTab(this.options.newTabUrl(), { background: true, openerId: null })
        const opened = this.find(id)
        if (opened && savedTab.hidden === true) opened.hidden = true
        ids.push(id)
        continue
      }
      const current = savedTab.entries[savedTab.index]
      if (!current) continue
      const view = this.createContentView()
      const tab = this.addTab(view, current.url, { background: true, openerId: null })
      tab.onStartPage = false
      tab.hidden = savedTab.hidden === true
      tab.asleep = {
        entries: savedTab.entries.map(({ url, title }) => ({ url, title })),
        index: savedTab.index,
        title: current.title,
        url: current.url
      }
      ids.push(tab.id)
    }
    // At least one tab stays visible; the active tab is a visible one.
    if (this.ids().length === 0) for (const tab of this.tabs) tab.hidden = false
    const visible = new Set(this.ids())
    const savedActive = ids[saved.activeIndex]
    const active =
      savedActive !== undefined && visible.has(savedActive)
        ? savedActive
        : ids.find((id) => visible.has(id))
    if (active === undefined) return
    if (keep !== null) {
      this.activate(keep)
      this.emitList()
      return
    }
    const left = saved.split ? ids[saved.split[0]] : undefined
    const right = saved.split ? ids[saved.split[1]] : undefined
    if (left !== undefined && right !== undefined && left !== right) {
      this.enterSplit(left, right, active === left || active === right ? active : left)
    } else {
      this.activate(active)
    }
    this.applyLayout()
    this.emitList()
  }

  setBounds(bounds: Rectangle): void {
    this.contentBounds = bounds
    this.positionViews()
  }

  /**
   * Called from the window's 'closed' event. The window is already destroyed
   * at that point, so only the views' web contents are closed here (touching
   * window.contentView would throw "Object has been destroyed").
   */
  destroyAll(): void {
    if (this.sleepTimer !== null) clearTimeout(this.sleepTimer)
    this.sleepTimer = null
    for (const tab of this.tabs) {
      if (!tab.view.webContents.isDestroyed()) tab.view.webContents.close()
    }
    this.tabs = []
    this.activeTabId = null
  }

  private get closingAll(): boolean {
    return this.onAllClosed !== null
  }

  /** Split view is on and not covered by a page in HTML fullscreen. */
  private splitShown(): boolean {
    return this.split !== null && this.fullscreenTabId === null
  }

  private applyLayout(): void {
    this.positionViews()
  }

  /**
   * Where the pages are, for the UI (which sits behind them and covers the
   * whole window): it draws the start page, the error page and the panels in
   * these rectangles, and the split view's focus ring behind the focused pane.
   */
  private pageArea(): PageArea {
    const content = { ...this.contentBounds }
    const split = this.splitShown() ? this.split : null
    if (split) {
      const layout = splitLayout(content, this.activeTabId === split.rightId ? 'right' : 'left')
      return {
        content,
        panes: [
          { tabId: split.leftId, bounds: layout.left },
          { tabId: split.rightId, bounds: layout.right }
        ],
        ring: layout.ring
      }
    }
    const panes = this.activeTabId === null ? [] : [{ tabId: this.activeTabId, bounds: content }]
    return { content, panes, ring: null }
  }

  /**
   * Single tab: only the active tab is visible, full size. Split view: both
   * tabs of the pair, half size each (the UI draws a ring behind the focused
   * one). A tab showing the error page or the start page is never visible:
   * the UI draws those pages in its place.
   */
  private positionViews(): void {
    if (this.window.isDestroyed()) return
    const split = this.splitShown() ? this.split : null
    const layout = split
      ? splitLayout(this.contentBounds, this.activeTabId === split.rightId ? 'right' : 'left')
      : null
    for (const tab of this.tabs) {
      if (!isAlive(tab)) continue
      let bounds: Rectangle = this.contentBounds
      let shown = tab.id === this.activeTabId
      if (split && layout) {
        shown = tab.id === split.leftId || tab.id === split.rightId
        if (tab.id === split.leftId) bounds = layout.left
        if (tab.id === split.rightId) bounds = layout.right
      }
      if (shown) {
        tab.lastShownAt = Date.now()
        this.wake(tab)
      } else if (tab.shown) {
        tab.lastShownAt = Date.now() // just went into the background
      }
      tab.shown = shown
      tab.view.setBounds(bounds)
      tab.view.setVisible(
        shown &&
          tab.error === null &&
          !this.settingsPanelOpen &&
          !this.captureFrozen &&
          !tab.onStartPage
      )
    }
    // The UI follows the page rectangles (resize, split, layout setting).
    const area = JSON.stringify(this.pageArea())
    if (area !== this.lastArea) {
      this.lastArea = area
      this.emitList()
    }
  }

  private activate(id: number): void {
    const previous = this.activeTabId
    this.activeTabId = id
    // Switching to a tab outside the pair leaves split view.
    const split = this.split
    if (split && split.leftId !== id && split.rightId !== id) this.split = null
    this.applyLayout()
    // Leaving a tab that is in HTML fullscreen (e.g. Ctrl+Tab during a video):
    // give the toolbar back and take the page out of fullscreen, like Chrome.
    if (previous !== id && previous !== null && previous === this.fullscreenTabId) {
      this.options.onHtmlFullscreenChange(false)
      const contents = this.find(previous)?.view.webContents
      if (contents && !contents.isDestroyed()) exitPageFullscreen(contents)
    }
    const active = this.activeTab()
    if (active) this.emitIfActive(active)
    this.emitList()
  }

  private removeTab(tab: Tab): void {
    let next = activeAfterClose(this.ids(), tab.id)
    // The closed tab leaves the list first: its web contents are already gone,
    // so no layout pass may look at it (regression: crash closing a split window).
    this.tabs = this.tabs.filter((t) => t.id !== tab.id)
    if (!this.window.isDestroyed()) this.window.contentView.removeChildView(tab.view)
    // Closing one side of a split: back to a single tab, showing the other side.
    const split = this.split
    if (split && (split.leftId === tab.id || split.rightId === tab.id)) {
      this.split = null
      next = split.leftId === tab.id ? split.rightId : split.leftId
      if (!this.closingAll && this.activeTabId !== tab.id) this.applyLayout()
    }
    if (this.fullscreenTabId === tab.id) {
      this.fullscreenTabId = null
      if (this.activeTabId === tab.id) this.options.onHtmlFullscreenChange(false)
    }

    if (this.closingAll) {
      if (this.tabs.length === 0) {
        const done = this.onAllClosed
        this.onAllClosed = null
        this.activeTabId = null
        done?.()
      }
      return
    }

    if (tab.closeRequested) this.closedTabs.push(tab.lastUrl)
    if (this.tabs.length === 0) {
      this.activeTabId = null
      if (!this.window.isDestroyed()) this.options.onLastTabClosed()
      return
    }
    // Only hidden tabs are left: they stay hidden, a new tab takes the strip.
    if (this.ids().length === 0) {
      this.openTab(this.options.newTabUrl())
      return
    }
    if (this.activeTabId === tab.id && next !== null) this.activate(next)
    else this.emitList()
  }

  /** Checks now and then (more often for short test thresholds) for tabs to put to sleep. */
  private scheduleSleepCheck(): void {
    const threshold = this.options.sleepAfterMs()
    const delay = threshold > 0 ? Math.min(60_000, Math.max(250, threshold / 4)) : 60_000
    this.sleepTimer = setTimeout(() => {
      this.sleepTimer = null
      if (this.window.isDestroyed()) return
      this.sleepIdleTabs()
      this.scheduleSleepCheck()
    }, delay)
    this.sleepTimer.unref()
  }

  private sleepIdleTabs(): void {
    if (this.closingAll) return
    const afterMs = this.options.sleepAfterMs()
    const now = Date.now()
    for (const tab of this.tabs) {
      if (tab.asleep !== null || !isAlive(tab)) continue
      const contents = tab.view.webContents
      const candidate = {
        shown: tab.shown,
        hiddenSince: tab.lastShownAt,
        audible: contents.isCurrentlyAudible(),
        fullscreen: this.fullscreenTabId === tab.id,
        hasError: tab.error !== null,
        loading: contents.isLoading(),
        typedInto: tab.typedInto,
        usingMedia: this.options.holdsMedia(contents.id),
        url: contents.getURL()
      }
      if (shouldSleep(candidate, now, afterMs)) this.sleep(tab)
    }
  }

  /**
   * Frees a hidden tab's memory: its history is kept, its page is closed and
   * an empty view (no page, no renderer process) takes its place. The tab
   * stays in the strip; showing it again restores the page (wake).
   */
  private sleep(tab: Tab): void {
    const old = tab.view
    const contents = old.webContents
    const history = contents.navigationHistory
    tab.asleep = {
      entries: history.getAllEntries(),
      index: history.getActiveIndex(),
      title: contents.getTitle(),
      url: contents.getURL()
    }
    const fresh = this.createContentView()
    tab.view = fresh
    this.wireView(tab, fresh)
    this.window.contentView.addChildView(fresh)
    fresh.setBounds(this.contentBounds)
    fresh.setVisible(false)
    this.window.contentView.removeChildView(old)
    // No beforeunload question: tabs the user typed into never sleep.
    contents.close()
    console.info(`[tabs] Tab ${String(tab.id)} put to sleep`)
    this.emitList()
  }

  /** Shows a sleeping tab's page again, where it was (history, forms, scroll). */
  private wake(tab: Tab): void {
    const page = tab.asleep
    if (page === null) return
    tab.asleep = null
    const contents = tab.view.webContents
    this.applyUserAgent(contents, page.url)
    contents.navigationHistory
      .restore({ entries: page.entries, index: page.index })
      .catch((error: unknown) => {
        // A failed load shows the error page through the usual events.
        console.warn(`[tabs] Waking tab ${String(tab.id)} did not load cleanly:`, error)
      })
  }

  private find(id: number): Tab | undefined {
    return this.tabs.find((tab) => tab.id === id)
  }

  /** The tabs of the strip, in order (hidden tabs left out). */
  private ids(): number[] {
    return this.tabs.filter((tab) => !tab.hidden).map((tab) => tab.id)
  }

  private activeTab(): Tab | undefined {
    return this.activeTabId === null ? undefined : this.find(this.activeTabId)
  }

  private emitIfActive(tab: Tab): void {
    if (tab.id !== this.activeTabId || tab.view.webContents.isDestroyed()) return
    this.options.onActiveStateChange(this.stateOf(tab))
  }

  private emitList(): void {
    if (this.closingAll || this.window.isDestroyed()) return
    this.options.onTabListChange(this.tabList())
  }

  private applyUserAgent(contents: Electron.WebContents, url: string): void {
    if (contents.isDestroyed() || url.startsWith('chrome-error://')) return
    const userAgent = this.options.userAgentFor(url)
    if (userAgent !== '' && contents.getUserAgent() !== userAgent) contents.setUserAgent(userAgent)
  }

  private load(view: WebContentsView, url: string): void {
    this.applyUserAgent(view.webContents, url)
    view.webContents.loadURL(url).catch((error: unknown) => {
      // ERR_ABORTED (-3) is normal: the user navigated again before the load
      // finished, or a guard blocked a redirect. Anything else is logged.
      if (error instanceof Error && error.message.includes('ERR_ABORTED')) return
      console.warn('[tabs] Load failed:', url, error)
    })
  }
}

/**
 * The tab's page still exists. After it is destroyed Electron may already
 * have detached it from the view (`view.webContents` reads undefined, measured
 * 2026-11-12), so both cases count as gone.
 */
function isAlive(tab: Tab): boolean {
  const contents = tab.view.webContents as Electron.WebContents | undefined
  return contents !== undefined && !contents.isDestroyed()
}

/** Isolated JS world for the few fixed scripts the browser itself runs in a page. */
const BROWSER_WORLD_ID = 1001

/**
 * Asks the page to leave HTML fullscreen. Runs a fixed script (no page or user
 * input) in an isolated world, so the page cannot replace exitFullscreen.
 */
function exitPageFullscreen(contents: Electron.WebContents): void {
  contents
    .executeJavaScriptInIsolatedWorld(BROWSER_WORLD_ID, [
      { code: 'if (document.fullscreenElement) document.exitFullscreen().catch(() => {})' }
    ])
    .catch((error: unknown) => {
      console.warn('[tabs] Could not leave page fullscreen:', error)
    })
}

/** One tab as saved in the session; null when there is nothing to bring back. */
function savedTabOf(tab: Tab): SavedTab | null {
  const saved = savedPageOf(tab)
  return saved && tab.hidden ? { ...saved, hidden: true } : saved
}

function savedPageOf(tab: Tab): SavedTab | null {
  if (tab.onStartPage && tab.error === null) return { startPage: true }
  if (tab.asleep) {
    const history = savableHistory(tab.asleep.entries, tab.asleep.index)
    return history ? { startPage: false, ...history } : null
  }
  const contents = tab.view.webContents
  if (contents.isDestroyed()) return null
  const history = savableHistory(
    contents.navigationHistory.getAllEntries(),
    contents.navigationHistory.getActiveIndex()
  )
  return history ? { startPage: false, ...history } : null
}

function stateOf(tab: Tab, translation: TabTranslation | null): TabState {
  const contents = tab.view.webContents
  if (tab.asleep) {
    return {
      id: tab.id,
      url: tab.asleep.url,
      title: tab.asleep.title,
      isLoading: false,
      loadPhase: 'idle',
      canGoBack: tab.asleep.index > 0,
      canGoForward: tab.asleep.index < tab.asleep.entries.length - 1,
      error: null,
      startPage: tab.onStartPage,
      translation: null,
      zoom: 100
    }
  }
  const history = contents.navigationHistory
  return {
    id: tab.id,
    url: contents.getURL(),
    title: contents.getTitle(),
    isLoading: contents.isLoading(),
    loadPhase: tab.phase,
    canGoBack: history.canGoBack(),
    canGoForward: history.canGoForward(),
    error: tab.error,
    startPage: tab.onStartPage && tab.error === null,
    translation: tab.error === null ? translation : null,
    zoom: Math.round(contents.getZoomFactor() * 100)
  }
}

function summaryOf(tab: Tab): TabSummary {
  const contents = tab.view.webContents
  if (tab.asleep) {
    const { url, title } = tab.asleep
    return {
      id: tab.id,
      url,
      title,
      isLoading: false,
      hasError: false,
      asleep: true,
      startPage: tab.onStartPage,
      favicon: tab.favicon
    }
  }
  if (contents.isDestroyed()) {
    return {
      id: tab.id,
      url: tab.lastUrl,
      title: '',
      isLoading: false,
      hasError: false,
      asleep: false,
      startPage: tab.onStartPage,
      favicon: tab.favicon
    }
  }
  return {
    id: tab.id,
    url: contents.getURL() || tab.lastUrl,
    title: contents.getTitle(),
    isLoading: contents.isLoading(),
    hasError: tab.error !== null,
    asleep: false,
    startPage: tab.onStartPage && tab.error === null,
    favicon: tab.error === null ? tab.favicon : null
  }
}

/** A tab the user opened (not a pop-up) that is on the blank start address. */
function showsStartPage(tab: Tab): boolean {
  if (tab.fromPage) return false
  const contents = tab.view.webContents as Electron.WebContents | undefined
  const url = contents && !contents.isDestroyed() ? contents.getURL() || tab.lastUrl : tab.lastUrl
  return url === START_PAGE_URL
}

/** Host name of an address ("" when it has none), to tell sites apart. */
function hostOf(url: string): string {
  try {
    return new URL(url).hostname
  } catch {
    return ''
  }
}
