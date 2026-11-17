/**
 * IPC contract between the browser UI (via preload) and the main process.
 * Types and channel names only: no runtime dependencies, so the sandboxed
 * preload can bundle it. Validation lives in src/main/ipc (zod).
 */

import type { TabTranslation } from './translation'

export const IpcChannel = {
  navigate: 'nav:navigate',
  back: 'nav:back',
  forward: 'nav:forward',
  reload: 'nav:reload',
  stop: 'nav:stop',
  newTab: 'tab:new',
  closeTab: 'tab:close',
  activateTab: 'tab:activate',
  moveTab: 'tab:move',
  reopenClosedTab: 'tab:reopen-closed',
  /** Right-click on a tab: main shows the native tab menu. */
  tabMenu: 'tab:menu',
  /** UI -> main: hide a tab (id); false for the last visible tab. */
  hideTab: 'tab:hide',
  /** UI -> main: show a hidden tab again and switch to it (id). */
  showHiddenTab: 'tab:unhide',
  /** UI -> main: show every hidden tab again. */
  showAllHiddenTabs: 'tab:unhide-all',
  /** HTTPS-only warning: open the failed site over plain HTTP after all. */
  continueOverHttp: 'nav:continue-http',
  /** Deceptive site warning: "Riski anlıyorum, siteye git" for the active tab; returns whether done. */
  proceedPastThreat: 'safety:proceed',
  /** Address bar translate button: TranslateAction for the active tab; returns whether done. */
  translatePage: 'page:translate',
  /** Toolbar "Yan yana" button: enter or leave split view. */
  toggleSplit: 'split:toggle',
  /** Toolbar "Claude" button: claude.ai next to the active tab, or close that pane. */
  toggleAssistant: 'assistant:toggle',
  /** Toolbar "İkili arama" switch: on/off (boolean). */
  setDualSearch: 'dual-search:set',
  /** UI -> main: all current settings (returns Settings). */
  getSettings: 'settings:get',
  /** UI -> main: change one setting (key, value); returns whether it was accepted. */
  setSetting: 'settings:set',
  /** UI -> main: pick the download folder in the OS folder dialog. */
  chooseDownloadDirectory: 'settings:choose-download-directory',
  /** UI -> main: find places for the title bar weather (returns WeatherPlace[]). */
  searchWeatherPlaces: 'weather:search-places',
  /**
   * UI -> main: a panel drawn by the UI (settings, downloads) opened/closed
   * (boolean); while open it covers the page area.
   */
  setSettingsPanel: 'ui:settings-panel',
  /** UI -> main: all downloads of this session (returns DownloadEntry[]). */
  getDownloads: 'downloads:get',
  /** UI -> main: (DownloadAction, download id); returns whether it was done. */
  downloadAction: 'downloads:action',
  /** UI -> main: remove finished downloads from the list (files stay). */
  clearDownloads: 'downloads:clear',
  /** main -> UI: the download list changed (DownloadEntry[]). */
  downloadsChanged: 'downloads:changed',
  /** UI -> main: freeze the page area for a screenshot (returns CaptureFrame | null). */
  captureStart: 'capture:start',
  /** UI -> main: (CaptureAction, CaptureTarget) copy/save, then unfreeze (returns CaptureResult). */
  captureFinish: 'capture:finish',
  /** UI -> main: leave the screenshot selection without taking anything. */
  captureCancel: 'capture:cancel',
  /** UI -> main: show the last saved screenshot in its folder (returns boolean). */
  captureShowSaved: 'capture:show-saved',
  /**
   * UI -> main: start a recording (with system sound: boolean). Main opens the
   * file and allows the UI one capture of its own window (returns RecordingStarted | null).
   */
  recordStart: 'capture:record-start',
  /** UI -> main: the next piece of the WebM video (Uint8Array; returns false at the size limit). */
  recordChunk: 'capture:record-chunk',
  /** UI -> main: the recording ended after (duration ms); main finishes the file (returns RecordingResult). */
  recordStop: 'capture:record-stop',
  /**
   * UI -> main: the user's answer to the question bar (prompt id,
   * PermissionAnswer); returns whether that question was open and answered.
   */
  answerPermission: 'permissions:answer',
  /** main -> UI: the question to show above the page (PermissionPromptView | null). */
  permissionPrompt: 'permissions:prompt',
  /**
   * main -> UI: what the toolbar shows about the active tab's page — camera /
   * microphone it was let use, pop-ups blocked (SiteStatus).
   */
  siteStatus: 'permissions:site-status',
  /** UI -> main: show the native "permissions of this site" menu for the active tab. */
  siteMenu: 'permissions:site-menu',
  /** UI -> main: show the privacy dashboard (address bar shield) menu for the active tab. */
  shieldMenu: 'shield:menu',
  /** UI -> main: every remembered site permission (returns SitePermissionEntry[]). */
  listSitePermissions: 'permissions:list',
  /**
   * UI -> main: forget one remembered answer (site key from the list, kind);
   * returns the new list.
   */
  removeSitePermission: 'permissions:remove',
  /** UI -> main: the pictures in the PDF basket (returns PdfBasketItem[]). */
  pdfList: 'pdf:list',
  /** UI -> main: take one picture out of the basket (id). */
  pdfRemove: 'pdf:remove',
  /** UI -> main: move a picture (id) to a position in the basket. */
  pdfMove: 'pdf:move',
  /** UI -> main: empty the basket. */
  pdfClear: 'pdf:clear',
  /** UI -> main: write the basket as one PDF (PdfLayout); returns PdfSaveResult. */
  pdfSave: 'pdf:save',
  /** main -> UI: the basket changed (PdfBasketItem[]). */
  pdfChanged: 'pdf:changed',
  /** main -> UI: settings changed (Settings). */
  settingsChanged: 'settings:changed',
  /** main -> UI: state of the active tab. */
  tabState: 'tab:state',
  /** main -> UI: every tab of the window, in order (tab strip). */
  tabList: 'tab:list',
  /** main -> UI: focus and select the address bar (Ctrl+L, F6, Alt+D). */
  focusAddress: 'ui:focus-address',
  /** main -> UI: show one of the UI's panels (UiPanel): F1 help, Ctrl+H history. */
  openPanel: 'ui:open-panel',
  /** UI -> main: a page of the history list (search text, HistoryCursor | null); returns HistoryPage. */
  historyList: 'history:list',
  /** UI -> main: open a visit (id, OpenDisposition); returns whether it was opened. */
  historyOpen: 'history:open',
  /** UI -> main: visited pages whose text matches a search (query); returns HistoryTextMatch[]. */
  historySearchText: 'history:search-text',
  /** UI -> main: delete one visit (id); returns whether it existed. */
  historyRemove: 'history:remove',
  /** UI -> main: delete the whole history. */
  historyClear: 'history:clear',
  /** UI -> main: what the fire button would delete (FireRange); returns FirePreview. */
  firePreview: 'fire:preview',
  /** UI -> main: delete the browsing data of a time range (FireRange); returns FireResult. */
  fireBurn: 'fire:burn',
  /** main -> UI: offer to protect a site after a login (site name), or null to hide the offer. */
  fireSuggest: 'fire:suggest',
  /** main -> UI: the interface look to draw now ('dark' | 'light'; setting + Windows). */
  uiTheme: 'ui:theme',
  /** UI -> main: the answer to the offer shown (FireSuggestionAnswer); returns whether one was shown. */
  fireSuggestionAnswer: 'fire:suggestion-answer',
  /** UI -> main: make the backup file (password, master password | null); returns BackupCreateResult. */
  backupCreate: 'backup:create',
  /** UI -> main: restore a backup file (password; main opens the dialog); returns BackupRestoreResult. */
  backupRestore: 'backup:restore',
  /** main -> UI: the active page imitates a trusted site (LookalikeWarning | null). */
  lookalikeWarning: 'lookalike:warning',
  /** UI -> main: "trust this site" or close the warning (LookalikeAnswer). */
  lookalikeAnswer: 'lookalike:answer',
  /** main -> UI: the password bar of the active window (PasswordPrompt | null). */
  passwordPrompt: 'passwords:prompt',
  /** main -> UI: the vault opened, locked, was created or deleted (VaultState). */
  vaultState: 'passwords:state-changed',
  /** UI -> main: answer to "save the password?" (SaveAnswer); whether one was shown. */
  passwordSaveAnswer: 'passwords:save-answer',
  /** UI -> main: master password typed in the password bar; returns VaultAttempt. */
  passwordUnlockPage: 'passwords:unlock-page',
  /** UI -> main: the account (id) to fill from the password bar's choice. */
  passwordChoose: 'passwords:choose',
  /** UI -> main: close the password bar. */
  passwordDismiss: 'passwords:dismiss',
  /** UI -> main: the vault's state (VaultState). */
  vaultGetState: 'passwords:state',
  /** UI -> main: create the vault (master password); returns RecoveryCodeResult. */
  vaultSetup: 'passwords:setup',
  /** UI -> main: open the vault (master password); returns VaultAttempt. */
  vaultUnlock: 'passwords:unlock',
  /** UI -> main: lock the vault now. */
  vaultLock: 'passwords:lock',
  /** UI -> main: open with the recovery code + new master password; returns RecoveryCodeResult. */
  vaultRecover: 'passwords:recover',
  /** UI -> main: new master password (current, next); returns ChangePasswordResult. */
  vaultChangePassword: 'passwords:change-password',
  /** UI -> main: delete the vault and every login (RESET_CONFIRMATION). */
  vaultReset: 'passwords:reset',
  /** UI -> main: the saved logins list (master password asked again); returns PasswordListResult. */
  passwordList: 'passwords:list',
  /** UI -> main: one password of the open list (id); returns string | null. */
  passwordReveal: 'passwords:reveal',
  /** UI -> main: edit a login of the open list (id, user name, password). */
  passwordUpdate: 'passwords:update',
  /** UI -> main: delete a login of the open list (id). */
  passwordRemove: 'passwords:remove',
  /** UI -> main: take a site off the "never save" list (origin). */
  passwordRemoveNever: 'passwords:remove-never',
  /** UI -> main: import a Google / Chrome passwords file (main opens the dialog); returns ImportResult. */
  passwordImport: 'passwords:import',
  /** UI -> main: the list was closed: its permission ends. */
  passwordEndView: 'passwords:end-view',
  /** UI -> main: all bookmarks, in order (returns BookmarkEntry[]). */
  bookmarksList: 'bookmarks:list',
  /** UI -> main: bookmark the active tab's page, or remove its bookmark; returns whether it is bookmarked now. */
  bookmarksToggle: 'bookmarks:toggle',
  /** UI -> main: open a bookmark (id, OpenDisposition); returns whether it was opened. */
  bookmarksOpen: 'bookmarks:open',
  /** UI -> main: delete a bookmark (id). */
  bookmarksRemove: 'bookmarks:remove',
  /** UI -> main: rename a bookmark (id, name). */
  bookmarksRename: 'bookmarks:rename',
  /** UI -> main: move a bookmark (id, position). */
  bookmarksMove: 'bookmarks:move',
  /** UI -> main: native menu of a bookmark bar folder (folder path); returns whether shown. */
  bookmarksFolderMenu: 'bookmarks:folder-menu',
  /** UI -> main: take bookmarks from Chrome's file on this computer; returns BookmarkImportResult. */
  bookmarksImportChrome: 'bookmarks:import-chrome',
  /** UI -> main: take bookmarks from an HTML file (main opens the dialog); returns BookmarkImportResult. */
  bookmarksImportHtml: 'bookmarks:import-html',
  /** main -> UI: the bookmarks changed (BookmarkEntry[]). */
  bookmarksChanged: 'bookmarks:changed',
  /** UI -> main: the reading list, newest first (returns ReadingEntry[]). */
  readingList: 'reading:list',
  /** UI -> main: add the active tab's page to the reading list; returns whether it was added. */
  readingAdd: 'reading:add',
  /** UI -> main: open an entry (id, OpenDisposition) and mark it read. */
  readingOpen: 'reading:open',
  /** UI -> main: mark an entry read or unread (id, boolean). */
  readingSetRead: 'reading:set-read',
  /** UI -> main: remove an entry (id). */
  readingRemove: 'reading:remove',
  /** UI -> main: remove every entry already read. */
  readingClearRead: 'reading:clear-read',
  /** main -> UI: the reading list changed (ReadingEntry[]). */
  readingChanged: 'reading:changed',
  /**
   * UI -> main: find text in the active tab (text, forward, again); an empty
   * text clears the highlights. Results come back as findResult.
   */
  findInPage: 'find:query',
  /** UI -> main: the find bar opened / closed (boolean); closing ends the search. */
  setFindBar: 'find:bar',
  /** main -> UI: matches of the current search (FindResult). */
  findResult: 'find:result',
  /** UI -> main: zoom the active tab (ZoomAction). */
  zoom: 'page:zoom',
  /** main -> UI: a downloaded update waits to be installed (its version, or null). */
  updateReady: 'updater:ready',
  /** UI -> main: "Güncelleme hazır" — install now and start again; returns whether it starts. */
  installUpdate: 'updater:install',
  /** UI -> main: the waiting update's version, or null (for a reloaded UI). */
  getUpdate: 'updater:get',
  /** UI -> main: Settings → "Hakkında" facts (AboutInfo); no arguments. */
  getAbout: 'app:about',
  /** UI -> main: suggestions for text typed in the address bar; returns Suggestion[]. */
  suggest: 'suggest:query',
  /**
   * UI -> main: the address bar's suggestion list opened / closed (boolean).
   * While open the UI view is put above the pages (its page area is clear)
   * so the list can cover them.
   */
  setOverlay: 'ui:overlay'
} as const

