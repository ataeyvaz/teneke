import { app, ipcMain, type BaseWindow, type IpcMainInvokeEvent, type WebContents } from 'electron'
import type { z } from 'zod'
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
import { IpcChannel, type DownloadAction, type DownloadEntry } from '@shared/ipc'
import type { PermissionAnswer, SitePermissionEntry, SitePermissionKind } from '@shared/permissions'
import type { Settings, SettingKey, WeatherPlace } from '@shared/settings'
import type { BookmarkEntry, BookmarkImportResult } from '@shared/bookmarks'
import type { ReadingEntry } from '@shared/reading-list'
import type { FirePreview, FireRange, FireResult, FireSuggestionAnswer } from '@shared/fire'
import type { ZoomAction } from '@shared/page-tools'
import { aboutInfo } from '../app/about'
import type { PasswordBar } from '../passwords/PasswordBar'
import type { LookalikeAnswer } from '@shared/lookalike'
import type { BackupService } from '../backup/BackupService'
import type { PasswordService } from '../passwords/PasswordService'
import type { HistoryTextMatch } from '@shared/history'
import {
  HISTORY_PAGE_SIZE,
  type HistoryCursor,
  type HistoryPage,
  type Suggestion
} from '@shared/history'
import {
  analyzeAddressBarInput,
  analyzeAddressInput,
  classifyWebNavigation,
  type AddressInput
} from '../app/url-policy'
import {
  booleanArgs,
  bookmarkIdArgs,
  readingIdArgs,
  readingOpenArgs,
  readingSetReadArgs,
  bookmarkMoveArgs,
  bookmarkOpenArgs,
  bookmarkFolderArgs,
  bookmarkRenameArgs,
  captureFinishArgs,
  findArgs,
  fireRangeArgs,
  fireSuggestionArgs,
  passwordSaveArgs,
  lookalikeAnswerArgs,
  backupCreateArgs,
  backupRestoreArgs,
  masterPasswordArgs,
  credentialIdArgs,
  changePasswordArgs,
  recoverArgs,
  vaultResetArgs,
  passwordUpdateArgs,
  neverOriginArgs,
  zoomArgs,
  historyIdArgs,
  historyListArgs,
  historySearchTextArgs,
  historyOpenArgs,
  downloadActionArgs,
  moveTabArgs,
  navigateArgs,
  noArgs,
  pdfItemArgs,
  pdfMoveArgs,
  pdfSaveArgs,
  suggestArgs,
  permissionAnswerArgs,
  recordChunkArgs,
  recordStopArgs,
  removeSitePermissionArgs,
  translateArgs,
  placeQueryArgs,
  setSettingArgs,
  tabIdArgs
} from './schemas'
import { isTrustedSender } from './sender'
import { normalizeCustomSites } from '../settings/settings-schema'

/** What a UI view can control. Implemented by TabManager. */
export interface NavigationTarget {
  /** Address bar input, already turned into a safe URL (or a search). */
  navigateInput(input: AddressInput): void
  /** Opens an already-validated http(s) URL in a new tab next to the active one. */
  openInNewTab(url: string): void
  goBack(): void
  goForward(): void
  reload(): void
  stop(): void
  newTab(): void
  /** The tab methods return false for ids that are not (or no longer) open. */
  closeTab(id: number): boolean
  activateTab(id: number): boolean
  moveTab(id: number, toIndex: number): boolean
  reopenClosedTab(): void
  /** Native right-click menu for a tab of the strip. */
  showTabMenu(id: number): boolean
  /** Hides a tab (never the last visible one); false when it cannot be hidden. */
  hideTab(id: number): boolean
  /** Shows a hidden tab again and switches to it. */
  showHiddenTab(id: number): boolean
  showAllHiddenTabs(): void
  /** HTTPS-only warning: load the recorded http:// address; false if none. */
  continueOverHttp(): boolean
  /** Deceptive site warning: open the stopped page anyway; false when none is shown. */
  proceedPastThreat(): boolean
  /** Translate button: translate / show original / open in Google Translate. */
  translatePage(action: TranslateAction): Promise<boolean>
  /** Enters split view with the active tab and its neighbour, or leaves it. */
  toggleSplit(): void
  /** Opens claude.ai next to the active tab, or closes that pane. */
  toggleAssistant(): void
  /** The window the UI belongs to (parent of dialogs such as the folder picker). */
  parentWindow(): BaseWindow
  /** The settings panel (drawn by the UI) covers the page area while open. */
  setSettingsPanelOpen(open: boolean): void
}

