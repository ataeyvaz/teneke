import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import {
  IpcChannel,
  type UiPanel,
  type DownloadAction,
  type DownloadEntry,
  type TabList,
  type TabState
} from '@shared/ipc'
import type {
  PermissionAnswer,
  PermissionPromptView,
  SitePermissionEntry,
  SitePermissionKind,
  SiteStatus
} from '@shared/permissions'
import type { Settings, SettingKey, WeatherPlace } from '@shared/settings'
import type { BookmarkEntry, BookmarkImportResult } from '@shared/bookmarks'
import type { ReadingEntry } from '@shared/reading-list'
import type { FirePreview, FireRange, FireResult, FireSuggestionAnswer } from '@shared/fire'
import type { FindResult, ZoomAction } from '@shared/page-tools'
import type { AboutInfo } from '@shared/about'
import type { LookalikeAnswer, LookalikeWarning } from '@shared/lookalike'
import type { BackupCreateResult, BackupRestoreResult } from '@shared/backup'
import type {
  ChangePasswordResult,
  ImportOutcome,
  PasswordListResult,
  PasswordPrompt,
  RecoveryCodeResult,
  SaveAnswer,
  VaultAttempt,
  VaultState
} from '@shared/passwords'
import type {
  HistoryCursor,
  HistoryPage,
  HistoryTextMatch,
  OpenDisposition,
  Suggestion
} from '@shared/history'
import type { TranslateAction } from '@shared/translation'
import type {
  CaptureAction,
  CaptureFrame,
  CaptureResult,
  CaptureTarget,
  PdfBasketItem,
  PdfLayout,
  PdfSaveResult,
  RecordingResult,
  RecordingStarted
} from '@shared/capture'

/**
 * Narrow, typed API exposed to the browser UI only (never to websites:
 * web content views get no preload at all).
 *
 * Rules (CLAUDE.md section 5):
 *  - ipcRenderer itself is never exposed;
 *  - each function sends to exactly one fixed channel;
 *  - the main process re-validates the sender and every argument.
 */
function invoke(channel: string, ...args: unknown[]): Promise<void> {
  return ipcRenderer.invoke(channel, ...args).then(() => undefined)
}

/** For channels whose answer the UI needs (typed by the IPC contract). */
function request<T>(channel: string, ...args: unknown[]): Promise<T> {
  return ipcRenderer.invoke(channel, ...args) as Promise<T>
}