/** Panels the main process may ask the UI to show (keyboard shortcuts). */
export const UI_PANELS = [
  'help',
  'history',
  'bookmarks',
  'find',
  'hiddenTabs',
  'fire',
  'reading',
  /** Settings, at the passwords section ("save" before a vault exists). */
  'passwords'
] as const
export type UiPanel = (typeof UI_PANELS)[number]

/** Upper bound for anything typed into the address bar. */
export const MAX_ADDRESS_INPUT_LENGTH = 2048

/** Upper bound for a place name typed into the weather place search. */
export const MAX_PLACE_QUERY_LENGTH = 100

/** Upper bound for a tab position sent by the UI (drag and drop). */
export const MAX_TAB_INDEX = 10_000

/** One entry of the tab strip. */
export interface TabSummary {
  id: number
  url: string
  title: string
  isLoading: boolean
  /** The main page failed to load (shown with an error mark). */
  hasError: boolean
  /** Put to sleep to free memory; its page reloads when it is opened. */
  asleep: boolean
  /** A new tab showing the browser's start page (drawn by the UI). */
  startPage: boolean
  /** The site's icon as a small PNG data: address (made by main), or null. */
  favicon: string | null
}

/** Two tabs shown side by side; the active tab is the focused one of them. */
export interface SplitPair {
  leftId: number
  rightId: number
  /** The pair was opened by dual search (DuckDuckGo left, Google right). */
  dualSearch: boolean
  /** The right pane is the AI assistant (claude.ai) opened by its button. */
  assistant: boolean
}

