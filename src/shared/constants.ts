/** Custom protocol the browser UI is served from in production builds. */
export const APP_SCHEME = 'app'
/** Host used for the browser UI on the custom protocol: app://ui/index.html */
export const UI_HOST = 'ui'
export const UI_ORIGIN = `${APP_SCHEME}://${UI_HOST}`

/** Height (px) of the tab strip (Tailwind h-9 in the UI). */
export const TAB_STRIP_HEIGHT = 36
/** Height (px) of the toolbar row below the tabs (Tailwind h-12 in the UI). */
export const TOOLBAR_HEIGHT = 48
/** Height (px) of the whole browser UI strip above the web page. */
export const BROWSER_UI_HEIGHT = TAB_STRIP_HEIGHT + TOOLBAR_HEIGHT

/** Page opened in a new tab until the settings page exists (Phase 3). */
export const DEFAULT_HOMEPAGE = 'https://duckduckgo.com'

/**
 * Search engine used for non-URL address bar input. `%s` is replaced with the
 * URL-encoded query. Becomes a user setting in Phase 3.
 */
export const DEFAULT_SEARCH_TEMPLATE = 'https://duckduckgo.com/?q=%s'

/**
 * Dual search (owner request 2026-11-12, off by default for privacy: when on,
 * every search also goes to Google): DuckDuckGo on the left, Google on the right.
 */
export const DUAL_SEARCH_TEMPLATES = {
  left: 'https://duckduckgo.com/?q=%s',
  // udm=14: Google's plain "Web" results view, without the AI Overview box or
  // AI Mode (owner decision 2026-11-12). An unofficial but widely used
  // parameter; Google may change it.
  right: 'https://www.google.com/search?q=%s&udm=14'
} as const

/** Session partitions. The UI never shares a session with web content. */
export const UI_PARTITION = 'teneke-ui'
export const CONTENT_PARTITION = 'persist:default'
/**
 * In-memory session for the browser's own small background requests (the
 * weather in the title bar). Shares no cookies or cache with websites.
 */
export const SERVICES_PARTITION = 'teneke-services'

/** Owner's motto, shown at the start of the window title (owner request 2026-11-12). */
export const TITLE_MOTTO = 'Bana ne abi, en büyük Beşiktaş'

/**
 * Where the title bar weather is for. A fixed city on purpose: only these
 * coordinates are sent to the weather service, never the user's IP-derived
 * or device location (owner decision 2026-11-12). Becomes a setting later.
 */
export const WEATHER_LOCATION = { name: 'İstanbul', latitude: 41.01, longitude: 28.98 } as const
