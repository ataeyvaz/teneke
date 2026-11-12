import {
  clipboard,
  dialog,
  Menu,
  WebContentsView,
  type BaseWindow,
  type Rectangle,
  type Session
} from 'electron'
import type { LoadPhase, TabList, TabLoadError, TabState, TabSummary } from '@shared/ipc'
import { contentWebPreferences } from '../app/web-preferences'
import { buildContextMenu } from '../app/context-menu'
import { attachShortcuts, tabDigitOf, type ShortcutAction } from '../app/shortcuts'
import { guardWebContentNavigation } from '../app/navigation-guard'
import { classifyWebNavigation } from '../app/url-policy'
import type { NavigationTarget } from '../ipc/IpcRouter'
import { isActivatingInput, PopupGate } from './popup-gate'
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
  /** Tab this one was opened from (link, pop-up), for placing it next to it. */
  openerId: number | null
  /** Allows pop-ups only right after the user clicked or typed in the page. */
  popupGate: PopupGate
}

/** Where a new tab goes and whether it becomes the active one. */
interface TabPlacement {
  background: boolean
  openerId: number | null
}

export interface TabManagerOptions {
  window: BaseWindow
  contentSession: Session
  /** Address a new tab (Ctrl+T, "+") opens. */
  homepage: string
  onActiveStateChange: (state: TabState) => void
  /** The tab strip changed (a tab opened, closed, moved, or its title/loading changed). */
  onTabListChange?: (list: TabList) => void
  /** A page entered/left HTML fullscreen (e.g. a video player). */
  onHtmlFullscreenChange?: (fullscreen: boolean) => void
  /** The active tab started/stopped showing the error page (layout changes). */
  onErrorPageChange?: () => void
  /** Asked to focus the address bar (a UI concern). */
  onFocusAddress?: () => void
  /** The user closed the last tab; the window should close (Chrome behaviour). */
  onLastTabClosed?: () => void
  /** The user agent a site gets (SessionManager.userAgentFor). */
  userAgentFor?: (url: string) => string
}

const noop = (): void => undefined

/** Owns the web content views (tabs) of one window. */
export class TabManager implements NavigationTarget {
  private tabs: Tab[] = []
  private activeTabId: number | null = null
  /** Tab currently in HTML fullscreen, if any. */
  private fullscreenTabId: number | null = null
  /** Called once every tab has closed after requestCloseAll(). */
  private onAllClosed: (() => void) | null = null
  private nextId = 1
  private contentBounds: Rectangle = { x: 0, y: 0, width: 0, height: 0 }
  private readonly closedTabs = new ClosedTabStack()

  private readonly window: BaseWindow
  private readonly options: Required<TabManagerOptions>

  constructor(options: TabManagerOptions) {
    this.window = options.window
    this.options = {
      onTabListChange: noop,
      onHtmlFullscreenChange: noop,
      onErrorPageChange: noop,
      onFocusAddress: noop,
      onLastTabClosed: noop,
      userAgentFor: (): string => '',
      ...options
    }
  }