/** All tabs of a window, pushed from main to the UI on every change. */
/** A rectangle in window coordinates (px). */
export interface Rect {
  x: number
  y: number
  width: number
  height: number
}

/**
 * Where the web pages are. The UI covers the whole window behind them and
 * draws its own pages (start page, error page, panels) in these rectangles.
 */
export interface PageArea {
  /** Whole page area (below / beside the browser's bars). */
  content: Rect
  /** One pane per visible tab: the active tab, or both tabs of split view. */
  panes: { tabId: number; bounds: Rect }[]
  /** Split view: drawn behind the focused pane, visible as its ring. */
  ring: Rect | null
}

/** A hidden tab, for the hidden tabs list. */
export interface HiddenTabSummary extends TabSummary {
  /** Playing sound right now. */
  audible: boolean
}

export interface TabList {
  /** The tabs of the strip (hidden tabs are not among them). */
  tabs: TabSummary[]
  /** Hidden tabs, in their order (Ctrl+Shift+H). */
  hidden: HiddenTabSummary[]
  activeId: number | null
  /** Set while split view is on. */
  split: SplitPair | null
  /** Dual search switch: searches open DuckDuckGo and Google side by side. */
  dualSearchEnabled: boolean
  area: PageArea
}

/** Why the main page of a tab failed to load (Chromium net error). */
export interface TabLoadError {
  /** Chromium net error code, e.g. -105. */
  code: number
  /** Chromium error name, e.g. "ERR_NAME_NOT_RESOLVED". */
  description: string
  /** The address that failed (shown to the user). */
  url: string
  /**
   * HTTPS-only mode upgraded an http:// address and HTTPS did not work: the
   * UI offers "continue over HTTP" (main remembers which address).
   */
  httpsUpgradeFailed: boolean
  /** The page was stopped because its site is on a deceptive / malicious site list. */
  threat: Threat | null
}

