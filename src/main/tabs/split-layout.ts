/**
 * Pure layout math for split view (two tabs side by side, 50/50). Each half
 * keeps a thin margin; the focused half's margin is painted as a coloured
 * ring so the user sees which side the toolbar controls.
 */

export interface Box {
  x: number
  y: number
  width: number
  height: number
}

export type SplitSide = 'left' | 'right'

/** Width (px) of the focus ring around the focused pane. */
export const FOCUS_RING_WIDTH = 2

export interface SplitLayout {
  left: Box
  right: Box
  /** Area painted behind the focused pane (visible as its ring). */
  ring: Box
}

function inset(box: Box, by: number): Box {
  return {
    x: box.x + by,
    y: box.y + by,
    width: Math.max(0, box.width - 2 * by),
    height: Math.max(0, box.height - 2 * by)
  }
}

/** Splits `content` into two equal halves (the right one takes an odd pixel). */
export function splitLayout(content: Box, focused: SplitSide): SplitLayout {
  const leftWidth = Math.floor(content.width / 2)
  const leftHalf: Box = { x: content.x, y: content.y, width: leftWidth, height: content.height }
  const rightHalf: Box = {
    x: content.x + leftWidth,
    y: content.y,
    width: content.width - leftWidth,
    height: content.height
  }
  return {
    left: inset(leftHalf, FOCUS_RING_WIDTH),
    right: inset(rightHalf, FOCUS_RING_WIDTH),
    ring: focused === 'left' ? leftHalf : rightHalf
  }
}

/** The two tabs of a split ordered by their place in the tab strip. */
export function orderPair(
  ids: readonly number[],
  a: number,
  b: number
): { leftId: number; rightId: number } {
  return ids.indexOf(a) <= ids.indexOf(b) ? { leftId: a, rightId: b } : { leftId: b, rightId: a }
}
