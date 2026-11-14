import { join } from 'node:path'
import { app, BaseWindow, Menu, screen, WebContentsView } from 'electron'
import { ScreenCapture } from '../capture/ScreenCapture'
import { ScreenRecorder } from '../capture/ScreenRecorder'
import { recordingLimitMs } from '../capture/capture-files'
import { resolveDualSearchTemplates } from './dual-search-config'
import { TITLE_MOTTO } from '@shared/constants'
import { IpcChannel, type TabList, type TabState } from '@shared/ipc'
import type { DownloadManager } from '../downloads/DownloadManager'
import type { HttpsFallback, TabManagerOptions } from '../tabs/TabManager'
import { taskbarProgress } from '../downloads/taskbar-progress'
import type { IpcRouter } from '../ipc/IpcRouter'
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
export function createMainWindow(
  sessions: SessionManager,
  ipc: IpcRouter,
  ui: UiSource,
  weather: WeatherService,
  settings: SettingsStore,
  downloads: DownloadManager,
  httpsFallback: HttpsFallback,
  siteAdBlock: TabManagerOptions['siteAdBlock'],
  pageTranslation: TabManagerOptions['pageTranslation'] = null
): BaseWindow {
  const win = new BaseWindow({
    width: 1280,
    height: 800,
    minWidth: 480,
    minHeight: 360,
    show: false,
    title: TITLE_MOTTO,
    backgroundColor: '#171717'
  })

  const uiView = new WebContentsView({
    webPreferences: {
      ...uiWebPreferences({ preloadPath: join(__dirname, '../preload/index.js'), isDev: ui.isDev }),
      session: sessions.uiSession
    }
  })
  uiView.setBackgroundColor('#171717')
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
        motto: TITLE_MOTTO,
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

  const sendTabState = (state: TabState): void => {
    if (win.isDestroyed()) return
    if (pageTitle !== state.title) {
      pageTitle = state.title
      updateTitle()
    }
    if (!uiView.webContents.isDestroyed()) uiView.webContents.send(IpcChannel.tabState, state)
  }
  // HTML fullscreen (video players, games): the page covers the whole screen
  // and the toolbar is hidden. Esc (handled by Chromium) leaves it again.
  let htmlFullscreen = false
  const setHtmlFullscreen = (fullscreen: boolean): void => {
    if (win.isDestroyed() || htmlFullscreen === fullscreen) return
    htmlFullscreen = fullscreen
    uiView.setVisible(!fullscreen)
    win.setFullScreen(fullscreen)
    layout()
  }

  const focusAddress = (): void => {
    if (win.isDestroyed() || htmlFullscreen || uiView.webContents.isDestroyed()) return
    uiView.webContents.focus()
    uiView.webContents.send(IpcChannel.focusAddress)
  }

  const sendTabList = (list: TabList): void => {
    if (win.isDestroyed() || uiView.webContents.isDestroyed()) return
    uiView.webContents.send(IpcChannel.tabList, list)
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

  const tabs = new TabManager({
    window: win,
    onPageInput: (type, key) => {
      if (startsHelloWatch(type, key)) helloDialog?.noteActivation()
    },
    contentSession: sessions.contentSession,
    homepage: () => settings.get().homepage,
    newTabUrl,
    isDualSearchEnabled: () => settings.get().dualSearch,
    dualSearchTemplates: resolveDualSearchTemplates(app.isPackaged, process.env),
    onActiveStateChange: sendTabState,
    onTabListChange: sendTabList,
    onHtmlFullscreenChange: setHtmlFullscreen,
    onFocusAddress: focusAddress,
    onLastTabClosed: () => {
      if (!win.isDestroyed()) win.close()
    },
    userAgentFor: (url) => sessions.userAgentFor(url),
    httpsFallback,
    siteAdBlock,
    pageTranslation,
    translationTarget: () => settings.get().translationTarget,
    sleepAfterMs: () =>
      sleepThresholdMs(settings.get().tabSleepMinutes, app.isPackaged, process.env)
  })
  attachShortcuts(uiView.webContents, (action) => {
    tabs.runShortcut(action)
  })
  const capture = new ScreenCapture({
    source: tabs,
    ui: uiView.webContents,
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
  ipc.attach(uiView.webContents, tabs, capture, recorder)

  const layout = (): void => {
    if (win.isDestroyed()) return
    const { width, height } = win.getContentBounds()
    if (htmlFullscreen) {
      tabs.setBounds({ x: 0, y: 0, width, height })
      return
    }
    // The UI view covers the whole window behind the pages: its bars sit
    // around the page area, and it draws the start page, the error page and
    // the panels where a page is hidden (the layout setting places the bars).
    uiView.setBounds({ x: 0, y: 0, width, height })
    tabs.setBounds(contentArea({ width, height }, settings.get().layout))
  }
  layout()
  win.on('resize', layout)

  // The first tab opens once the browser identity (client hints) is ready,
  // so even the very first request carries consistent headers.
  let homepageOpened = false
  const openHomepage = (): void => {
    if (homepageOpened || win.isDestroyed()) return
    homepageOpened = true
    tabs.openTab(newTabUrl())
  }
  uiView.webContents.once('did-finish-load', () => {
    // The window may have been closed while the UI was still loading.
    if (win.isDestroyed()) return
    win.show()
    void sessions.applyBrowserIdentity(uiView.webContents).finally(openHomepage)
  })
  // The UI may (re)load after the first tab already reported its state.
  uiView.webContents.on('did-finish-load', () => {
    if (win.isDestroyed()) return
    // A reloaded UI has no selection screen: never leave the pages hidden.
    capture.cancel()
    // ...and no recorder: keep what was recorded so far.
    recorder.abandon()
    const state = tabs.activeState()
    if (state) sendTabState(state)
    sendTabList(tabs.tabList())
  })
  uiView.webContents.on('render-process-gone', (_event, details) => {
    console.error('[window] UI renderer gone:', details.reason)
  })

  // A setting changed (in this or another window): tell the UI, refresh what
  // shows it (dual search switch, weather in the title).
  const unsubscribeSettings = settings.subscribe((current) => {
    if (win.isDestroyed()) return
    if (!uiView.webContents.isDestroyed()) {
      uiView.webContents.send(IpcChannel.settingsChanged, current)
    }
    // The bars may have moved (layout setting): the pages follow.
    layout()
    tabs.refreshList()
    updateTitle()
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
  uiView.webContents.loadURL(ui.url).catch((error: unknown) => {
    // The window may already be closed (load aborted); never touch it then.
    if (win.isDestroyed()) return
    console.error('[window] Failed to load browser UI:', error)
    win.show()
    openHomepage()
  })

  // WebContentsViews are not destroyed with their window; close them explicitly.
  // Closing the window first closes the tabs (giving pages their beforeunload
  // chance); the window itself only closes once every tab agreed.
  let tabsClosed = false
  win.on('close', (event) => {
    if (tabsClosed) return
    event.preventDefault()
    tabs.requestCloseAll(() => {
      tabsClosed = true
      if (!win.isDestroyed()) win.close()
    })
  })

  win.on('closed', () => {
    helloDialog?.dispose()
    recorder.abandon()
    if (clockTimer !== null) clearTimeout(clockTimer)
    unsubscribeWeather()
    unsubscribeSettings()
    unsubscribeDownloads()
    tabs.destroyAll()
    if (!uiView.webContents.isDestroyed()) uiView.webContents.close()
  })

  return win
}