/** Why a site was stopped: a deceptive (phishing) or a malicious (malware) site. */
export type Threat = 'phishing' | 'malware'

/**
 * Stage of the current main-page load (drives the toolbar load indicator).
 * Chromium reports no percentage, so these milestones stand in for progress:
 * idle -> started (request sent) -> responded (server answered, page
 * committed) -> ready (document parsed) -> done (everything loaded);
 * failed when the page could not be loaded.
 */
export type LoadPhase = 'idle' | 'started' | 'responded' | 'ready' | 'done' | 'failed'

/** State of the active tab, pushed from main to the UI. */
export interface TabState {
  id: number
  url: string
  title: string
  isLoading: boolean
  loadPhase: LoadPhase
  canGoBack: boolean
  canGoForward: boolean
  /** Set while the page failed to load; the UI then shows an error page. */
  error: TabLoadError | null
  /** A new tab: the UI draws the start page over the page area. */
  startPage: boolean
  /** Page translation offer; null when there is nothing to offer. */
  translation: TabTranslation | null
  /** Zoom of the page in percent (100 = normal). */
  zoom: number
}

/** What the downloads panel can do with one download (by id, never by path). */
export const DOWNLOAD_ACTIONS = ['pause', 'resume', 'cancel', 'open', 'show', 'remove'] as const
export type DownloadAction = (typeof DOWNLOAD_ACTIONS)[number]

/**
 * progressing / paused: being downloaded. awaiting: a program file waiting
 * for the user's "Keep / Delete". deleted: the user chose "Delete".
 */
export type DownloadStatus =
  'progressing' | 'paused' | 'awaiting' | 'completed' | 'cancelled' | 'interrupted' | 'deleted'

/** One row of the downloads panel. Paths stay in the main process. */
export interface DownloadEntry {
  id: number
  fileName: string
  /** Host name the file comes from, e.g. "example.com". */
  source: string
  status: DownloadStatus
  receivedBytes: number
  /** 0 when the server did not say how big the file is. */
  totalBytes: number
  bytesPerSecond: number
  /** Milliseconds since the UNIX epoch. */
  startedAt: number
  /** Set once the download is no longer running. */
  endedAt: number | null
  /** A program / script type (asked "Keep / Delete"); information only. */
  isProgram: boolean
  /** An interrupted download that Chromium can continue. */
  canResume: boolean
}
