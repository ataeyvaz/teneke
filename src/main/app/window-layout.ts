import {
  SIDEBAR_COLLAPSED_WIDTH,
  SIDEBAR_WIDTH,
  TAB_STRIP_HEIGHT,
  TOOLBAR_HEIGHT
} from '@shared/constants'
import type { LayoutSettings } from '@shared/settings'
import type { Box } from '../tabs/split-layout'

/**
 * Pure window layout math. The browser UI view always covers the whole
 * window (behind the web pages); this is the rectangle left for the pages.
 *
 *   tabs top, bar top      tabs top, bar bottom    tabs left (bar top / bottom)
 *   [ tab strip ]          [ tab strip ]           [ toolbar (top)        ]
 *   [ toolbar   ]          [ page      ]           [ tabs | page          ]
 *   [ page      ]          [ toolbar   ]           [ toolbar (bottom)     ]
 *
 * The UI draws its bars with the same sizes (constants shared with Tailwind).
 */
export function contentArea(
  window: { width: number; height: number },
  layout: LayoutSettings
): Box {
  const left = layout.tabs === 'left'
  const stripHeight = left ? 0 : TAB_STRIP_HEIGHT
  const sidebarWidth = left
    ? layout.sidebarCollapsed
      ? SIDEBAR_COLLAPSED_WIDTH
      : SIDEBAR_WIDTH
    : 0
  const toolbarAbove = layout.addressBar === 'top' ? TOOLBAR_HEIGHT : 0
  const x = Math.min(sidebarWidth, window.width)
  const y = Math.min(stripHeight + toolbarAbove, window.height)
  return {
    x,
    y,
    width: Math.max(0, window.width - x),
    height: Math.max(0, window.height - stripHeight - TOOLBAR_HEIGHT)
  }
}
