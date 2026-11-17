import { useEffect, useRef, useState } from 'react'
import { PasswordPromptBar } from './components/PasswordPromptBar'
import { LookalikeBar } from './components/LookalikeBar'
import type { DownloadEntry, Rect, TabList, TabState } from '@shared/ipc'
import type { CaptureFrame, PdfBasketItem } from '@shared/capture'
import { PERMISSION_BAR_HEIGHT } from '@shared/constants'
import { EMPTY_SITE_STATUS, type PermissionPromptView, type SiteStatus } from '@shared/permissions'
import { DEFAULT_SETTINGS, type Settings } from '@shared/settings'
import { CaptureOverlay } from './components/CaptureOverlay'
import { RecordingIndicator } from './components/RecordingIndicator'
import { DownloadsButton } from './components/DownloadsButton'
import { DownloadsPanel } from './components/DownloadsPanel'
import { HelpPanel } from './components/HelpPanel'
import { HistoryPanel } from './components/HistoryPanel'
import { BookmarkBar } from './components/BookmarkBar'
import { FindBar } from './components/FindBar'
import { FIND_BAR_HEIGHT, type FindResult } from '@shared/page-tools'
import { BookmarksPanel } from './components/BookmarksPanel'
import { ReadingListPanel } from './components/ReadingListPanel'
import { unreadBadge } from './lib/reading-list'
import type { ReadingEntry } from '@shared/reading-list'
import { HiddenTabsPanel } from './components/HiddenTabsPanel'
import { BOOKMARK_BAR_HEIGHT, type BookmarkEntry } from '@shared/bookmarks'
import { PdfBasketPanel } from './components/PdfBasketPanel'
import { FirePanel } from './components/FirePanel'
import { fireNotice } from './lib/fire'
import type { FireSuggestionAnswer } from '@shared/fire'
import { SettingsPanel } from './components/SettingsPanel'
import { StartPage } from './components/StartPage'
import { AddressBar } from './components/AddressBar'
import { ErrorPage } from './components/ErrorPage'
import { LoadIndicator } from './components/LoadIndicator'
import { ShieldButton } from './components/ShieldButton'
import { NavButton } from './components/NavButton'
import { PermissionPrompt } from './components/PermissionPrompt'
import { TabStrip } from './components/TabStrip'
import { TranslateButton } from './components/TranslateButton'
import { windowTitle } from './lib/display'
import { run } from './lib/ipc'
import { captureNotice, pdfNotice } from './lib/capture'
import type { SettingsSectionId } from './lib/settings-sections'
import { blockedPopupsTitle, isWebsiteUrl, siteButtonTitle } from './lib/permission-prompt'
import { PageRecorder } from './lib/page-recorder'
import { recordingNotice } from './lib/recording'
import type { RecordingResult } from '@shared/capture'

const EMPTY_STATE: TabState = {
  id: 0,
  url: '',
  title: '',
  isLoading: false,
  loadPhase: 'idle',
  canGoBack: false,
  canGoForward: false,
  error: null,
  startPage: false,
  translation: null,
  zoom: 100
}

const NO_RECT: Rect = { x: 0, y: 0, width: 0, height: 0 }

/**
 * This window is private (Ctrl+Shift+N). Only how it looks depends on this:
 * what is private is decided by the main process (the tabs' session).
 */
const PRIVATE_WINDOW = new URLSearchParams(window.location.search).get('private') === '1'

/** Panels the UI draws over the page area, one at a time. */
type Panel =
  | 'settings'
  | 'downloads'
  | 'help'
  | 'pdf'
  | 'history'
  | 'bookmarks'
  | 'hiddenTabs'
  | 'fire'
  | 'reading'

const EMPTY_LIST: TabList = {
  tabs: [],
  activeId: null,
  split: null,
  hidden: [],
  dualSearchEnabled: false,
  area: { content: NO_RECT, panes: [], ring: null }
}

/** Places a UI-drawn page exactly over a page rectangle sent by main. */
function at(rect: Rect): React.CSSProperties {
  return { left: rect.x, top: rect.y, width: rect.width, height: rect.height }
}

/** Waits until the UI has painted what React rendered (before a screenshot). */
function afterPaint(): Promise<void> {
  return new Promise((resolve) => {
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        resolve()
      })
    })
  })
}

/** How long the "saved / copied" note stays in the toolbar. */
const NOTICE_MS = 6000

