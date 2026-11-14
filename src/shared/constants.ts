/** Custom protocol the browser UI is served from in production builds. */
export const APP_SCHEME = 'app'
/** Host used for the browser UI on the custom protocol: app://ui/index.html */
export const UI_HOST = 'ui'
export const UI_ORIGIN = `${APP_SCHEME}://${UI_HOST}`

/** Height (px) of the tab strip (Tailwind h-9 in the UI). */
export const TAB_STRIP_HEIGHT = 36
/** Height (px) of the toolbar row below the tabs (Tailwind h-12 in the UI). */
export const TOOLBAR_HEIGHT = 48
/** Height (px) of the whole browser UI strip above the web page (default layout). */
export const BROWSER_UI_HEIGHT = TAB_STRIP_HEIGHT + TOOLBAR_HEIGHT
/** Height (px) of the site permission question bar above the page (Tailwind h-11). */
export const PERMISSION_BAR_HEIGHT = 44
/** Width (px) of the left tab list (Tailwind w-60 in the UI). */
export const SIDEBAR_WIDTH = 240
/** Width (px) of the narrowed, icons-only left tab list (Tailwind w-12). */
export const SIDEBAR_COLLAPSED_WIDTH = 48

// Home page, search engine and the weather place are user settings now:
// see src/shared/settings.ts (defaults) and src/main/settings/.

/**
 * Dual search (owner request 2026-11-12, off by default for privacy: when on,
 * every search also goes to Google): DuckDuckGo on the left, Google on the right.
 */
export const DUAL_SEARCH_TEMPLATES = {
  left: 'https://duckduckgo.com/?q=%s',
  // Without AI answers when "Google'da yapay zeka özetini gizle" is on (the
  // default): src/main/sessions/google-ai.ts adds udm=14 to every Google search.
  right: 'https://www.google.com/search?q=%s'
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
