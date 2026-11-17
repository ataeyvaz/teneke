/// <reference types="electron-vite/node" />
import { join } from 'node:path'
import { folderMenuTemplate } from '../bookmarks/folder-menu'
import { classifyWebNavigation } from './url-policy'
import appIcon from '../../../resources/icon.png?asset'
import { app, BaseWindow, Menu, nativeTheme, screen, WebContentsView, type Session } from 'electron'
import { PdfBasket } from '../capture/PdfBasket'
import { pdfImageTools } from '../capture/pdf-image-tools'
import { ScreenCapture } from '../capture/ScreenCapture'
import { ScreenRecorder } from '../capture/ScreenRecorder'
import { recordingLimitMs } from '../capture/capture-files'
import { resolveDualSearchTemplates } from './dual-search-config'
import { PERMISSION_BAR_HEIGHT, TITLE_MOTTO } from '@shared/constants'
import { IpcChannel, type TabList, type TabState, type UiPanel } from '@shared/ipc'
import type { HistoryStore } from '../history/HistoryStore'
import type { SessionRecorder } from '../session/SessionRecorder'
import type { SavedWindow } from '../session/session-state'
import type { BookmarkStore } from '../bookmarks/BookmarkStore'
import type { ReadingListStore } from '../reading/ReadingListStore'
import { BOOKMARK_BAR_HEIGHT } from '@shared/bookmarks'
import { FIND_BAR_HEIGHT } from '@shared/page-tools'
import type { Suggestion } from '@shared/history'
import {
  combineSuggestions,
  fetchSuggestions,
  MAX_BOOKMARK_SUGGESTIONS,
  MAX_HISTORY_SUGGESTIONS
} from '../history/suggestions'
import { EMPTY_SITE_STATUS, type PermissionPromptView, type SiteStatus } from '@shared/permissions'
import {
  acceptsAnswer,
  pickPrompt,
  promptView,
  siteLabel,
  type PermissionPrompts
} from '../permissions/PermissionPrompts'
import { siteOf } from '../permissions/permission-policy'
import { siteMenuTemplate } from '../permissions/site-menu'
import { shieldMenuTemplate, type ShieldBlocking } from '../blocker/shield-menu'
import { PasswordBar } from '../passwords/PasswordBar'
import { PageTextRecorder } from '../history/PageTextRecorder'
import {
  MAX_LOOKALIKE_TRUSTED,
  type LookalikeAnswer,
  type LookalikeWarning
} from '@shared/lookalike'
import { loginSite } from '../fire/login-watch'
import type { PasswordService } from '../passwords/PasswordService'
import type { Vault } from '../passwords/Vault'
import type { PageShield } from '../blocker/PageShield'
import type { DownloadManager } from '../downloads/DownloadManager'
import type { HttpsFallback, TabManagerOptions } from '../tabs/TabManager'
import { taskbarProgress } from '../downloads/taskbar-progress'
import { resolvedTheme, windowBackground } from './window-theme'
import type { IpcRouter, PermissionControl } from '../ipc/IpcRouter'
import type { SessionManager } from '../sessions/SessionManager'
import type { SettingsStore } from '../settings/SettingsStore'
import { START_PAGE_URL, TabManager } from '../tabs/TabManager'
import { contentArea } from './window-layout'
import { HelloDialogWatcher } from './HelloDialogWatcher'
import { startsHelloWatch } from './hello-dialog'
import { sleepThresholdMs } from '../tabs/tab-sleep'
import type { WeatherService } from '../weather/WeatherService'
import { buildWindowTitle, msUntilNextMinute } from './title-bar'
import { buildContextMenu } from './context-menu'
import { attachShortcuts } from './shortcuts'
import { guardUiNavigation } from './navigation-guard'
import { uiWebPreferences } from './web-preferences'
import type { FireTabs } from '../fire/FireService'
import { LoginWatcher } from '../fire/LoginWatcher'
import { shouldSuggest, startsLoginCheck } from '../fire/login-watch'
import { withFireproof } from '../fire/fire-policy'
import { MAX_FIREPROOF_SITES, type FireSuggestionAnswer } from '@shared/fire'
import {
  MIN_WINDOW_HEIGHT,
  MIN_WINDOW_WIDTH,
  type SavedWindowState,
  type WindowPlacement
} from './window-state'

export interface UiSource {
  /** URL the UI is loaded from (app://ui/index.html or the Vite dev server). */
  url: string
  /** Origin the UI view is pinned to. */
  origin: string
  isDev: boolean
}