/** Screenshots of one window's page area. Implemented by ScreenCapture. */
export interface CaptureControl {
  start(): Promise<CaptureFrame | null>
  finish(action: CaptureAction, target: CaptureTarget): Promise<CaptureResult>
  cancel(): void
  showLastSaved(): boolean
}

/** Screen recordings of one window. Implemented by ScreenRecorder. */
export interface RecordControl {
  start(audio: boolean): Promise<RecordingStarted | null>
  chunk(bytes: Uint8Array): Promise<boolean>
  stop(durationMs: number): Promise<RecordingResult>
}

/** The site permission question bar of one window. Implemented in window.ts. */
export interface PermissionControl {
  /** False unless `promptId` is the question this window shows right now. */
  answer(promptId: number, answer: PermissionAnswer): boolean
  /** Native menu with the permissions of the active tab's site; false if it shows no website. */
  showSiteMenu(): boolean
}

/** The PDF basket of one window. Implemented by PdfBasket. */
export interface PdfControl {
  list(): PdfBasketItem[]
  remove(id: number): boolean
  move(id: number, toIndex: number): boolean
  clear(): void
  save(layout: PdfLayout): Promise<PdfSaveResult>
}

/** Everything one window's UI may control. */
export interface WindowTargets {
  navigation: NavigationTarget
  capture: CaptureControl
  record: RecordControl
  permissions: PermissionControl
  pdf: PdfControl
  /** Address bar suggestions for this window (the private window has none from history). */
  suggest(text: string): Promise<Suggestion[]>
  /** Puts the UI view above the pages (suggestion list open) or back below them. */
  overlay(raised: boolean): void
  /** Bookmarks the active tab's page or removes its bookmark; whether it is bookmarked now. */
  toggleBookmark(): boolean
  /** Adds the active tab's page to the reading list; whether it was added. */
  addToReadingList(): boolean
  /** Find in the active tab; '' clears the highlights. */
  findInPage(text: string, forward: boolean, again: boolean): void
  /** The find bar opened / closed: room above the page; closing ends the search. */
  findBar(open: boolean): void
  /** Zooms the active tab. */
  zoom(action: ZoomAction): void
  /** Answer to the "protect this site?" offer shown in this window; false when none is shown. */
  answerFireSuggestion(answer: FireSuggestionAnswer): boolean
  /** Native privacy dashboard menu for the active tab's page; false if it shows no website. */
  showShieldMenu(): boolean
  /** Native menu of a bookmark bar folder (its bookmarks and folders); [] = all bookmarks ("»"). */
  showBookmarkFolder(folder: string[]): boolean
  /** Answer to the look-alike warning shown in this window; false when none is shown. */
  answerLookalike(answer: LookalikeAnswer): boolean
  /** The password bar of this window (PasswordBar). */
  passwordBar: Pick<PasswordBar, 'answerSave' | 'unlockAndFill' | 'choose' | 'dismiss'>
}

