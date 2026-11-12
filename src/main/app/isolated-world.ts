/**
 * Isolated JavaScript world for the few fixed scripts the browser itself runs
 * inside a web page (leaving fullscreen, reading search results). It shares
 * the page's DOM but not its JavaScript, so the page cannot tamper with them.
 */
export const BROWSER_WORLD_ID = 1001