/**
 * Main browser window: a BaseWindow holding two kinds of isolated views.
 *  - one UI view (toolbar strip at the top, our own React app, own session)
 *  - web content views (sites, managed by TabManager, separate session)
 * Web content never runs in the UI renderer (CLAUDE.md section 4).
 */
/** What every window shares (app-wide services). */
export interface WindowDeps {
  sessions: SessionManager
  ipc: IpcRouter
  ui: UiSource
  weather: WeatherService
  settings: SettingsStore
  downloads: DownloadManager
  httpsFallback: HttpsFallback
  safeBrowsing: TabManagerOptions['safeBrowsing']
  siteAdBlock: TabManagerOptions['siteAdBlock']
  siteFireproof: TabManagerOptions['siteFireproof']
  siteDarkMode: TabManagerOptions['siteDarkMode']
  /** The password vault (pages: saving and filling) and its settings panel service. */
  vault: Vault
  passwords: PasswordService
  /** Whether a page's text may be kept for searching the history. */
  pageTextAllowed: (pageUrl: string) => boolean
  /** Look-alike guard: the warning for a page address, or null. */
  lookalikeFor: (pageUrl: string) => LookalikeWarning | null
  bookmarks: BookmarkStore
  readingList: ReadingListStore
  pageTranslation: TabManagerOptions['pageTranslation']
  /** Ctrl+Shift+N. */
  openPrivateWindow: () => void
  /** Fire button: normal windows register their tabs (private windows never do). */
  fire: { register(tabs: FireTabs): () => void }
  /** Privacy dashboard: ads and trackers blocked per page. */
  shield: Pick<PageShield, 'countOf' | 'ownersOf' | 'subscribe'>
  /** Load indicator: when each page last made a request. */
  networkActivity: TabManagerOptions['networkActivity']
  /** Where a new window opens (the last saved size, position, maximized). */
  windowPlacement: () => WindowPlacement
}

/** What makes a window normal or private. */
export interface WindowKind {
  /** The permission questions of this window's session. */
  prompts: PermissionPrompts
  /** Visits are recorded here; null for a private window. */
  history: HistoryStore | null
  /** Session restore: where the tabs are saved and the tabs to open; null for a private window. */
  session: { recorder: SessionRecorder; restore: SavedWindow | null } | null
  /** A private window's own in-memory session; null for a normal window. */
  privateSession: Session | null
  /** Keeps the window's size and position when it closes; null: not kept (private window). */
  saveWindowState: ((state: SavedWindowState) => void) | null
}