/** App-wide services the UI may use (settings are shared by all windows). */
export interface AppServices {
  /** Search URL template of the engine chosen in the settings. */
  searchTemplate(): string
  settings(): Settings
  /** Validates and stores one setting; false when the value is not acceptable. */
  setSetting(key: SettingKey, value: unknown): boolean
  /** OS folder dialog; stores the chosen folder as the download folder. */
  chooseDownloadDirectory(parent: BaseWindow): Promise<void>
  searchWeatherPlaces(query: string): Promise<WeatherPlace[]>
  /** Downloads of this session, newest first. */
  downloads(): DownloadEntry[]
  /** Pause / resume / cancel / open / show / remove one download, by id. */
  downloadAction(action: DownloadAction, id: number): Promise<boolean>
  /** Removes finished downloads from the list (the files stay). */
  clearDownloads(): void
  /** Automatic updates (Updater); null in development builds. */
  updates: { readyVersion(): string | null; installNow(): boolean } | null
  /** The password vault for the settings panel (PasswordService). */
  passwords: PasswordService
  /** The moving / backup file (BackupService). */
  backup: Pick<BackupService, 'create' | 'restore'>
  /** Taking bookmarks from Chrome or an HTML file (BookmarkImporter). */
  bookmarkImport: {
    fromChrome(): Promise<BookmarkImportResult>
    fromHtmlFile(parent: unknown): Promise<BookmarkImportResult>
  }
  /** The bookmarks (BookmarkStore). */
  bookmarks: {
    list(): BookmarkEntry[]
    urlOf(id: number): string | null
    remove(id: number): boolean
    rename(id: number, title: string): boolean
    move(id: number, toIndex: number): boolean
  }
  /** The reading list (ReadingListStore). */
  readingList: {
    list(): ReadingEntry[]
    urlOf(id: number): string | null
    setRead(id: number, read: boolean): boolean
    remove(id: number): boolean
    clearRead(): number
  }
  /** The browsing history (HistoryStore). */
  history: {
    list(query: string, after: HistoryCursor | null, limit: number): HistoryPage
    searchText(query: string, limit: number): HistoryTextMatch[]
    urlOf(id: number): string | null
    remove(id: number): boolean
    clear(): void
  }
  /** The fire button (FireService). */
  fire: {
    preview(range: FireRange): FirePreview
    burn(range: FireRange): Promise<FireResult>
  }
  /** Every remembered site permission (settings list). */
  sitePermissions(): SitePermissionEntry[]
  /** Forgets one remembered answer; false when there is no such entry. */
  forgetSitePermission(site: string, kind: SitePermissionKind): boolean
}

/**
 * Single entry point for all UI -> main IPC. Every message is:
 *  1. checked to come from a registered UI view's top frame on the UI origin,
 *  2. validated against a zod schema (type, length, argument count),
 *  3. only then dispatched to that window's NavigationTarget (or the app services).
 * Rejected messages are logged and the renderer's promise rejects.
 */
/** Text search results shown at most. */
const HISTORY_TEXT_RESULTS = 20

export class IpcRouter {
  private readonly targets = new Map<number, WindowTargets>()

  constructor(
    private readonly uiOrigin: string,
    private readonly services: AppServices
  ) {}