const api = {
  platform: process.platform,

  /** Go to a URL or search for the text typed in the address bar. */
  navigate: (input: string): Promise<void> => invoke(IpcChannel.navigate, input),
  back: (): Promise<void> => invoke(IpcChannel.back),
  forward: (): Promise<void> => invoke(IpcChannel.forward),
  reload: (): Promise<void> => invoke(IpcChannel.reload),
  stop: (): Promise<void> => invoke(IpcChannel.stop),

  newTab: (): Promise<void> => invoke(IpcChannel.newTab),
  closeTab: (id: number): Promise<void> => invoke(IpcChannel.closeTab, id),
  activateTab: (id: number): Promise<void> => invoke(IpcChannel.activateTab, id),
  moveTab: (id: number, toIndex: number): Promise<void> => invoke(IpcChannel.moveTab, id, toIndex),
  reopenClosedTab: (): Promise<void> => invoke(IpcChannel.reopenClosedTab),
  showTabMenu: (id: number): Promise<void> => invoke(IpcChannel.tabMenu, id),
  /** Hidden tabs (Ctrl+Shift+H): hide one, show one again, show all. */
  hideTab: (id: number): Promise<boolean> => request<boolean>(IpcChannel.hideTab, id),
  showHiddenTab: (id: number): Promise<boolean> => request<boolean>(IpcChannel.showHiddenTab, id),
  showAllHiddenTabs: (): Promise<void> => invoke(IpcChannel.showAllHiddenTabs),
  toggleSplit: (): Promise<void> => invoke(IpcChannel.toggleSplit),
  toggleAssistant: (): Promise<void> => invoke(IpcChannel.toggleAssistant),
  translatePage: (action: TranslateAction): Promise<boolean> =>
    request<boolean>(IpcChannel.translatePage, action),
  /** Deceptive site warning: open the stopped page anyway (main knows which address). */
  proceedPastThreat: (): Promise<boolean> => request<boolean>(IpcChannel.proceedPastThreat),
  /** HTTPS-only warning: open the site over plain HTTP (main knows which address). */
  continueOverHttp: (): Promise<boolean> => request<boolean>(IpcChannel.continueOverHttp),
  setDualSearch: (enabled: boolean): Promise<void> => invoke(IpcChannel.setDualSearch, enabled),

  /**
   * Screenshots. The main process takes the picture, cuts it and saves it;
   * the UI only shows the frozen picture and sends a rectangle.
   */
  captureStart: (): Promise<CaptureFrame | null> =>
    request<CaptureFrame | null>(IpcChannel.captureStart),
  captureFinish: (action: CaptureAction, target: CaptureTarget): Promise<CaptureResult> =>
    request<CaptureResult>(IpcChannel.captureFinish, action, target),
  captureCancel: (): Promise<void> => invoke(IpcChannel.captureCancel),
  captureShowSaved: (): Promise<boolean> => request<boolean>(IpcChannel.captureShowSaved),

  /**
   * Screen recording. recordStart lets the UI capture its own window once
   * (getDisplayMedia); the video pieces go to main, which writes the file.
   */
  recordStart: (audio: boolean): Promise<RecordingStarted | null> =>
    request<RecordingStarted | null>(IpcChannel.recordStart, audio),
  recordChunk: (bytes: Uint8Array): Promise<boolean> =>
    request<boolean>(IpcChannel.recordChunk, bytes),
  recordStop: (durationMs: number): Promise<RecordingResult> =>
    request<RecordingResult>(IpcChannel.recordStop, durationMs),

  /**
   * PDF basket: screenshots collected for one PDF. The pictures stay in the
   * main process; the UI names them by id and never names a file.
   */
  pdfList: (): Promise<PdfBasketItem[]> => request<PdfBasketItem[]>(IpcChannel.pdfList),
  pdfRemove: (id: number): Promise<boolean> => request<boolean>(IpcChannel.pdfRemove, id),
  pdfMove: (id: number, toIndex: number): Promise<boolean> =>
    request<boolean>(IpcChannel.pdfMove, id, toIndex),
  pdfClear: (): Promise<void> => invoke(IpcChannel.pdfClear),
  pdfSave: (layout: PdfLayout): Promise<PdfSaveResult> =>
    request<PdfSaveResult>(IpcChannel.pdfSave, layout),
  onPdfBasket: (listener: (items: PdfBasketItem[]) => void): (() => void) => {
    const handler = (_event: IpcRendererEvent, items: PdfBasketItem[]): void => {
      listener(items)
    }
    ipcRenderer.on(IpcChannel.pdfChanged, handler)
    return () => {
      ipcRenderer.removeListener(IpcChannel.pdfChanged, handler)
    }
  },

  /** Settings panel. Every value is re-validated by the main process. */
  getSettings: (): Promise<Settings> => request<Settings>(IpcChannel.getSettings),
  setSetting: <K extends SettingKey>(key: K, value: Settings[K]): Promise<boolean> =>
    request<boolean>(IpcChannel.setSetting, key, value),
  chooseDownloadDirectory: (): Promise<void> => invoke(IpcChannel.chooseDownloadDirectory),
  setSettingsPanelOpen: (open: boolean): Promise<void> => invoke(IpcChannel.setSettingsPanel, open),
  searchWeatherPlaces: (query: string): Promise<WeatherPlace[]> =>
    request<WeatherPlace[]>(IpcChannel.searchWeatherPlaces, query),
  onSettings: (listener: (settings: Settings) => void): (() => void) => {
    const handler = (_event: IpcRendererEvent, settings: Settings): void => {
      listener(settings)
    }
    ipcRenderer.on(IpcChannel.settingsChanged, handler)
    return () => {
      ipcRenderer.removeListener(IpcChannel.settingsChanged, handler)
    }
  },

  /**
   * Downloads panel. A download is only ever named by its id: the main
   * process looks up the file itself (the UI never sends a path).
   */
  getDownloads: (): Promise<DownloadEntry[]> => request<DownloadEntry[]>(IpcChannel.getDownloads),
  downloadAction: (action: DownloadAction, id: number): Promise<boolean> =>
    request<boolean>(IpcChannel.downloadAction, action, id),
  clearDownloads: (): Promise<void> => invoke(IpcChannel.clearDownloads),
  onDownloads: (listener: (list: DownloadEntry[]) => void): (() => void) => {
    const handler = (_event: IpcRendererEvent, list: DownloadEntry[]): void => {
      listener(list)
    }
    ipcRenderer.on(IpcChannel.downloadsChanged, handler)
    return () => {
      ipcRenderer.removeListener(IpcChannel.downloadsChanged, handler)
    }
  },

  /**
   * Site permission question bar. The UI sends back only the question's id
   * and the button pressed; the main process knows what was asked.
   */
  answerPermission: (promptId: number, answer: PermissionAnswer): Promise<boolean> =>
    request<boolean>(IpcChannel.answerPermission, promptId, answer),
  onPermissionPrompt: (listener: (prompt: PermissionPromptView | null) => void): (() => void) => {
    const handler = (_event: IpcRendererEvent, prompt: PermissionPromptView | null): void => {
      listener(prompt)
    }
    ipcRenderer.on(IpcChannel.permissionPrompt, handler)
    return () => {
      ipcRenderer.removeListener(IpcChannel.permissionPrompt, handler)
    }
  },

  /**
   * Site permission management. The menu is about the active tab (main knows
   * its site); the list names entries by the keys main handed out.
   */
  showSiteMenu: (): Promise<boolean> => request<boolean>(IpcChannel.siteMenu),
  /** Privacy dashboard menu of the active tab (main reads the page and its counts). */
  showShieldMenu: (): Promise<boolean> => request<boolean>(IpcChannel.shieldMenu),
  listSitePermissions: (): Promise<SitePermissionEntry[]> =>
    request<SitePermissionEntry[]>(IpcChannel.listSitePermissions),
  removeSitePermission: (site: string, kind: SitePermissionKind): Promise<SitePermissionEntry[]> =>
    request<SitePermissionEntry[]>(IpcChannel.removeSitePermission, site, kind),
  onSiteStatus: (listener: (status: SiteStatus) => void): (() => void) => {
    const handler = (_event: IpcRendererEvent, status: SiteStatus): void => {
      listener(status)
    }
    ipcRenderer.on(IpcChannel.siteStatus, handler)
    return () => {
      ipcRenderer.removeListener(IpcChannel.siteStatus, handler)
    }
  },

  /** Subscribe to tab strip updates (all tabs, in order). */
  onTabList: (listener: (list: TabList) => void): (() => void) => {
    const handler = (_event: IpcRendererEvent, list: TabList): void => {
      listener(list)
    }
    ipcRenderer.on(IpcChannel.tabList, handler)
    return () => {
      ipcRenderer.removeListener(IpcChannel.tabList, handler)
    }
  },

  /** Subscribe to "focus the address bar" requests (keyboard shortcuts). */
  onFocusAddress: (listener: () => void): (() => void) => {
    const handler = (): void => {
      listener()
    }
    ipcRenderer.on(IpcChannel.focusAddress, handler)
    return () => {
      ipcRenderer.removeListener(IpcChannel.focusAddress, handler)
    }
  },

  /** Subscribe to "show this panel" requests (F1 help, Ctrl+H history). */
  onOpenPanel: (listener: (panel: UiPanel) => void): (() => void) => {
    const handler = (_event: IpcRendererEvent, panel: UiPanel): void => {
      listener(panel)
    }
    ipcRenderer.on(IpcChannel.openPanel, handler)
    return () => {
      ipcRenderer.removeListener(IpcChannel.openPanel, handler)
    }
  },

  /**
   * History. Visits are named by id: the main process looks up the address
   * itself when one is opened.
   */
  historyList: (query: string, after: HistoryCursor | null): Promise<HistoryPage> =>
    request<HistoryPage>(IpcChannel.historyList, query, after),
  historyOpen: (id: number, disposition: OpenDisposition): Promise<boolean> =>
    request<boolean>(IpcChannel.historyOpen, id, disposition),
  historyRemove: (id: number): Promise<boolean> => request<boolean>(IpcChannel.historyRemove, id),
  historySearchText: (query: string): Promise<HistoryTextMatch[]> =>
    request<HistoryTextMatch[]>(IpcChannel.historySearchText, query),
  historyClear: (): Promise<void> => invoke(IpcChannel.historyClear),
  /** Fire button: only the time range is sent; main decides what is deleted. */
  firePreview: (range: FireRange): Promise<FirePreview> =>
    request<FirePreview>(IpcChannel.firePreview, range),
  fireBurn: (range: FireRange): Promise<FireResult> =>
    request<FireResult>(IpcChannel.fireBurn, range),
  /** Answer to the "protect this site?" offer; main knows which site it offered. */
  fireSuggestionAnswer: (answer: FireSuggestionAnswer): Promise<boolean> =>
    request<boolean>(IpcChannel.fireSuggestionAnswer, answer),
  /** The interface look ('dark' | 'light'), decided by main from the setting and Windows. */
  onTheme: (listener: (theme: 'dark' | 'light') => void): (() => void) => {
    const handler = (_event: IpcRendererEvent, theme: 'dark' | 'light'): void => {
      listener(theme)
    }
    ipcRenderer.on(IpcChannel.uiTheme, handler)
    return () => {
      ipcRenderer.removeListener(IpcChannel.uiTheme, handler)
    }
  },
  /**
   * Password manager. Master and site passwords go to main only when the
   * user typed them; the list is opened with the master password every time.
   */
  /** The moving / backup file: main opens the file dialogs itself; only passwords are sent. */
  backupCreate: (password: string, masterPassword: string | null): Promise<BackupCreateResult> =>
    request<BackupCreateResult>(IpcChannel.backupCreate, password, masterPassword),
  backupRestore: (password: string): Promise<BackupRestoreResult> =>
    request<BackupRestoreResult>(IpcChannel.backupRestore, password),
  /** Look-alike warning: trust the site or close the warning; main knows which site. */
  lookalikeAnswer: (answer: LookalikeAnswer): Promise<boolean> =>
    request<boolean>(IpcChannel.lookalikeAnswer, answer),
  onLookalikeWarning: (listener: (warning: LookalikeWarning | null) => void): (() => void) => {
    const handler = (_event: IpcRendererEvent, warning: LookalikeWarning | null): void => {
      listener(warning)
    }
    ipcRenderer.on(IpcChannel.lookalikeWarning, handler)
    return () => {
      ipcRenderer.removeListener(IpcChannel.lookalikeWarning, handler)
    }
  },
  passwordSaveAnswer: (answer: SaveAnswer): Promise<boolean> =>
    request<boolean>(IpcChannel.passwordSaveAnswer, answer),
  passwordUnlockPage: (password: string): Promise<VaultAttempt> =>
    request<VaultAttempt>(IpcChannel.passwordUnlockPage, password),
  passwordChoose: (id: number): Promise<boolean> => request<boolean>(IpcChannel.passwordChoose, id),
  passwordDismiss: (): Promise<void> => invoke(IpcChannel.passwordDismiss),
  vaultState: (): Promise<VaultState> => request<VaultState>(IpcChannel.vaultGetState),
  vaultSetup: (password: string): Promise<RecoveryCodeResult> =>
    request<RecoveryCodeResult>(IpcChannel.vaultSetup, password),
  vaultUnlock: (password: string): Promise<VaultAttempt> =>
    request<VaultAttempt>(IpcChannel.vaultUnlock, password),
  vaultLock: (): Promise<void> => invoke(IpcChannel.vaultLock),
  vaultRecover: (code: string, password: string): Promise<RecoveryCodeResult> =>
    request<RecoveryCodeResult>(IpcChannel.vaultRecover, code, password),
  vaultChangePassword: (current: string, next: string): Promise<ChangePasswordResult> =>
    request<ChangePasswordResult>(IpcChannel.vaultChangePassword, current, next),
  vaultReset: (confirmation: string): Promise<void> => invoke(IpcChannel.vaultReset, confirmation),
  passwordList: (password: string): Promise<PasswordListResult> =>
    request<PasswordListResult>(IpcChannel.passwordList, password),
  passwordReveal: (id: number): Promise<string | null> =>
    request<string | null>(IpcChannel.passwordReveal, id),
  passwordUpdate: (id: number, username: string, password: string): Promise<PasswordListResult> =>
    request<PasswordListResult>(IpcChannel.passwordUpdate, id, username, password),
  passwordRemove: (id: number): Promise<PasswordListResult> =>
    request<PasswordListResult>(IpcChannel.passwordRemove, id),
  passwordRemoveNever: (origin: string): Promise<PasswordListResult> =>
    request<PasswordListResult>(IpcChannel.passwordRemoveNever, origin),
  passwordImport: (): Promise<ImportOutcome | null> =>
    request<ImportOutcome | null>(IpcChannel.passwordImport),
  passwordEndView: (): Promise<void> => invoke(IpcChannel.passwordEndView),
  onPasswordPrompt: (listener: (prompt: PasswordPrompt | null) => void): (() => void) => {
    const handler = (_event: IpcRendererEvent, prompt: PasswordPrompt | null): void => {
      listener(prompt)
    }
    ipcRenderer.on(IpcChannel.passwordPrompt, handler)
    return () => {
      ipcRenderer.removeListener(IpcChannel.passwordPrompt, handler)
    }
  },
  onVaultState: (listener: (state: VaultState) => void): (() => void) => {
    const handler = (_event: IpcRendererEvent, state: VaultState): void => {
      listener(state)
    }
    ipcRenderer.on(IpcChannel.vaultState, handler)
    return () => {
      ipcRenderer.removeListener(IpcChannel.vaultState, handler)
    }
  },
  onFireSuggest: (listener: (site: string | null) => void): (() => void) => {
    const handler = (_event: IpcRendererEvent, site: string | null): void => {
      listener(site)
    }
    ipcRenderer.on(IpcChannel.fireSuggest, handler)
    return () => {
      ipcRenderer.removeListener(IpcChannel.fireSuggest, handler)
    }
  },
  /**
   * Bookmarks. The star / Ctrl+D bookmarks the active tab's page (main reads
   * it); existing bookmarks are named by id.
   */
  bookmarksList: (): Promise<BookmarkEntry[]> => request<BookmarkEntry[]>(IpcChannel.bookmarksList),
  /** Reading list. Adding takes the active tab's page (main reads it); entries by id. */
  readingList: (): Promise<ReadingEntry[]> => request<ReadingEntry[]>(IpcChannel.readingList),
  readingAdd: (): Promise<boolean> => request<boolean>(IpcChannel.readingAdd),
  readingOpen: (id: number, disposition: OpenDisposition): Promise<boolean> =>
    request<boolean>(IpcChannel.readingOpen, id, disposition),
  readingSetRead: (id: number, read: boolean): Promise<boolean> =>
    request<boolean>(IpcChannel.readingSetRead, id, read),
  readingRemove: (id: number): Promise<boolean> => request<boolean>(IpcChannel.readingRemove, id),
  readingClearRead: (): Promise<number> => request<number>(IpcChannel.readingClearRead),
  onReadingList: (listener: (list: ReadingEntry[]) => void): (() => void) => {
    const handler = (_event: IpcRendererEvent, list: ReadingEntry[]): void => {
      listener(list)
    }
    ipcRenderer.on(IpcChannel.readingChanged, handler)
    return () => {
      ipcRenderer.removeListener(IpcChannel.readingChanged, handler)
    }
  },
  bookmarksToggle: (): Promise<boolean> => request<boolean>(IpcChannel.bookmarksToggle),
  bookmarksOpen: (id: number, disposition: OpenDisposition): Promise<boolean> =>
    request<boolean>(IpcChannel.bookmarksOpen, id, disposition),
  bookmarksRemove: (id: number): Promise<boolean> =>
    request<boolean>(IpcChannel.bookmarksRemove, id),
  bookmarksRename: (id: number, title: string): Promise<boolean> =>
    request<boolean>(IpcChannel.bookmarksRename, id, title),
  bookmarksMove: (id: number, toIndex: number): Promise<boolean> =>
    request<boolean>(IpcChannel.bookmarksMove, id, toIndex),
  bookmarksFolderMenu: (folder: string[]): Promise<boolean> =>
    request<boolean>(IpcChannel.bookmarksFolderMenu, folder),
  bookmarksImportChrome: (): Promise<BookmarkImportResult> =>
    request<BookmarkImportResult>(IpcChannel.bookmarksImportChrome),
  bookmarksImportHtml: (): Promise<BookmarkImportResult> =>
    request<BookmarkImportResult>(IpcChannel.bookmarksImportHtml),
  onBookmarks: (listener: (list: BookmarkEntry[]) => void): (() => void) => {
    const handler = (_event: IpcRendererEvent, list: BookmarkEntry[]): void => {
      listener(list)
    }
    ipcRenderer.on(IpcChannel.bookmarksChanged, handler)
    return () => {
      ipcRenderer.removeListener(IpcChannel.bookmarksChanged, handler)
    }
  },
  /** Find in page (the active tab), the find bar's room, and zoom. */
  findInPage: (text: string, forward: boolean, again: boolean): Promise<void> =>
    invoke(IpcChannel.findInPage, text, forward, again),
  setFindBar: (open: boolean): Promise<void> => invoke(IpcChannel.setFindBar, open),
  onFindResult: (listener: (result: FindResult) => void): (() => void) => {
    const handler = (_event: IpcRendererEvent, result: FindResult): void => {
      listener(result)
    }
    ipcRenderer.on(IpcChannel.findResult, handler)
    return () => {
      ipcRenderer.removeListener(IpcChannel.findResult, handler)
    }
  },
  zoom: (action: ZoomAction): Promise<void> => invoke(IpcChannel.zoom, action),
  /** Automatic updates: the waiting version, its push, and "install now". */
  getUpdate: (): Promise<string | null> => request<string | null>(IpcChannel.getUpdate),
  installUpdate: (): Promise<boolean> => request<boolean>(IpcChannel.installUpdate),
  /** Settings → "Hakkında": versions (Teneke, Chromium, Electron). */
  getAbout: (): Promise<AboutInfo> => request<AboutInfo>(IpcChannel.getAbout),
  onUpdateReady: (listener: (version: string | null) => void): (() => void) => {
    const handler = (_event: IpcRendererEvent, version: string | null): void => {
      listener(version)
    }
    ipcRenderer.on(IpcChannel.updateReady, handler)
    return () => {
      ipcRenderer.removeListener(IpcChannel.updateReady, handler)
    }
  },
  /** Address bar suggestions (visits by id, searches as text). */
  suggest: (text: string): Promise<Suggestion[]> => request<Suggestion[]>(IpcChannel.suggest, text),
  /** The suggestion list opened / closed: the UI goes above / below the pages. */
  setOverlay: (raised: boolean): Promise<void> => invoke(IpcChannel.setOverlay, raised),

  /** Subscribe to active tab updates. Returns an unsubscribe function. */
  onTabState: (listener: (state: TabState) => void): (() => void) => {
    // Strip the Electron event object: the UI only ever receives plain data.
    const handler = (_event: IpcRendererEvent, state: TabState): void => {
      listener(state)
    }
    ipcRenderer.on(IpcChannel.tabState, handler)
    return () => {
      ipcRenderer.removeListener(IpcChannel.tabState, handler)
    }
  }
}

export type TenekeApi = typeof api

contextBridge.exposeInMainWorld('teneke', api)