  /**
   * Opens `url` (an already-validated http(s) URL) in a new tab, active unless
   * `background` (link opened from the context menu).
   */
  openTab(url: string, placement: TabPlacement = { background: false, openerId: null }): number {
    const view = new WebContentsView({
      webPreferences: { ...contentWebPreferences(), session: this.options.contentSession }
    })
    const tab = this.addTab(view, url, placement)
    this.load(view, url)
    return tab.id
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
    if (!opener.popupGate.tryOpen(Date.now())) {
      console.warn('[tabs] Blocked pop-up without a user click:', url)
      return { action: 'deny' }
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
        this.addTab(view, url, {
          background: disposition === 'background-tab',
          openerId: opener.id
        })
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
      openerId: placement.openerId,
      popupGate: new PopupGate()
    }

    guardWebContentNavigation(view.webContents, (popupUrl, disposition) =>
      this.handlePopup(tab, popupUrl, disposition)
    )
    // Clicks and key presses in the page allow one pop-up shortly after.
    view.webContents.on('input-event', (_event, input) => {
      if (isActivatingInput(input.type)) tab.popupGate.noteActivation(Date.now())
    })

    const changed = (): void => {
      this.emitIfActive(tab)
      this.emitList()
    }
    const setPhase = (phase: LoadPhase): void => {
      if (tab.phase === phase) return
      tab.phase = phase
      changed()
    }
    view.webContents.on('did-start-loading', changed)
    view.webContents.on('did-stop-loading', () => {
      // Stopped before the server answered (Stop button, blocked redirect):
      // the old page is still shown, so the indicator goes back to neutral.
      if (tab.error !== null) tab.phase = 'failed'
      else if (tab.phase === 'started') tab.phase = 'idle'
      else if (tab.phase !== 'idle') tab.phase = 'done'
      changed()
    })
    view.webContents.on('page-title-updated', changed)
    view.webContents.on('did-navigate', (_event, url) => {
      tab.lastUrl = url
      if (tab.phase === 'started') tab.phase = 'responded'
      changed()
    })
    view.webContents.on('did-navigate-in-page', (_event, url, isMainFrame) => {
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
      tab.error = { code, description, url: failedUrl }
      tab.lastUrl = failedUrl
      tab.phase = 'failed'
      this.applyVisibility()
      changed()
    })
    // Any new main-frame navigation (retry, back, forward, typing) clears the
    // error. Chromium's own internal error document is not a "new" navigation.
    view.webContents.on('did-start-navigation', (details) => {
      if (!details.isMainFrame || details.isSameDocument) return
      if (details.url.startsWith('chrome-error://')) return
      setPhase('started')
      if (tab.error === null) return
      tab.error = null
      this.applyVisibility()
    })
    view.webContents.on('render-process-gone', (_event, details) => {
      console.error(`[tabs] Renderer of tab ${String(tab.id)} gone:`, details.reason)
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
      const menu = Menu.buildFromTemplate(
        buildContextMenu(params, {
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

    view.webContents.once('destroyed', () => {
      this.removeTab(tab)
    })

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
      this.activate(tab.id)
    }
    return tab
  }

  /** New tab with the home page; the address bar gets the focus (Ctrl+T, "+"). */
  newTab(): void {
    this.openTab(this.options.homepage)
    this.options.onFocusAddress()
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
    if (!tab) return false
    this.activate(id)
    if (tab.error === null && !tab.view.webContents.isDestroyed()) tab.view.webContents.focus()
    return true
  }

  /** Moves a tab to another position in the strip (drag and drop). */
  moveTab(id: number, toIndex: number): boolean {
    if (!this.find(id)) return false
    const order = moveTo(this.ids(), id, toIndex)
    this.tabs = order.map((tabId) => this.find(tabId)).filter((tab) => tab !== undefined)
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

  /** Loads an already-validated http(s) URL in the active tab. */
  navigateActive(url: string): void {
    const tab = this.activeTab()
    if (tab) this.load(tab.view, url)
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

  stop(): void {
    this.activeTab()?.view.webContents.stop()
  }

  /** True while the active tab shows the error page instead of the website. */
  activeHasError(): boolean {
    return this.activeTab()?.error != null
  }

  /** State of the active tab, or null when there is none. */
  activeState(): TabState | null {
    const tab = this.activeTab()
    return tab ? stateOf(tab) : null
  }

  /** All tabs in strip order. */
  tabList(): TabList {
    return { tabs: this.tabs.map(summaryOf), activeId: this.activeTabId }
  }

  /**
   * Closes every tab the way Chrome does when a window closes: each page gets
   * its beforeunload ("unsaved changes?") chance first. `onAllClosed` runs only
   * once all tabs are gone; if the user chooses to stay on a page, it never
   * runs and the window stays open.
   */
  requestCloseAll(onAllClosed: () => void): void {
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

  setBounds(bounds: Rectangle): void {
    this.contentBounds = bounds
    for (const tab of this.tabs) tab.view.setBounds(bounds)
  }

  /**
   * Called from the window's 'closed' event. The window is already destroyed
   * at that point, so only the views' web contents are closed here (touching
   * window.contentView would throw "Object has been destroyed").
   */
  destroyAll(): void {
    for (const tab of this.tabs) {
      if (!tab.view.webContents.isDestroyed()) tab.view.webContents.close()
    }
    this.tabs = []
    this.activeTabId = null
  }

  private get closingAll(): boolean {
    return this.onAllClosed !== null
  }

  /** Only the active tab is visible, and not while it shows the error page. */
  private applyVisibility(): void {
    for (const tab of this.tabs) {
      if (tab.view.webContents.isDestroyed()) continue
      tab.view.setVisible(tab.id === this.activeTabId && tab.error === null)
    }
    this.options.onErrorPageChange()
  }

  private activate(id: number): void {
    const previous = this.activeTabId
    this.activeTabId = id
    for (const tab of this.tabs) tab.view.setBounds(this.contentBounds)
    this.applyVisibility()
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
    const next = activeAfterClose(this.ids(), tab.id)
    this.tabs = this.tabs.filter((t) => t.id !== tab.id)
    if (!this.window.isDestroyed()) this.window.contentView.removeChildView(tab.view)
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
    if (this.activeTabId === tab.id && next !== null) this.activate(next)
    else this.emitList()
  }

  private find(id: number): Tab | undefined {
    return this.tabs.find((tab) => tab.id === id)
  }

  private ids(): number[] {
    return this.tabs.map((tab) => tab.id)
  }

  private activeTab(): Tab | undefined {
    return this.activeTabId === null ? undefined : this.find(this.activeTabId)
  }

  private emitIfActive(tab: Tab): void {
    if (tab.id !== this.activeTabId || tab.view.webContents.isDestroyed()) return
    this.options.onActiveStateChange(stateOf(tab))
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

function stateOf(tab: Tab): TabState {
  const contents = tab.view.webContents
  const history = contents.navigationHistory
  return {
    id: tab.id,
    url: contents.getURL(),
    title: contents.getTitle(),
    isLoading: contents.isLoading(),
    loadPhase: tab.phase,
    canGoBack: history.canGoBack(),
    canGoForward: history.canGoForward(),
    error: tab.error
  }
}

function summaryOf(tab: Tab): TabSummary {
  const contents = tab.view.webContents
  if (contents.isDestroyed()) {
    return { id: tab.id, url: tab.lastUrl, title: '', isLoading: false, hasError: false }
  }
  return {
    id: tab.id,
    url: contents.getURL() || tab.lastUrl,
    title: contents.getTitle(),
    isLoading: contents.isLoading(),
    hasError: tab.error !== null
  }
}