  /** Register channel handlers once, after app 'ready'. */
  register(): void {
    this.handle(IpcChannel.navigate, navigateArgs, (target, [input]) => {
      const settings = this.services.settings()
      target.navigateInput(
        analyzeAddressBarInput(
          input,
          this.services.searchTemplate(),
          settings.addressCommands ? settings.startPage.customSites : null
        )
      )
    })
    this.handle(IpcChannel.getSettings, noArgs, () => this.services.settings())
    this.handle(IpcChannel.setSetting, setSettingArgs, (_target, [key, value]) => {
      // The download folder is only ever chosen in the OS dialog (below); the UI
      // may only clear it, never hand in a path.
      if (key === 'downloadDirectory' && value !== null) {
        console.warn('[ipc] Rejected a download folder path from the UI')
        throw new Error('Invalid arguments')
      }
      // The home page box accepts what the address bar accepts ("example.com"):
      // the same single decision point turns it into an address. A search is
      // not a home page.
      if (key === 'homepage' && typeof value === 'string') {
        const input = analyzeAddressInput(value, this.services.searchTemplate())
        if (input.kind !== 'url' || input.url === 'about:blank') return false
        return this.services.setSetting(key, input.url)
      }
      // Sites added to the start page are typed like an address too.
      if (key === 'startPage') {
        const normalized = normalizeCustomSites(value, this.services.searchTemplate())
        if (normalized === null) return false
        return this.services.setSetting(key, normalized)
      }
      return this.services.setSetting(key, value)
    })
    this.handle(IpcChannel.setSettingsPanel, booleanArgs, (target, [open]) => {
      target.setSettingsPanelOpen(open)
    })
    this.handle(IpcChannel.chooseDownloadDirectory, noArgs, (target) =>
      this.services.chooseDownloadDirectory(target.parentWindow())
    )
    this.handle(IpcChannel.searchWeatherPlaces, placeQueryArgs, (_target, [query]) =>
      this.services.searchWeatherPlaces(query)
    )
    this.handle(IpcChannel.getDownloads, noArgs, () => this.services.downloads())
    // Only an id comes from the UI: which file to open or show is looked up
    // in the main process' own list, never taken from the renderer.
    this.handle(IpcChannel.downloadAction, downloadActionArgs, (_target, [action, id]) =>
      this.services.downloadAction(action, id)
    )
    this.handle(IpcChannel.clearDownloads, noArgs, () => {
      this.services.clearDownloads()
    })
    this.handle(IpcChannel.back, noArgs, (target) => {
      target.goBack()
    })
    this.handle(IpcChannel.forward, noArgs, (target) => {
      target.goForward()
    })
    this.handle(IpcChannel.reload, noArgs, (target) => {
      target.reload()
    })
    this.handle(IpcChannel.stop, noArgs, (target) => {
      target.stop()
    })
    this.handle(IpcChannel.newTab, noArgs, (target) => {
      target.newTab()
    })
    this.handle(IpcChannel.reopenClosedTab, noArgs, (target) => {
      target.reopenClosedTab()
    })
    this.handle(IpcChannel.continueOverHttp, noArgs, (target) => target.continueOverHttp())
    // The address is the one main stopped, never one sent by the UI.
    this.handle(IpcChannel.proceedPastThreat, noArgs, (target) => target.proceedPastThreat())
    this.handle(IpcChannel.translatePage, translateArgs, (target, [action]) =>
      target.translatePage(action)
    )
    // The address is a constant in main (assistant.ts); the UI sends nothing.
    this.handle(IpcChannel.toggleAssistant, noArgs, (target) => {
      target.toggleAssistant()
    })
    this.handle(IpcChannel.toggleSplit, noArgs, (target) => {
      target.toggleSplit()
    })
    this.handle(IpcChannel.setDualSearch, booleanArgs, (_target, [enabled]) =>
      this.services.setSetting('dualSearch', enabled)
    )
    // Screenshots: the UI sends what to do and (at most) a rectangle; cutting,
    // the clipboard and the file name all happen in the main process.
    this.handle(IpcChannel.captureStart, noArgs, (_target, _args, window) => window.capture.start())
    this.handle(IpcChannel.captureFinish, captureFinishArgs, (_target, [action, what], window) =>
      window.capture.finish(action, what)
    )
    this.handle(IpcChannel.captureCancel, noArgs, (_target, _args, window) => {
      window.capture.cancel()
    })
    this.handle(IpcChannel.captureShowSaved, noArgs, (_target, _args, window) =>
      window.capture.showLastSaved()
    )
    // PDF basket: ids and a layout name only; the pictures, the file name and
    // the folder never leave or come from outside the main process.
    this.handle(IpcChannel.pdfList, noArgs, (_target, _args, window) => window.pdf.list())
    this.handle(IpcChannel.pdfRemove, pdfItemArgs, (_target, [id], window) => window.pdf.remove(id))
    this.handle(IpcChannel.pdfMove, pdfMoveArgs, (_target, [id, toIndex], window) =>
      window.pdf.move(id, toIndex)
    )
    this.handle(IpcChannel.pdfClear, noArgs, (_target, _args, window) => {
      window.pdf.clear()
    })
    this.handle(IpcChannel.pdfSave, pdfSaveArgs, (_target, [layout], window) =>
      window.pdf.save(layout)
    )
    this.handle(IpcChannel.recordStart, booleanArgs, (_target, [audio], window) =>
      window.record.start(audio)
    )
    this.handle(IpcChannel.recordChunk, recordChunkArgs, (_target, [bytes], window) =>
      window.record.chunk(bytes)
    )
    this.handle(IpcChannel.recordStop, recordStopArgs, (_target, [durationMs], window) =>
      window.record.stop(durationMs)
    )
    // Only an id and one of three answers come from the UI: which site and
    // which permissions the question is about is main's own record.
    this.handle(
      IpcChannel.answerPermission,
      permissionAnswerArgs,
      (_target, [id, answer], window) => window.permissions.answer(id, answer)
    )
    // The site is the one main reads from the active tab; the UI names nothing.
    this.handle(IpcChannel.siteMenu, noArgs, (_target, _args, window) =>
      window.permissions.showSiteMenu()
    )
    this.handle(IpcChannel.shieldMenu, noArgs, (_target, _args, window) => window.showShieldMenu())
    this.handle(IpcChannel.listSitePermissions, noArgs, () => this.services.sitePermissions())
    // The site key is only looked up in the stored list: an unknown one changes nothing.
    this.handle(
      IpcChannel.removeSitePermission,
      removeSitePermissionArgs,
      (_target, [site, kind]) => {
        if (!this.services.forgetSitePermission(site, kind)) {
          console.warn('[ipc] Asked to forget a site permission that is not stored; ignored')
        }
        return this.services.sitePermissions()
      }
    )
    // History: the UI names visits by id; the address opened is main's own record.
    this.handle(IpcChannel.historyList, historyListArgs, (_target, [query, after]) =>
      this.services.history.list(query, after, HISTORY_PAGE_SIZE)
    )
    this.handle(IpcChannel.historySearchText, historySearchTextArgs, (_target, [query]) =>
      this.services.history.searchText(query, HISTORY_TEXT_RESULTS)
    )
    this.handle(IpcChannel.historyOpen, historyOpenArgs, (target, [id, disposition]) => {
      const url = this.services.history.urlOf(id)
      // Stored addresses were checked when recorded; checked again before opening.
      if (url === null || classifyWebNavigation(url) !== 'allow') return false
      if (disposition === 'new-tab') target.openInNewTab(url)
      else target.navigateInput({ kind: 'url', url })
      return true
    })
    this.handle(IpcChannel.historyRemove, historyIdArgs, (_target, [id]) =>
      this.services.history.remove(id)
    )
    this.handle(IpcChannel.historyClear, noArgs, () => {
      this.services.history.clear()
    })
    // Fire button: only the range comes from the UI; what burns is main's decision.
    this.handle(IpcChannel.firePreview, fireRangeArgs, (_target, [range]) =>
      this.services.fire.preview(range)
    )
    this.handle(IpcChannel.fireBurn, fireRangeArgs, (_target, [range]) =>
      this.services.fire.burn(range)
    )
    // The site answered for is the one main offered to this window, never one from the UI.
    this.handle(IpcChannel.fireSuggestionAnswer, fireSuggestionArgs, (_target, [answer], window) =>
      window.answerFireSuggestion(answer)
    )
    // Bookmarks: the page bookmarked is the active tab's (read by main); the
    // UI names existing bookmarks by id only.
    this.handle(IpcChannel.bookmarksList, noArgs, () => this.services.bookmarks.list())
    this.handle(IpcChannel.bookmarksToggle, noArgs, (_target, _args, window) =>
      window.toggleBookmark()
    )
    this.handle(IpcChannel.bookmarksOpen, bookmarkOpenArgs, (target, [id, disposition]) => {
      const url = this.services.bookmarks.urlOf(id)
      if (url === null || classifyWebNavigation(url) !== 'allow') return false
      if (disposition === 'new-tab') target.openInNewTab(url)
      else target.navigateInput({ kind: 'url', url })
      return true
    })
    // Reading list: the page added is the active tab's (read by main); entries by id only.
    this.handle(IpcChannel.readingList, noArgs, () => this.services.readingList.list())
    this.handle(IpcChannel.readingAdd, noArgs, (_target, _args, window) =>
      window.addToReadingList()
    )
    this.handle(IpcChannel.readingOpen, readingOpenArgs, (target, [id, disposition]) => {
      const url = this.services.readingList.urlOf(id)
      if (url === null || classifyWebNavigation(url) !== 'allow') return false
      if (disposition === 'new-tab') target.openInNewTab(url)
      else target.navigateInput({ kind: 'url', url })
      this.services.readingList.setRead(id, true)
      return true
    })
    this.handle(IpcChannel.readingSetRead, readingSetReadArgs, (_target, [id, read]) =>
      this.services.readingList.setRead(id, read)
    )
    this.handle(IpcChannel.readingRemove, readingIdArgs, (_target, [id]) =>
      this.services.readingList.remove(id)
    )
    this.handle(IpcChannel.readingClearRead, noArgs, () => this.services.readingList.clearRead())
    this.handle(IpcChannel.bookmarksFolderMenu, bookmarkFolderArgs, (_target, [folder], window) =>
      window.showBookmarkFolder(folder)
    )
    this.handle(IpcChannel.bookmarksImportChrome, noArgs, () =>
      this.services.bookmarkImport.fromChrome()
    )
    this.handle(IpcChannel.bookmarksImportHtml, noArgs, (target) =>
      this.services.bookmarkImport.fromHtmlFile(target.parentWindow())
    )
    this.handle(IpcChannel.bookmarksRemove, bookmarkIdArgs, (_target, [id]) =>
      this.services.bookmarks.remove(id)
    )
    this.handle(IpcChannel.bookmarksRename, bookmarkRenameArgs, (_target, [id, title]) =>
      this.services.bookmarks.rename(id, title)
    )
    this.handle(IpcChannel.bookmarksMove, bookmarkMoveArgs, (_target, [id, toIndex]) =>
      this.services.bookmarks.move(id, toIndex)
    )
    this.handle(IpcChannel.findInPage, findArgs, (_target, [text, forward, again], window) => {
      window.findInPage(text, forward, again)
    })
    this.handle(IpcChannel.setFindBar, booleanArgs, (_target, [open], window) => {
      window.findBar(open)
    })
    this.handle(IpcChannel.zoom, zoomArgs, (_target, [action], window) => {
      window.zoom(action)
    })
    this.handle(IpcChannel.getUpdate, noArgs, () => this.services.updates?.readyVersion() ?? null)
    this.handle(IpcChannel.getAbout, noArgs, () =>
      aboutInfo(app.getVersion(), process.versions, app.isPackaged)
    )
    this.handle(
      IpcChannel.installUpdate,
      noArgs,
      () => this.services.updates?.installNow() ?? false
    )
    // Password manager. The bar acts on the page main remembers; the list's
    // permission belongs to the window's UI (its targets object).
    this.handle(IpcChannel.backupCreate, backupCreateArgs, (target, [password, master]) =>
      this.services.backup.create(password, master, target.parentWindow())
    )
    this.handle(IpcChannel.backupRestore, backupRestoreArgs, (target, [password]) =>
      this.services.backup.restore(password, target.parentWindow())
    )
    this.handle(IpcChannel.lookalikeAnswer, lookalikeAnswerArgs, (_t, [answer], window) =>
      window.answerLookalike(answer)
    )
    this.handle(IpcChannel.passwordSaveAnswer, passwordSaveArgs, (_t, [answer], window) =>
      window.passwordBar.answerSave(answer)
    )
    this.handle(IpcChannel.passwordUnlockPage, masterPasswordArgs, (_t, [password], window) =>
      window.passwordBar.unlockAndFill(password)
    )
    this.handle(IpcChannel.passwordChoose, credentialIdArgs, (_t, [id], window) =>
      window.passwordBar.choose(id)
    )
    this.handle(IpcChannel.passwordDismiss, noArgs, (_t, _args, window) => {
      window.passwordBar.dismiss()
    })
    const passwords = this.services.passwords
    this.handle(IpcChannel.vaultGetState, noArgs, () => passwords.state())
    this.handle(IpcChannel.vaultSetup, masterPasswordArgs, (_t, [password]) =>
      passwords.setup(password)
    )
    this.handle(IpcChannel.vaultUnlock, masterPasswordArgs, (_t, [password]) =>
      passwords.unlock(password)
    )
    this.handle(IpcChannel.vaultLock, noArgs, () => {
      passwords.lock()
    })
    this.handle(IpcChannel.vaultRecover, recoverArgs, (_t, [code, password]) =>
      passwords.recover(code, password)
    )
    this.handle(IpcChannel.vaultChangePassword, changePasswordArgs, (_t, [current, next]) =>
      passwords.changePassword(current, next)
    )
    this.handle(IpcChannel.vaultReset, vaultResetArgs, () => {
      passwords.reset()
    })
    this.handle(IpcChannel.passwordList, masterPasswordArgs, (_t, [password], window) =>
      passwords.list(window, password)
    )
    this.handle(IpcChannel.passwordReveal, credentialIdArgs, (_t, [id], window) =>
      passwords.reveal(window, id)
    )
    this.handle(
      IpcChannel.passwordUpdate,
      passwordUpdateArgs,
      (_t, [id, username, password], window) =>
        passwords.update(window, id, username, password)
          ? passwords.refresh(window)
          : { ok: false, retryInMs: 0 }
    )
    this.handle(IpcChannel.passwordRemove, credentialIdArgs, (_t, [id], window) =>
      passwords.remove(window, id) ? passwords.refresh(window) : { ok: false, retryInMs: 0 }
    )
    this.handle(IpcChannel.passwordRemoveNever, neverOriginArgs, (_t, [origin], window) =>
      passwords.removeNever(window, origin)
        ? passwords.refresh(window)
        : { ok: false, retryInMs: 0 }
    )
    this.handle(IpcChannel.passwordImport, noArgs, async (target, _args, window) => {
      const result = await passwords.importFile(window, target.parentWindow())
      return result === null ? null : { result, list: passwords.refresh(window) }
    })
    this.handle(IpcChannel.passwordEndView, noArgs, (_t, _args, window) => {
      passwords.endView(window)
    })
    this.handle(IpcChannel.suggest, suggestArgs, (_target, [text], window) => window.suggest(text))
    this.handle(IpcChannel.setOverlay, booleanArgs, (_target, [raised], window) => {
      window.overlay(raised)
    })
    this.handle(IpcChannel.hideTab, tabIdArgs, (target, [id]) => target.hideTab(id))
    this.handle(IpcChannel.showHiddenTab, tabIdArgs, (target, [id]) => target.showHiddenTab(id))
    this.handle(IpcChannel.showAllHiddenTabs, noArgs, (target) => {
      target.showAllHiddenTabs()
    })
    this.handle(IpcChannel.tabMenu, tabIdArgs, (target, [id]) => {
      if (!target.showTabMenu(id)) warnUnknownTab(IpcChannel.tabMenu, id)
    })
    // An unknown tab id is not an attack by itself (the UI may click a tab
    // that just closed), so it is logged and ignored rather than thrown.
    this.handle(IpcChannel.closeTab, tabIdArgs, (target, [id]) => {
      if (!target.closeTab(id)) warnUnknownTab(IpcChannel.closeTab, id)
    })
    this.handle(IpcChannel.activateTab, tabIdArgs, (target, [id]) => {
      if (!target.activateTab(id)) warnUnknownTab(IpcChannel.activateTab, id)
    })
    this.handle(IpcChannel.moveTab, moveTabArgs, (target, [id, toIndex]) => {
      if (!target.moveTab(id, toIndex)) warnUnknownTab(IpcChannel.moveTab, id)
    })
  }