export function createMainWindow(deps: WindowDeps, kind: WindowKind): BaseWindow {
  const {
    sessions,
    ipc,
    ui,
    weather,
    settings,
    downloads,
    httpsFallback,
    safeBrowsing,
    siteAdBlock,
    siteFireproof,
    siteDarkMode,
    bookmarks,
    pageTranslation,
    openPrivateWindow
  } = deps
  const { prompts, history, session, privateSession, saveWindowState } = kind
  const placement = deps.windowPlacement()
  const win = new BaseWindow({
    ...placement.bounds,
    minWidth: MIN_WINDOW_WIDTH,
    minHeight: MIN_WINDOW_HEIGHT,
    show: false,
    title: TITLE_MOTTO,
    // The packaged exe carries icon.ico (electron-builder) and Windows uses
    // it; resources/ is not packaged, so the file is for dev runs only.
    ...(app.isPackaged ? {} : { icon: appIcon }),
    backgroundColor: windowBackground(
      settings.get().theme,
      privateSession !== null,
      nativeTheme.shouldUseDarkColors
    )
  })

  const uiView = new WebContentsView({
    webPreferences: {
      ...uiWebPreferences({ preloadPath: join(__dirname, '../preload/index.js'), isDev: ui.isDev }),
      session: sessions.uiSession
    }
  })
  // Clear: the UI paints its own background, except over the page area while
  // the address bar's suggestion list is open above the pages (see overlay).
  uiView.setBackgroundColor('#00000000')
  guardUiNavigation(uiView.webContents, ui.origin)
  // Right-click in the address bar: cut / copy / paste / select all.
  uiView.webContents.on('context-menu', (_event, params) => {
    if (!params.isEditable || win.isDestroyed()) return
    const noop = (): void => undefined
    Menu.buildFromTemplate(
      buildContextMenu(params, {
        canGoBack: false,
        canGoForward: false,
        goBack: noop,
        goForward: noop,
        reload: noop,
        copyText: noop,
        saveImage: noop
      })
    ).popup({ window: win })
  })
  win.contentView.addChildView(uiView)

  // Title bar: motto · clock · weather — page title (owner request 2026-11-12).
  let pageTitle = ''
  const updateTitle = (): void => {
    if (win.isDestroyed()) return
    win.setTitle(
      buildWindowTitle({
        motto: privateSession ? `Gizli pencere · ${TITLE_MOTTO}` : TITLE_MOTTO,
        now: new Date(),
        place: settings.get().weather.place.name,
        // "Hava durumunu göster" off: no weather in the title.
        weather: settings.get().weather.enabled ? weather.current() : null,
        pageTitle
      })
    )
  }
  updateTitle()
  const unsubscribeWeather = weather.subscribe(updateTitle)
  // The clock flips exactly on the minute.
  let clockTimer: NodeJS.Timeout | null = null
  const scheduleClock = (): void => {
    clockTimer = setTimeout(() => {
      updateTitle()
      scheduleClock()
    }, msUntilNextMinute(new Date()))
  }
  scheduleClock()

  // Look-alike guard: the active page's warning (a closed one stays closed
  // for that site until the window closes).
  let lookalike: LookalikeWarning | null = null
  let lookalikeUrl: string | null = null
  const dismissedLookalikes = new Set<string>()
  const sendLookalike = (): void => {
    if (!uiView.webContents.isDestroyed()) {
      uiView.webContents.send(IpcChannel.lookalikeWarning, lookalike)
    }
  }
  const updateLookalike = (pageUrl: string | null): void => {
    if (pageUrl === lookalikeUrl) return
    lookalikeUrl = pageUrl
    const found = pageUrl === null ? null : deps.lookalikeFor(pageUrl)
    const next = found !== null && !dismissedLookalikes.has(found.site) ? found : null
    if (JSON.stringify(next) === JSON.stringify(lookalike)) return
    lookalike = next
    sendLookalike()
  }
  const siteNameOf = (pageUrl: string): string | null => {
    try {
      return loginSite(new URL(pageUrl).hostname)
    } catch {
      return null
    }
  }
  const answerLookalike = (answer: LookalikeAnswer): boolean => {
    const shown = lookalike
    if (shown === null || lookalikeUrl === null) return false
    if (answer === 'trust') {
      const site = siteNameOf(lookalikeUrl)
      const trustedSites = settings.get().lookalikeTrusted
      if (site !== null && !trustedSites.includes(site)) {
        settings.set('lookalikeTrusted', [...trustedSites, site].slice(-MAX_LOOKALIKE_TRUSTED))
      }
    }
    dismissedLookalikes.add(shown.site)
    lookalike = null
    sendLookalike()
    return true
  }

  const sendTabState = (state: TabState): void => {
    if (win.isDestroyed()) return
    if (pageTitle !== state.title) {
      pageTitle = state.title
      updateTitle()
    }
    if (!uiView.webContents.isDestroyed()) uiView.webContents.send(IpcChannel.tabState, state)
    updateLookalike(state.startPage ? null : state.url)
  }
  // HTML fullscreen (video players, games): the page covers the whole screen
  // and the toolbar is hidden. Esc (handled by Chromium) leaves it again.
  let htmlFullscreen = false
  // What the window looked like before full screen: that is what is kept
  // when it closes (full screen itself is never restored).
  let beforeFullscreen: SavedWindowState | null = null
  const setHtmlFullscreen = (fullscreen: boolean): void => {
    if (win.isDestroyed() || htmlFullscreen === fullscreen) return
    htmlFullscreen = fullscreen
    if (fullscreen && !win.isFullScreen()) {
      beforeFullscreen = { bounds: win.getNormalBounds(), maximized: win.isMaximized() }
    } else if (!fullscreen) beforeFullscreen = null
    if (fullscreen) setOverlay(false)
    uiView.setVisible(!fullscreen)
    win.setFullScreen(fullscreen)
    layout()
  }

  const focusAddress = (): void => {
    if (win.isDestroyed() || htmlFullscreen || uiView.webContents.isDestroyed()) return
    uiView.webContents.focus()
    uiView.webContents.send(IpcChannel.focusAddress)
  }

  // Set once the tabs exist: another tab on screen may have another question.
  let afterTabListChange = (): void => undefined
  // F1 / Ctrl+H, whichever view has the focus. In HTML fullscreen the UI is hidden.
  const openPanel = (panel: UiPanel): void => {
    if (win.isDestroyed() || htmlFullscreen || uiView.webContents.isDestroyed()) return
    uiView.webContents.focus()
    uiView.webContents.send(IpcChannel.openPanel, panel)
  }

  const sendTabList = (list: TabList): void => {
    if (win.isDestroyed() || uiView.webContents.isDestroyed()) return
    uiView.webContents.send(IpcChannel.tabList, list)
    afterTabListChange()
    session?.recorder.changed()
  }

  // A new tab (and the first tab) shows the start page unless the user chose
  // the home page in the settings.
  const newTabUrl = (): string => {
    const current = settings.get()
    return current.newTabPage === 'start' ? START_PAGE_URL : current.homepage
  }

  // Windows opens the passkey (Windows Hello) dialog behind the window; after
  // a click / Enter in a page we watch for it and bring it forward.
  const helloDialog = process.platform === 'win32' ? new HelloDialogWatcher(win) : null

  // Fire button: after a login, offer to protect the site (normal windows only;
  // a private window keeps nothing). The offer names one site at a time.
  let fireSuggestion: string | null = null
  const sendFireSuggestion = (): void => {
    if (!uiView.webContents.isDestroyed()) {
      uiView.webContents.send(IpcChannel.fireSuggest, fireSuggestion)
    }
  }
  const loginWatcher = session
    ? new LoginWatcher({
        shouldSuggest: (site) =>
          shouldSuggest(site, settings.get().fireproofSites, settings.get().fireproofDeclined),
        onSuggest: (site) => {
          fireSuggestion = site
          sendFireSuggestion()
        }
      })
    : null
  const answerFireSuggestion = (answer: FireSuggestionAnswer): boolean => {
    const site = fireSuggestion
    if (site === null) return false
    fireSuggestion = null
    sendFireSuggestion()
    const current = settings.get()
    if (answer === 'protect') {
      settings.set('fireproofSites', withFireproof(current.fireproofSites, site, true))
    } else if (answer === 'never' && !current.fireproofDeclined.includes(site)) {
      settings.set(
        'fireproofDeclined',
        [...current.fireproofDeclined, site].slice(-MAX_FIREPROOF_SITES)
      )
    }
    return true
  }

  // Password manager: "save?" after a login (normal windows only), filling on
  // login pages, the master password asked in the toolbar when locked.
  const passwordBar = new PasswordBar({
    vault: deps.vault,
    canSave: session !== null,
    send: (prompt) => {
      if (!uiView.webContents.isDestroyed()) {
        uiView.webContents.send(IpcChannel.passwordPrompt, prompt)
      }
    },
    saveWithoutVault: (login) => {
      deps.passwords.holdLogin(login)
      openPanel('passwords')
    }
  })
  // Searching the history by page text: normal windows only (they have a history).
  const pageText = history
    ? new PageTextRecorder({
        allowed: deps.pageTextAllowed,
        save: (pageUrl, title, text) => {
          try {
            history.savePageText(pageUrl, title, text)
          } catch (error) {
            console.warn('[history] Page text not kept:', error)
          }
        }
      })
    : null
  const unsubscribeVault = deps.vault.onChange(() => {
    passwordBar.vaultChanged()
    if (!uiView.webContents.isDestroyed()) {
      uiView.webContents.send(IpcChannel.vaultState, deps.vault.state())
    }
  })

  const tabs = new TabManager({
    window: win,
    networkActivity: deps.networkActivity,
    onPageInput: (type, key, contents) => {
      if (startsHelloWatch(type, key)) helloDialog?.noteActivation()
      if (startsLoginCheck(type, key)) {
        loginWatcher?.check(contents)
        passwordBar.noteInput(contents)
      }
    },
    onPageCreated: (contents) => {
      passwordBar.attach(contents)
      pageText?.attach(contents)
    },
    contentSession: privateSession ?? sessions.contentSession,
    homepage: () => settings.get().homepage,
    newTabUrl,
    isDualSearchEnabled: () => settings.get().dualSearch,
    dualSearchTemplates: resolveDualSearchTemplates(app.isPackaged, process.env),
    onActiveStateChange: sendTabState,
    onTabListChange: sendTabList,
    onHtmlFullscreenChange: setHtmlFullscreen,
    onFocusAddress: focusAddress,
    onOpenPanel: openPanel,
    onFindResult: (result) => {
      if (win.isDestroyed() || uiView.webContents.isDestroyed()) return
      uiView.webContents.send(IpcChannel.findResult, result)
    },
    onWindowShortcut: (action) => {
      if (action === 'privateWindow') openPrivateWindow()
      else if (action === 'bookmark') toggleBookmark()
      else {
        // Ctrl+Shift+B: always shown <-> shown on new tabs only.
        const mode = settings.get().bookmarkBar === 'always' ? 'new-tab' : 'always'
        settings.set('bookmarkBar', mode)
      }
    },
    // The private window has no history.
    ...(history
      ? {
          recordVisit: (url: string, title: string) => history.addVisit(url, title),
          visitTitle: (id: number, title: string) => {
            history.setTitle(id, title)
          }
        }
      : {}),
    onLastTabClosed: () => {
      if (!win.isDestroyed()) win.close()
    },
    userAgentFor: (url) => sessions.userAgentFor(url),
    httpsFallback,
    safeBrowsing,
    siteAdBlock,
    // A private window keeps nothing: protecting a site from it means nothing.
    siteFireproof: session ? siteFireproof : () => null,
    // A private window leaves no trace: no site names written to the settings
    // (the general switch still applies there).
    siteDarkMode: session ? siteDarkMode : () => null,
    pageTranslation,
    translationTarget: () => settings.get().translationTarget,
    sleepAfterMs: () =>
      sleepThresholdMs(settings.get().tabSleepMinutes, app.isPackaged, process.env),
    // A tab that may be in a call is never put to sleep.
    holdsMedia: (contentsId) => prompts.mediaInUse(contentsId).length > 0,
    popupsAllowed: (site) => prompts.decisionsFor(site).popups === 'allow',
    onSiteStatusChange: () => {
      afterTabListChange()
    }
  })
  // The fire button forgets this window's back/forward lists (never a private window's).
  const unregisterFire = session ? deps.fire.register(tabs) : (): void => undefined
  attachShortcuts(uiView.webContents, (action) => {
    tabs.runShortcut(action)
  })
  // "PDF'e ekle": screenshots collected in memory, written as one PDF into
  // Documents\Teneke. The UI only sees previews and ids.
  const pdfBasket = new PdfBasket({
    tools: pdfImageTools,
    documentsDir: () => app.getPath('documents'),
    onChange: (items) => {
      if (win.isDestroyed() || uiView.webContents.isDestroyed()) return
      uiView.webContents.send(IpcChannel.pdfChanged, items)
    },
    // "Klasörde göster" in the toolbar note shows the PDF.
    onSaved: (path) => {
      capture.rememberSaved(path)
    }
  })
  const capture = new ScreenCapture({
    source: tabs,
    ui: uiView.webContents,
    basket: pdfBasket,
    picturesDir: () => app.getPath('pictures'),
    displayScale: () =>
      win.isDestroyed() ? 1 : screen.getDisplayMatching(win.getBounds()).scaleFactor
  })
  const recorder = new ScreenRecorder({
    ui: uiView.webContents,
    gate: sessions.selfCaptureGate,
    sourceId: () => win.getMediaSourceId(),
    videosDir: () => app.getPath('videos'),
    limitMs: () =>
      recordingLimitMs(settings.get().recordingLimitMinutes, app.isPackaged, process.env),
    onSaved: (path) => {
      capture.rememberSaved(path)
    }
  })

  // Site permission question (camera, microphone...): a bar the UI draws
  // right above the page of the tab that asked. The UI only gets a ready
  // site name and what is asked, and sends back the question's id.
  let prompt: { view: PermissionPromptView; shownAt: number } | null = null
  const sendPrompt = (): void => {
    if (win.isDestroyed() || uiView.webContents.isDestroyed()) return
    uiView.webContents.send(IpcChannel.permissionPrompt, prompt?.view ?? null)
  }
  // What the toolbar shows about the active tab's page: camera / microphone
  // it was let use, pop-ups that were blocked.
  let siteStatus: SiteStatus = EMPTY_SITE_STATUS
  // The address bar shield: is blocking on for this site (by main's own reading of the page)?
  const shieldBlocking = (site: string): ShieldBlocking => {
    const control = siteAdBlock?.(site) ?? null
    if (control === null) return 'off'
    return control.blocked ? 'on' : 'site-off'
  }
  const sendSiteStatus = (): void => {
    if (win.isDestroyed() || uiView.webContents.isDestroyed()) return
    uiView.webContents.send(IpcChannel.siteStatus, siteStatus)
  }
  // The find bar (Ctrl+F) takes a strip right above the page while open.
  let findOpen = false

  // The star / Ctrl+D: the page bookmarked is the active tab's, as main sees it.
  const toggleBookmark = (): boolean => {
    const state = tabs.activeState()
    if (!state || state.startPage || state.error !== null) return false
    return bookmarks.toggle(state.url, state.title)
  }
  const sendBookmarks = (): void => {
    if (win.isDestroyed() || uiView.webContents.isDestroyed()) return
    uiView.webContents.send(IpcChannel.bookmarksChanged, bookmarks.list())
  }
  const unsubscribeBookmarks = bookmarks.subscribe(sendBookmarks)
  // Reading list: the page added is the active tab's, as main sees it.
  const addToReadingList = (): boolean => {
    const state = tabs.activeState()
    if (!state || state.startPage || state.error !== null) return false
    return deps.readingList.add(state.url, state.title)
  }
  const unsubscribeReading = deps.readingList.subscribe((list) => {
    if (win.isDestroyed() || uiView.webContents.isDestroyed()) return
    uiView.webContents.send(IpcChannel.readingChanged, list)
  })

  // Address bar suggestions: visits from this profile's history and, when the
  // setting allows, the search engine's (the private window gets neither).
  const suggest = async (text: string): Promise<Suggestion[]> => {
    if (!history) return []
    const marked = bookmarks.suggest(text, MAX_BOOKMARK_SUGGESTIONS)
    const visits = history.suggest(text, MAX_HISTORY_SUGGESTIONS)
    const current = settings.get()
    const searches = current.searchSuggestions
      ? await fetchSuggestions(sessions.servicesSession, current.searchEngine, text)
      : []
    return combineSuggestions(text, marked, visits, searches)
  }
  // The suggestion list must cover the page: the UI view goes above the
  // pages while it is open, and back below them afterwards.
  let raised = false
  const setOverlay = (raise: boolean): void => {
    if (win.isDestroyed() || raised === raise) return
    if (raise && htmlFullscreen) return
    raised = raise
    if (raise) win.contentView.addChildView(uiView)
    else win.contentView.addChildView(uiView, 0)
  }

  const permissionControl: PermissionControl = {
    answer: (promptId, answer) => {
      const shown = prompt ? { id: prompt.view.id, shownAt: prompt.shownAt } : null
      if (!acceptsAnswer(shown, promptId, Date.now())) {
        console.warn('[permissions] Ignored an answer for a question that is not on screen')
        return false
      }
      return prompts.answer(promptId, answer)
    },
    showSiteMenu: () => {
      const page = tabs.activePage()
      if (!page || win.isDestroyed()) return false
      Menu.buildFromTemplate(
        siteMenuTemplate(
          siteLabel(page.site),
          prompts.decisionsFor(page.site),
          prompts.mediaInUse(page.contentsId),
          {
            blocked: page.blockedPopups,
            lastHost:
              page.lastBlockedPopup === null ? null : siteLabel(siteOf(page.lastBlockedPopup))
          },
          {
            openBlockedPopup: () => {
              tabs.openBlockedPopup()
            },
            decide: (kind, decision) => {
              if (!prompts.decide(page.site, kind, decision)) {
                console.warn('[permissions] Could not store a site menu choice')
              }
            },
            reload: () => {
              tabs.reload()
            }
          }
        )
      ).popup({ window: win })
      return true
    }
  }
  ipc.attach(uiView.webContents, {
    navigation: tabs,
    capture,
    record: recorder,
    permissions: permissionControl,
    pdf: pdfBasket,
    suggest,
    overlay: setOverlay,
    toggleBookmark: () => toggleBookmark(),
    findInPage: (text, forward, again) => {
      tabs.findInPage(text, forward, again)
    },
    findBar: (open) => {
      if (findOpen === open) return
      findOpen = open
      if (!open) tabs.stopFind()
      layout()
    },
    zoom: (action) => {
      tabs.zoom(action)
    },
    answerFireSuggestion,
    addToReadingList,
    passwordBar,
    answerLookalike,
    showBookmarkFolder: (folder) => {
      if (win.isDestroyed()) return false
      Menu.buildFromTemplate(
        folderMenuTemplate(bookmarks.list(), folder, (id) => {
          const url = bookmarks.urlOf(id)
          if (url !== null && classifyWebNavigation(url) === 'allow') {
            tabs.navigateInput({ kind: 'url', url })
          }
        })
      ).popup({ window: win })
      return true
    },
    showShieldMenu: () => {
      const page = tabs.activePage()
      if (!page || win.isDestroyed()) return false
      Menu.buildFromTemplate(
        shieldMenuTemplate(
          siteLabel(page.site),
          deps.shield.countOf(page.contentsId),
          deps.shield.ownersOf(page.contentsId),
          shieldBlocking(page.site),
          {
            setBlocked: (on) => {
              // Read again: the page may have changed while the menu was open.
              const current = tabs.activePage()
              if (current?.site !== page.site) return
              siteAdBlock?.(page.site)?.setBlocked(on)
              tabs.reload()
            }
          }
        )
      ).popup({ window: win })
      return true
    }
  })

  const layout = (): void => {
    if (win.isDestroyed()) return
    const { width, height } = win.getContentBounds()
    const bar = prompt ? PERMISSION_BAR_HEIGHT : 0
    // "Always" bookmark bar: right above the page (on new tabs only, the UI
    // draws it inside the start page instead).
    const bookmarkBar = settings.get().bookmarkBar === 'always' ? BOOKMARK_BAR_HEIGHT : 0
    const findBar = findOpen ? FIND_BAR_HEIGHT : 0
    if (htmlFullscreen) {
      // A question must be seen even while a page fills the screen: the UI
      // comes back just for its bar, above the page.
      uiView.setVisible(bar > 0)
      uiView.setBounds({ x: 0, y: 0, width, height })
      tabs.setBounds({ x: 0, y: Math.min(bar, height), width, height: Math.max(0, height - bar) })
      return
    }
    // The UI view covers the whole window behind the pages: its bars sit
    // around the page area, and it draws the start page, the error page and
    // the panels where a page is hidden (the layout setting places the bars).
    uiView.setBounds({ x: 0, y: 0, width, height })
    tabs.setBounds(
      contentArea({ width, height }, settings.get().layout, bar + bookmarkBar + findBar)
    )
  }
  layout()
  win.on('resize', layout)

  const updatePrompt = (): void => {
    if (win.isDestroyed()) return
    const page = tabs.activePage()
    const status: SiteStatus = {
      mediaUse: page ? prompts.mediaInUse(page.contentsId) : [],
      blockedPopups: page?.blockedPopups ?? 0,
      shield: page
        ? {
            blocked: deps.shield.countOf(page.contentsId),
            blocking: shieldBlocking(page.site) === 'on'
          }
        : null
    }
    if (JSON.stringify(status) !== JSON.stringify(siteStatus)) {
      siteStatus = status
      sendSiteStatus()
    }
    const next = pickPrompt(prompts.open(), tabs.shownContentsIds())
    if ((next?.id ?? null) === (prompt?.view.id ?? null)) return
    prompt = next ? { view: promptView(next), shownAt: Date.now() } : null
    // Room first, then the bar: it is never drawn over the toolbar.
    layout()
    sendPrompt()
  }
  afterTabListChange = updatePrompt
  const unsubscribePrompts = prompts.subscribe(updatePrompt)
  const unsubscribeShield = deps.shield.subscribe(updatePrompt)

  // The first tab opens once the browser identity (client hints) is ready,
  // so even the very first request carries consistent headers.
  let homepageOpened = false
  const openHomepage = (): void => {
    if (homepageOpened || win.isDestroyed()) return
    homepageOpened = true
    const saved = session?.restore
    if (saved && saved.tabs.length > 0) tabs.restore(saved)
    // The user may have typed an address already (it opened a tab).
    else if (tabs.tabList().tabs.length === 0) tabs.openTab(newTabUrl())
    // Saved from now on (not before: an empty window must not replace the last session).
    session?.recorder.add(windowId, tabs)
  }
  uiView.webContents.once('did-finish-load', () => {
    // The window may have been closed while the UI was still loading.
    if (win.isDestroyed()) return
    showWindow()
    void sessions.applyBrowserIdentity(uiView.webContents).finally(openHomepage)
  })
  // The UI may (re)load after the first tab already reported its state.
  uiView.webContents.on('did-finish-load', () => {
    if (win.isDestroyed()) return
    // A reloaded UI has no selection screen: never leave the pages hidden.
    capture.cancel()
    // ...and no open suggestion list: the pages come back on top.
    setOverlay(false)
    // ...and no find bar.
    if (findOpen) {
      findOpen = false
      tabs.stopFind()
      layout()
    }
    // ...and no recorder: keep what was recorded so far.
    recorder.abandon()
    const state = tabs.activeState()
    if (state) sendTabState(state)
    sendTabList(tabs.tabList())
    // The reloaded UI starts its own "buttons not usable yet" wait again.
    if (prompt) prompt.shownAt = Date.now()
    sendPrompt()
    sendSiteStatus()
    uiView.webContents.send(IpcChannel.pdfChanged, pdfBasket.list())
    sendBookmarks()
    if (fireSuggestion !== null) sendFireSuggestion()
    uiView.webContents.send(IpcChannel.passwordPrompt, passwordBar.current())
    sendLookalike()
    uiView.webContents.send(IpcChannel.vaultState, deps.vault.state())
    applyTheme()
  })
  uiView.webContents.on('render-process-gone', (_event, details) => {
    console.error('[window] UI renderer gone:', details.reason)
  })

  // A setting changed (in this or another window): tell the UI, refresh what
  // shows it (dual search switch, weather in the title).
  // The theme (setting, and Windows for "system"): the window's background
  // and the interface's look, decided here and sent to the UI.
  const applyTheme = (): void => {
    if (win.isDestroyed()) return
    const { theme } = settings.get()
    const windowsDark = nativeTheme.shouldUseDarkColors
    win.setBackgroundColor(windowBackground(theme, privateSession !== null, windowsDark))
    if (!uiView.webContents.isDestroyed()) {
      uiView.webContents.send(IpcChannel.uiTheme, resolvedTheme(theme, windowsDark))
    }
  }
  nativeTheme.on('updated', applyTheme)
  const unsubscribeSettings = settings.subscribe((current) => {
    if (win.isDestroyed()) return
    if (!uiView.webContents.isDestroyed()) {
      uiView.webContents.send(IpcChannel.settingsChanged, current)
    }
    // The bars may have moved (layout setting): the pages follow.
    layout()
    tabs.refreshList()
    updateTitle()
    // The shield shows whether blocking is on.
    updatePrompt()
    applyTheme()
  })
  // Downloads: the panel's list, and progress on the Windows taskbar icon.
  const unsubscribeDownloads = downloads.subscribe((list) => {
    if (win.isDestroyed()) return
    if (!uiView.webContents.isDestroyed()) {
      uiView.webContents.send(IpcChannel.downloadsChanged, list)
    }
    const { progress, mode } = taskbarProgress(list)
    win.setProgressBar(progress, { mode })
  })
  // The UI shows that the window is private (looks only; what is private is
  // decided here, by the session the tabs use).
  const uiUrl = new URL(ui.url)
  if (privateSession) uiUrl.searchParams.set('private', '1')
  uiView.webContents.loadURL(uiUrl.toString()).catch((error: unknown) => {
    // The window may already be closed (load aborted); never touch it then.
    if (win.isDestroyed()) return
    console.error('[window] Failed to load browser UI:', error)
    showWindow()
    openHomepage()
  })

  // Maximized before it is shown: it never flashes at the smaller size.
  let shown = false
  function showWindow(): void {
    if (shown || win.isDestroyed()) return
    shown = true
    if (placement.maximized) win.maximize()
    win.show()
  }
  function currentWindowState(): SavedWindowState {
    return { bounds: win.getNormalBounds(), maximized: win.isMaximized() }
  }

  // WebContentsViews are not destroyed with their window; close them explicitly.
  // Closing the window first closes the tabs (giving pages their beforeunload
  // chance); the window itself only closes once every tab agreed.
  let tabsClosed = false
  win.on('close', (event) => {
    if (tabsClosed) return
    // Kept before the tabs close (a page may still cancel; then it is kept
    // again at the next attempt).
    if (saveWindowState) {
      try {
        saveWindowState(beforeFullscreen ?? currentWindowState())
      } catch (error) {
        console.warn('[window] Could not read the window state:', error)
      }
    }
    event.preventDefault()
    tabs.requestCloseAll(() => {
      tabsClosed = true
      if (!win.isDestroyed()) win.close()
    })
  })

  const windowId = win.id
  win.on('closed', () => {
    session?.recorder.closed(windowId)
    helloDialog?.dispose()
    unsubscribeVault()
    recorder.abandon()
    if (clockTimer !== null) clearTimeout(clockTimer)
    unsubscribeWeather()
    unsubscribeSettings()
    nativeTheme.off('updated', applyTheme)
    unsubscribeDownloads()
    unsubscribePrompts()
    unsubscribeShield()
    unsubscribeBookmarks()
    unsubscribeReading()
    unregisterFire()
    tabs.destroyAll()
    if (!uiView.webContents.isDestroyed()) uiView.webContents.close()
  })

  return win
}
