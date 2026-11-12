/**
 * IPC contract between the browser UI (via preload) and the main process.
 * Types and channel names only: no runtime dependencies, so the sandboxed
 * preload can bundle it. Validation lives in src/main/ipc (zod).
 */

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
  /** Toolbar "Yan yana" button: enter or leave split view. */
  toggleSplit: 'split:toggle',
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
  /** UI -> main: the settings panel opened/closed (boolean); it covers the page area. */
  setSettingsPanel: 'ui:settings-panel',
  /** main -> UI: settings changed (Settings). */
  settingsChanged: 'settings:changed',
  /** main -> UI: state of the active tab. */
  tabState: 'tab:state',
  /** main -> UI: every tab of the window, in order (tab strip). */
  tabList: 'tab:list',
  /** main -> UI: focus and select the address bar (Ctrl+L, F6, Alt+D). */
  focusAddress: 'ui:focus-address'
} as const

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
}

/** Two tabs shown side by side; the active tab is the focused one of them. */
export interface SplitPair {
  leftId: number
  rightId: number
  /** The pair was opened by dual search (DuckDuckGo left, Google right). */
  dualSearch: boolean
}

/** All tabs of a window, pushed from main to the UI on every change. */
export interface TabList {
  tabs: TabSummary[]
  activeId: number | null
  /** Set while split view is on. */
  split: SplitPair | null
  /** Dual search switch: searches open DuckDuckGo and Google side by side. */
  dualSearchEnabled: boolean
}

/** Why the main page of a tab failed to load (Chromium net error). */
export interface TabLoadError {
  /** Chromium net error code, e.g. -105. */
  code: number
  /** Chromium error name, e.g. "ERR_NAME_NOT_RESOLVED". */
  description: string
  /** The address that failed (shown to the user). */
  url: string
}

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
}