  /** Trust messages from this UI view and route them to `target`. */
  attach(uiContents: WebContents, targets: WindowTargets): void {
    const id = uiContents.id
    this.targets.set(id, targets)
    uiContents.once('destroyed', () => {
      this.targets.delete(id)
    })
  }

  private handle<Args extends unknown[]>(
    channel: string,
    schema: z.ZodType<Args>,
    /** The return value (or the promise's value) is the renderer's answer. */
    run: (target: NavigationTarget, args: Args, window: WindowTargets) => unknown
  ): void {
    ipcMain.handle(channel, (event, ...args: unknown[]) => {
      const target = this.trustedTarget(event)
      if (!target) {
        console.warn(`[ipc] Rejected "${channel}" from untrusted sender:`, senderDescription(event))
        throw new Error('Unauthorized')
      }
      const parsed = schema.safeParse(args)
      if (!parsed.success) {
        console.warn(`[ipc] Rejected "${channel}" with invalid arguments:`, parsed.error.issues)
        throw new Error('Invalid arguments')
      }
      return run(target.navigation, parsed.data, target)
    })
  }

  private trustedTarget(event: IpcMainInvokeEvent): WindowTargets | null {
    const frame = event.senderFrame
    const trusted = isTrustedSender(
      {
        webContentsId: event.sender.id,
        frameUrl: frame?.url ?? null,
        isMainFrame: frame ? frame.parent === null : false
      },
      new Set(this.targets.keys()),
      this.uiOrigin
    )
    return trusted ? (this.targets.get(event.sender.id) ?? null) : null
  }
}

function warnUnknownTab(channel: string, id: number): void {
  console.warn(`[ipc] "${channel}" for unknown tab ${String(id)} ignored`)
}

function senderDescription(event: IpcMainInvokeEvent): string {
  return `webContents=${String(event.sender.id)} frame=${event.senderFrame?.url ?? 'gone'}`
}
