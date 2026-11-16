import type { UiTheme } from '@shared/settings'

/**
 * The look Teneke's interface draws now. "system" follows Windows' app
 * setting, which main reads (nativeTheme): the UI page itself is not told
 * reliably (measured 2026-11-16: its prefers-color-scheme did not follow).
 */
export function resolvedTheme(theme: UiTheme, windowsDark: boolean): 'dark' | 'light' {
  if (theme === 'system') return windowsDark ? 'dark' : 'light'
  return theme
}

/**
 * The window's own background (seen for a moment while it opens or grows),
 * matching the interface: neutral-900 / neutral-50, violet for a private
 * window.
 */
export function windowBackground(theme: UiTheme, isPrivate: boolean, windowsDark: boolean): string {
  const dark = resolvedTheme(theme, windowsDark) === 'dark'
  if (isPrivate) return dark ? '#1a1325' : '#f5f3ff'
  return dark ? '#171717' : '#fafafa'
}