/** Follows the operating system's "connected to a network" state. */
function useOnline(): boolean {
  const [online, setOnline] = useState(() => navigator.onLine)
  useEffect(() => {
    const update = (): void => {
      setOnline(navigator.onLine)
    }
    window.addEventListener('online', update)
    window.addEventListener('offline', update)
    return () => {
      window.removeEventListener('online', update)
      window.removeEventListener('offline', update)
    }
  }, [])
  return online
}

export function App(): React.JSX.Element {
  const [tab, setTab] = useState<TabState>(EMPTY_STATE)
  const [tabList, setTabList] = useState<TabList>(EMPTY_LIST)
  const [focusToken, setFocusToken] = useState(0)
  // The address bar's suggestion list is open: this view sits above the
  // pages, so its page area must stay clear (the pages show through).
  const [overlay, setOverlay] = useState(false)
  // A downloaded update waiting to be installed (its version).
  const [update, setUpdate] = useState<string | null>(null)
  useEffect(() => {
    run('getUpdate', window.teneke.getUpdate().then(setUpdate))
    return window.teneke.onUpdateReady(setUpdate)
  }, [])
  // Find in page (Ctrl+F): a strip above the page; main makes room for it.
  const [findOpen, setFindOpen] = useState(false)
  const [findToken, setFindToken] = useState(0)
  const [findResult, setFindResult] = useState<FindResult | null>(null)
  useEffect(() => window.teneke.onFindResult(setFindResult), [])
  useEffect(() => {
    run('setFindBar', window.teneke.setFindBar(findOpen))
  }, [findOpen])
  useEffect(() => {
    run('setOverlay', window.teneke.setOverlay(overlay))
  }, [overlay])
  const online = useOnline()

  useEffect(() => window.teneke.onTabState(setTab), [])
  useEffect(() => window.teneke.onTabList(setTabList), [])
  // A site asks for a permission: main reserves a strip above the page.
  const [permissionPrompt, setPermissionPrompt] = useState<PermissionPromptView | null>(null)
  useEffect(() => window.teneke.onPermissionPrompt(setPermissionPrompt), [])
  const [siteStatus, setSiteStatus] = useState<SiteStatus>(EMPTY_SITE_STATUS)
  useEffect(() => window.teneke.onSiteStatus(setSiteStatus), [])
  const { mediaUse, blockedPopups } = siteStatus
  useEffect(
    () =>
      window.teneke.onFocusAddress(() => {
        setFocusToken((token) => token + 1)
      }),
    []
  )

  useEffect(() => {
    document.title = windowTitle(tab.title)
  }, [tab.title])

  // Settings: loaded once, then kept up to date by the main process.
  const [settings, setSettings] = useState<Settings | null>(null)
  // Interface colours: main decides from the setting and Windows ("system").
  useEffect(
    () =>
      window.teneke.onTheme((theme) => {
        document.documentElement.dataset.theme = theme
      }),
    []
  )
  // The panel drawn over the page area (one at a time), or none.
  const [panel, setPanel] = useState<Panel | null>(null)
  const settingsOpen = panel === 'settings'
  const downloadsOpen = panel === 'downloads'
  const helpOpen = panel === 'help'
  const pdfOpen = panel === 'pdf'
  const historyOpen = panel === 'history'
  const bookmarksOpen = panel === 'bookmarks'
  const fireOpen = panel === 'fire'
  const readingOpen = panel === 'reading'
  // After a login: "protect this site from the fire button?" (main names the site).
  const [fireSuggestion, setFireSuggestion] = useState<string | null>(null)
  useEffect(() => window.teneke.onFireSuggest(setFireSuggestion), [])
  const answerFireSuggestion = (answer: FireSuggestionAnswer): void => {
    setFireSuggestion(null)
    run('fireSuggestionAnswer', window.teneke.fireSuggestionAnswer(answer))
  }
  // Bookmarks: loaded once, then pushed by the main process on every change.
  const [bookmarks, setBookmarks] = useState<BookmarkEntry[]>([])
  useEffect(() => {
    run('bookmarksList', window.teneke.bookmarksList().then(setBookmarks))
    return window.teneke.onBookmarks(setBookmarks)
  }, [])
  // Reading list: loaded once, then pushed by the main process on every change.
  const [readingList, setReadingList] = useState<ReadingEntry[]>([])
  useEffect(() => {
    run('readingList', window.teneke.readingList().then(setReadingList))
    return window.teneke.onReadingList(setReadingList)
  }, [])
  useEffect(() => {
    run(
      'getSettings',
      window.teneke.getSettings().then((loaded) => {
        setSettings(loaded)
      })
    )
    return window.teneke.onSettings(setSettings)
  }, [])
  // Downloads: loaded once, then pushed by the main process on every change.
  const [downloads, setDownloads] = useState<DownloadEntry[]>([])
  // Help pages (F1, or the link in the settings): a help link "open this
  // setting" opens the settings at that section.
  // PDF basket: screenshots collected for one PDF (they live in the main process).
  const [pdfItems, setPdfItems] = useState<PdfBasketItem[]>([])
  useEffect(() => {
    run('pdfList', window.teneke.pdfList().then(setPdfItems))
    return window.teneke.onPdfBasket(setPdfItems)
  }, [])
  const [settingsFocus, setSettingsFocus] = useState<SettingsSectionId | null>(null)
  useEffect(
    () =>
      window.teneke.onOpenPanel((requested) => {
        if (requested === 'find') {
          setFindOpen(true)
          setFindToken((token) => token + 1)
        } else if (requested === 'passwords') {
          setSettingsFocus('passwords')
          setPanel('settings')
        } else setPanel(requested)
      }),
    []
  )
  useEffect(() => {
    run(
      'getDownloads',
      window.teneke.getDownloads().then((loaded) => {
        setDownloads(loaded)
      })
    )
    return window.teneke.onDownloads(setDownloads)
  }, [])

  // Screenshot: the frozen page area while the user selects, and the note
  // shown in the toolbar afterwards ("Kaydedildi: ...", "Klasörde göster").
  const [captureFrame, setCaptureFrame] = useState<CaptureFrame | null>(null)
  const [notice, setNotice] = useState<{ text: string; saved: boolean } | null>(null)
  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => {
      setNotice(null)
    }, NOTICE_MS)
    return () => {
      clearTimeout(timer)
    }
  }, [notice])
  const startCapture = (): void => {
    setPanel(null)
    setNotice(null)
    run(
      'captureStart',
      (async () => {
        // A panel covering the page must be gone (also on screen) first.
        await window.teneke.setSettingsPanelOpen(false)
        await afterPaint()
        const frame = await window.teneke.captureStart()
        if (frame) setCaptureFrame(frame)
        else setNotice({ text: 'Görüntü alınamadı', saved: false })
      })()
    )
  }
  const leaveCapture = (): void => {
    setCaptureFrame(null)
    run('captureCancel', window.teneke.captureCancel())
  }

  // Screen recording of the page area (started from the screenshot screen).
  const [recording, setRecording] = useState<{
    recorder: PageRecorder
    withSound: boolean
    stopping: boolean
  } | null>(null)
  // The recorder reads the page area when it draws each frame.
  const areaRef = useRef(tabList.area.content)
  useEffect(() => {
    areaRef.current = tabList.area.content
  }, [tabList.area.content])
  const recordingDone = (result: RecordingResult): void => {
    setRecording(null)
    setNotice({ text: recordingNotice(result), saved: result.ok })
  }
  const startRecording = (withSound: boolean): void => {
    setCaptureFrame(null)
    setNotice(null)
    run(
      'recordStart',
      (async () => {
        // The frozen picture must be gone (pages back on screen) first.
        await window.teneke.captureCancel()
        await afterPaint()
        const recorder = await PageRecorder.start({
          audio: withSound,
          area: () => areaRef.current,
          onEnded: recordingDone
        })
        if (recorder) setRecording({ recorder, withSound, stopping: false })
        else setNotice({ text: 'Video kaydı başlatılamadı', saved: false })
      })()
    )
  }
  const stopRecording = (): void => {
    if (!recording || recording.stopping) return
    setRecording({ ...recording, stopping: true })
    run('recordStop', recording.recorder.stop().then(recordingDone))
  }

  // A panel (settings or downloads; one at a time) is open: the main process
  // hides the page and lets this view cover the page area.
  const panelOpen = panel !== null
  useEffect(() => {
    run('setSettingsPanelOpen', window.teneke.setSettingsPanelOpen(panelOpen))
  }, [panelOpen])
  // Going somewhere (another tab, a new page load) shows that page: the panel
  // closes. Derived while rendering (React's pattern for "reset on change").
  const [seenTab, setSeenTab] = useState({ id: tab.id, phase: tab.loadPhase })
  if (seenTab.id !== tab.id || seenTab.phase !== tab.loadPhase) {
    setSeenTab({ id: tab.id, phase: tab.loadPhase })
    if (panelOpen && (seenTab.id !== tab.id || tab.loadPhase === 'started')) {
      setPanel(null)
    }
    // Another tab: the find bar searched the previous one.
    if (findOpen && seenTab.id !== tab.id) setFindOpen(false)
    // Another tab: the frozen picture no longer shows what is on screen.
    if (captureFrame && seenTab.id !== tab.id) leaveCapture()
  }
  // The window was resized: the picture no longer fits the page area.
  if (
    captureFrame &&
    (captureFrame.width !== tabList.area.content.width ||
      captureFrame.height !== tabList.area.content.height)
  ) {
    leaveCapture()
  }

  const layout = settings?.layout ?? DEFAULT_SETTINGS.layout
  const barMode = settings?.bookmarkBar ?? DEFAULT_SETTINGS.bookmarkBar
  const barAtBottom = layout.addressBar === 'bottom'
  const tabsOnLeft = layout.tabs === 'left'
  const { area } = tabList

  const toolbar = (
    <header
      className={`relative flex h-12 shrink-0 items-center gap-1 px-2 text-neutral-100 ${PRIVATE_WINDOW ? 'bg-violet-950' : 'bg-neutral-900'} ${barAtBottom ? 'border-t border-neutral-800' : ''}`}
    >
      <NavButton
        label="Geri"
        disabled={!tab.canGoBack}
        onClick={() => {
          run('back', window.teneke.back())
        }}
      >
        <path d="M19 12H5M12 19l-7-7 7-7" />
      </NavButton>
      <NavButton
        label="İleri"
        disabled={!tab.canGoForward}
        onClick={() => {
          run('forward', window.teneke.forward())
        }}
      >
        <path d="M5 12h14M12 5l7 7-7 7" />
      </NavButton>
      {tab.isLoading ? (
        <NavButton
          label="Durdur"
          onClick={() => {
            run('stop', window.teneke.stop())
          }}
        >
          <path d="M18 6 6 18M6 6l12 12" />
        </NavButton>
      ) : (
        <NavButton
          label="Yenile"
          onClick={() => {
            run('reload', window.teneke.reload())
          }}
        >
          <path d="M21 12a9 9 0 1 1-3-6.7M21 4v5h-5" />
        </NavButton>
      )}
      <LoadIndicator phase={tab.loadPhase} online={online} />
      {PRIVATE_WINDOW && (
        <span
          role="note"
          aria-label="Gizli pencere"
          title="Gizli pencere: geçmiş kaydedilmez; çerezler, site verileri ve izinler pencere kapanınca silinir. Yer imleri ve indirilen dosyalar kalır."
          className="shrink-0 rounded-full bg-violet-700/60 px-2.5 py-0.5 text-xs font-medium text-violet-100"
        >
          Gizli
        </span>
      )}
      {siteStatus.shield !== null && !tab.startPage && tab.error === null && (
        <ShieldButton shield={siteStatus.shield} />
      )}
      {/* A new tab shows an empty address bar, ready for typing. */}
      <AddressBar
        url={tab.startPage ? '' : tab.url}
        focusToken={focusToken}
        listOpensUp={barAtBottom}
        onListChange={setOverlay}
        bookmarked={
          isWebsiteUrl(tab.url) && !tab.startPage && tab.error === null
            ? bookmarks.some((bookmark) => bookmark.url === tab.url)
            : null
        }
        commandSites={
          (settings ?? DEFAULT_SETTINGS).addressCommands
            ? (settings ?? DEFAULT_SETTINGS).startPage.customSites
            : null
        }
      />
      {tab.translation !== null && <TranslateButton offer={tab.translation} />}
      {tab.zoom !== 100 && (
        <button
          type="button"
          title="Yakınlaştırma. Tıkla: %100’e dön (Ctrl+0)"
          aria-label={`Yakınlaştırma %${String(tab.zoom)}, sıfırla`}
          onClick={() => {
            run('zoom', window.teneke.zoom('reset'))
          }}
          className="flex h-8 shrink-0 items-center rounded-full bg-neutral-700/60 px-3 text-sm text-neutral-100 tabular-nums hover:bg-neutral-700 focus-visible:outline-2 focus-visible:outline-sky-500"
        >
          %{tab.zoom}
        </button>
      )}
      {blockedPopups > 0 && (
        <button
          type="button"
          title={blockedPopupsTitle(blockedPopups)}
          onClick={() => {
            run('showSiteMenu', window.teneke.showSiteMenu())
          }}
          className="flex h-8 shrink-0 items-center rounded-full bg-amber-500/20 px-3 text-sm whitespace-nowrap text-amber-200 hover:bg-amber-500/30 focus-visible:outline-2 focus-visible:outline-sky-500"
        >
          Açılır pencere engellendi
        </button>
      )}
      {isWebsiteUrl(tab.url) && !tab.startPage && tab.error === null && (
        <span className="relative flex shrink-0">
          <NavButton
            label="Site izinleri"
            title={siteButtonTitle(mediaUse)}
            pressed={mediaUse.length > 0}
            onClick={() => {
              run('showSiteMenu', window.teneke.showSiteMenu())
            }}
          >
            <path d="M4 6h8M16 6h4M4 12h2M10 12h10M4 18h10M18 18h2" />
            <circle cx="14" cy="6" r="2" />
            <circle cx="8" cy="12" r="2" />
            <circle cx="16" cy="18" r="2" />
          </NavButton>
          {mediaUse.length > 0 && (
            <span
              aria-hidden
              className="pointer-events-none absolute top-0.5 right-0.5 size-2.5 rounded-full bg-red-500 ring-2 ring-neutral-900"
            />
          )}
        </span>
      )}
      <NavButton
        label="İkili arama"
        title={
          tabList.dualSearchEnabled
            ? 'İkili arama açık: aramalar solda DuckDuckGo, sağda Google ile açılır (kapatmak için tıkla)'
            : 'İkili arama kapalı. Açılınca aramalar DuckDuckGo ve Google ile yan yana açılır; aramalar Google’a da gider'
        }
        pressed={tabList.dualSearchEnabled}
        onClick={() => {
          run('setDualSearch', window.teneke.setDualSearch(!tabList.dualSearchEnabled))
        }}
      >
        <circle cx="9" cy="10" r="5" />
        <path d="m13 14 3 3" />
        <path d="M19 5v14" />
      </NavButton>
      <NavButton
        label="Claude"
        title={
          tabList.split?.assistant
            ? 'Claude panelini kapat'
            : 'Claude: claude.ai sitesini sayfanın yanında aç (kendi hesabınla girersin)'
        }
        pressed={tabList.split?.assistant === true}
        onClick={() => {
          run('toggleAssistant', window.teneke.toggleAssistant())
        }}
      >
        <path d="M12 3v4M12 17v4M3 12h4M17 12h4M5.6 5.6l2.8 2.8M15.6 15.6l2.8 2.8M5.6 18.4l2.8-2.8M15.6 8.4l2.8-2.8" />
      </NavButton>
      <NavButton
        label="Yan yana"
        title={
          tabList.split
            ? 'Yan yana görünümü kapat'
            : 'Yan yana göster: bu sekme ile yanındaki sekme'
        }
        pressed={tabList.split !== null}
        onClick={() => {
          run('toggleSplit', window.teneke.toggleSplit())
        }}
      >
        <rect x="3" y="4" width="18" height="16" rx="2" />
        <path d="M12 4v16" />
      </NavButton>
      {recording && (
        <RecordingIndicator
          elapsed={() => recording.recorder.elapsed()}
          limitMs={recording.recorder.limitMs}
          withSound={recording.withSound}
          stopping={recording.stopping}
          onStop={stopRecording}
        />
      )}
      <NavButton
        label="Ekran görüntüsü"
        title="Ekran görüntüsü ya da video: alan seç, kopyala, kaydet ya da video kaydet"
        pressed={captureFrame !== null}
        onClick={() => {
          if (captureFrame) leaveCapture()
          else startCapture()
        }}
      >
        <path d="M4 8a2 2 0 0 1 2-2h2l1.5-2h5L16 6h2a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2Z" />
        <circle cx="12" cy="13" r="3.5" />
      </NavButton>
      {(pdfItems.length > 0 || pdfOpen) && (
        <button
          type="button"
          aria-label="PDF sepeti"
          aria-pressed={pdfOpen}
          title={`PDF sepeti: ${String(pdfItems.length)} görüntü. Sırala, çıkar ya da PDF olarak kaydet`}
          onClick={() => {
            setPanel(pdfOpen ? null : 'pdf')
          }}
          className={`flex h-8 shrink-0 items-center gap-1 rounded-full px-2.5 text-sm whitespace-nowrap hover:bg-neutral-700 focus-visible:outline-2 focus-visible:outline-sky-500 ${
            pdfOpen ? 'bg-sky-500/20 text-sky-300' : 'text-neutral-200'
          }`}
        >
          PDF
          <span className="rounded-full bg-sky-600 px-1.5 text-xs text-white">
            {pdfItems.length}
          </span>
        </button>
      )}
      {update !== null && (
        <button
          type="button"
          title={`Teneke ${update} indirildi. Tarayıcıyı kapatınca kendiliğinden kurulur; şimdi kurmak için tıkla (Teneke yeniden başlar).`}
          onClick={() => {
            run('installUpdate', window.teneke.installUpdate())
          }}
          className="flex h-8 shrink-0 items-center gap-1.5 rounded-full bg-emerald-600/80 px-3 text-sm whitespace-nowrap text-white hover:bg-emerald-600 focus-visible:outline-2 focus-visible:outline-sky-500"
        >
          Güncelleme hazır
        </button>
      )}
      <DownloadsButton
        downloads={downloads}
        open={downloadsOpen}
        onClick={() => {
          setPanel(downloadsOpen ? null : 'downloads')
        }}
      />
      <LookalikeBar />
      <PasswordPromptBar />
      {fireSuggestion !== null && (
        <div
          role="group"
          aria-label="Yangın koruması önerisi"
          className="flex h-8 shrink-0 items-center gap-1 rounded-full bg-orange-500/15 pr-1 pl-3 text-sm whitespace-nowrap text-orange-100"
        >
          <span title="Yangın düğmesine basınca bu sitedeki oturumun kapanmasın mı?">
            {fireSuggestion} oturumu yangından korunsun mu?
          </span>
          <button
            type="button"
            onClick={() => {
              answerFireSuggestion('protect')
            }}
            className="rounded-full bg-orange-600 px-2.5 py-0.5 text-white hover:bg-orange-500 focus-visible:outline-2 focus-visible:outline-orange-300"
          >
            Koru
          </button>
          <button
            type="button"
            title="Bu site için bir daha sorma"
            onClick={() => {
              answerFireSuggestion('never')
            }}
            className="rounded-full px-2.5 py-0.5 hover:bg-neutral-700 focus-visible:outline-2 focus-visible:outline-sky-500"
          >
            Hayır
          </button>
          <button
            type="button"
            aria-label="Öneriyi kapat"
            title="Şimdilik kapat"
            onClick={() => {
              answerFireSuggestion('dismiss')
            }}
            className="rounded-full px-1.5 text-neutral-400 hover:bg-neutral-700"
          >
            ✕
          </button>
        </div>
      )}
      <span className="relative flex shrink-0">
        <NavButton
          label="Okuma listesi"
          title="Okuma listesi: sonra okumak için kaydettiğin sayfalar"
          pressed={readingOpen}
          onClick={() => {
            setPanel(readingOpen ? null : 'reading')
          }}
        >
          <path d="M4 5.5A1.5 1.5 0 0 1 5.5 4H10a2 2 0 0 1 2 2v14a1.5 1.5 0 0 0-1.5-1.5h-5A1.5 1.5 0 0 1 4 17Z" />
          <path d="M20 5.5A1.5 1.5 0 0 0 18.5 4H14a2 2 0 0 0-2 2v14a1.5 1.5 0 0 1 1.5-1.5h5A1.5 1.5 0 0 0 20 17Z" />
        </NavButton>
        {unreadBadge(readingList) !== null && (
          <span
            data-testid="reading-count"
            aria-hidden
            className="pointer-events-none absolute -top-0.5 -right-0.5 min-w-4 rounded-full bg-sky-600 px-1 text-center text-[10px] leading-4 font-semibold text-white"
          >
            {unreadBadge(readingList)}
          </span>
        )}
      </span>
      {!PRIVATE_WINDOW && (
        <NavButton
          label="Yangın düğmesi"
          title="Tarama verilerini sil (Ctrl+Shift+Del)"
          pressed={fireOpen}
          onClick={() => {
            setPanel(fireOpen ? null : 'fire')
          }}
        >
          <path d="M12 3c.5 3-2.5 4.5-2.5 7.5a2.5 2.5 0 0 0 5 0c0-1-.5-1.8-.5-1.8 2 1 3.5 3.3 3.5 5.8a5.5 5.5 0 0 1-11 0C6.5 9.5 11 8 12 3Z" />
        </NavButton>
      )}
      <NavButton
        label="Ayarlar"
        pressed={settingsOpen}
        onClick={() => {
          setSettingsFocus(null)
          setPanel(settingsOpen ? null : 'settings')
        }}
      >
        <circle cx="12" cy="12" r="3" />
        <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1Z" />
      </NavButton>
      {notice && (
        <div
          role="status"
          aria-label="Ekran görüntüsü sonucu"
          className="absolute inset-y-1.5 right-2 z-10 flex items-center gap-2 rounded-md bg-neutral-800 px-3 text-sm text-neutral-100 shadow ring-1 ring-neutral-700"
        >
          <span className="max-w-96 truncate">{notice.text}</span>
          {notice.saved && (
            <button
              type="button"
              className="rounded px-2 py-0.5 text-sky-300 hover:bg-neutral-700"
              onClick={() => {
                run('captureShowSaved', window.teneke.captureShowSaved())
              }}
            >
              Klasörde göster
            </button>
          )}
          <button
            type="button"
            aria-label="Kapat"
            className="rounded px-1 text-neutral-400 hover:bg-neutral-700"
            onClick={() => {
              setNotice(null)
            }}
          >
            ✕
          </button>
        </div>
      )}
      {tab.isLoading && (
        <div
          role="progressbar"
          aria-label="Sayfa yükleniyor"
          className={`loading-bar absolute inset-x-0 h-0.5 bg-sky-500 ${barAtBottom ? 'top-0' : 'bottom-0'}`}
        />
      )}
    </header>
  )

  // What the UI draws over the page area (the page views are hidden there).
  const covering = captureFrame ? (
    <CaptureOverlay
      frame={captureFrame}
      recording={recording !== null}
      onRecord={startRecording}
      limitMinutes={settings?.recordingLimitMinutes ?? DEFAULT_SETTINGS.recordingLimitMinutes}
      onDone={(result, action) => {
        setCaptureFrame(null)
        if (result === null || action === null) {
          run('captureCancel', window.teneke.captureCancel())
          return
        }
        setNotice({
          text:
            captureNotice(result, action) +
            (result.ok && action === 'pdf' ? ' — araç çubuğundaki “PDF” düğmesinden kaydet' : ''),
          saved: result.ok && action === 'save'
        })
      }}
    />
  ) : downloadsOpen ? (
    <DownloadsPanel
      downloads={downloads}
      onClose={() => {
        setPanel(null)
      }}
    />
  ) : pdfOpen ? (
    <PdfBasketPanel
      items={pdfItems}
      layout={(settings ?? DEFAULT_SETTINGS).pdfLayout}
      onClose={() => {
        setPanel(null)
      }}
      onSaved={(result) => {
        if (result.ok) setPanel(null)
        setNotice({ text: pdfNotice(result), saved: result.ok })
      }}
    />
  ) : fireOpen && !PRIVATE_WINDOW ? (
    <FirePanel
      protectedSites={(settings ?? DEFAULT_SETTINGS).fireproofSites}
      onClose={() => {
        setPanel(null)
      }}
      onBurnt={(result) => {
        setPanel(null)
        setNotice({ text: fireNotice(result), saved: false })
      }}
    />
  ) : panel === 'hiddenTabs' ? (
    <HiddenTabsPanel
      tabs={tabList.hidden}
      onClose={() => {
        setPanel(null)
      }}
    />
  ) : readingOpen ? (
    <ReadingListPanel
      entries={readingList}
      canAdd={
        isWebsiteUrl(tab.url) &&
        !tab.startPage &&
        tab.error === null &&
        !readingList.some((entry) => entry.url === tab.url && !entry.read)
      }
      onClose={() => {
        setPanel(null)
      }}
    />
  ) : bookmarksOpen ? (
    <BookmarksPanel
      bookmarks={bookmarks}
      onClose={() => {
        setPanel(null)
      }}
    />
  ) : historyOpen ? (
    <HistoryPanel
      onClose={() => {
        setPanel(null)
      }}
    />
  ) : helpOpen ? (
    <HelpPanel
      onClose={() => {
        setPanel(null)
      }}
      onOpenSetting={(section) => {
        setSettingsFocus(section)
        setPanel('settings')
      }}
    />
  ) : settingsOpen && settings ? (
    <SettingsPanel
      settings={settings}
      focusSection={settingsFocus}
      onClose={() => {
        setPanel(null)
      }}
      onHelp={() => {
        setPanel('help')
      }}
      onHistory={() => {
        setPanel('history')
      }}
      onBookmarks={() => {
        setPanel('bookmarks')
      }}
    />
  ) : null

  return (
    <div
      className={`flex h-screen flex-col ${overlay ? '' : PRIVATE_WINDOW ? 'bg-[#1a1325]' : 'bg-neutral-900'}`}
    >
      {!tabsOnLeft && <TabStrip list={tabList} />}
      {!barAtBottom && toolbar}
      <div className="flex min-h-0 flex-1">
        {tabsOnLeft && (
          <TabStrip
            list={tabList}
            vertical
            collapsed={layout.sidebarCollapsed}
            onToggleCollapsed={() => {
              run(
                'setSetting',
                window.teneke.setSetting('layout', {
                  ...layout,
                  sidebarCollapsed: !layout.sidebarCollapsed
                })
              )
            }}
          />
        )}
        {/* The web pages sit on top of this area (main places them). */}
        <div className="min-w-0 flex-1" />
      </div>
      {barAtBottom && toolbar}

      {barMode === 'always' && !covering && (
        <div
          className="fixed flex flex-col"
          style={at({
            x: area.content.x,
            y:
              area.content.y -
              (permissionPrompt ? PERMISSION_BAR_HEIGHT : 0) -
              (findOpen ? FIND_BAR_HEIGHT : 0) -
              BOOKMARK_BAR_HEIGHT,
            width: area.content.width,
            height: BOOKMARK_BAR_HEIGHT
          })}
        >
          <BookmarkBar bookmarks={bookmarks} />
        </div>
      )}
      {findOpen && (
        <div
          className="fixed flex flex-col"
          style={at({
            x: area.content.x,
            y: area.content.y - (permissionPrompt ? PERMISSION_BAR_HEIGHT : 0) - FIND_BAR_HEIGHT,
            width: area.content.width,
            height: FIND_BAR_HEIGHT
          })}
        >
          <FindBar
            result={findResult}
            focusToken={findToken}
            onClose={() => {
              setFindOpen(false)
            }}
          />
        </div>
      )}
      {permissionPrompt && (
        <PermissionPrompt
          key={permissionPrompt.id}
          prompt={permissionPrompt}
          bounds={{
            x: area.content.x,
            y: area.content.y - PERMISSION_BAR_HEIGHT,
            width: area.content.width,
            height: PERMISSION_BAR_HEIGHT
          }}
        />
      )}
      {covering ? (
        <div className="fixed flex flex-col" style={at(area.content)}>
          {covering}
        </div>
      ) : (
        <>
          {/* Split view: the focused pane's ring (the pages cover all but its edge). */}
          {area.ring && <div aria-hidden className="fixed bg-sky-500" style={at(area.ring)} />}
          {area.panes.map(({ tabId, bounds }) => {
            const summary = tabList.tabs.find((item) => item.id === tabId)
            // The error page of the active tab (others in split view stay empty).
            if (tabId === tab.id && tab.error) {
              return (
                <div key={tabId} className="fixed flex flex-col" style={at(bounds)}>
                  <ErrorPage
                    error={tab.error}
                    canGoBack={tab.canGoBack}
                    onHome={() => {
                      if (settings) run('navigate', window.teneke.navigate(settings.homepage))
                    }}
                  />
                </div>
              )
            }
            if (!summary?.startPage || summary.hasError || !settings) return null
            return (
              <div
                key={tabId}
                className="fixed flex flex-col"
                style={at(bounds)}
                // Split view: a click in this pane makes it the active one.
                onMouseDownCapture={() => {
                  if (tabId !== tabList.activeId)
                    run('activateTab', window.teneke.activateTab(tabId))
                }}
              >
                {barMode === 'new-tab' && <BookmarkBar bookmarks={bookmarks} />}
                {PRIVATE_WINDOW && (
                  <p
                    role="note"
                    className="shrink-0 border-b border-violet-900 bg-violet-950 px-4 py-2 text-sm text-violet-100"
                  >
                    <strong className="font-semibold">Gizli penceredesin.</strong> Gezdiğin sayfalar
                    geçmişe yazılmaz; çerezler, site verileri ve verdiğin izinler bu pencere
                    kapanınca silinir. Yer imleri ve indirdiğin dosyalar kalır. İnternet sağlayıcın
                    ve girdiğin siteler seni yine görebilir.
                  </p>
                )}
                <StartPage settings={settings.startPage} />
              </div>
            )
          })}
        </>
      )}
    </div>
  )
}
