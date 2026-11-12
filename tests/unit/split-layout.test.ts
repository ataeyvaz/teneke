import { describe, expect, it } from 'vitest'
import { FOCUS_RING_WIDTH, orderPair, splitLayout } from '../../src/main/tabs/split-layout'

const content = { x: 0, y: 84, width: 1280, height: 716 }
const R = FOCUS_RING_WIDTH

describe('splitLayout', () => {
  it('splits the content area 50/50 with a thin margin around each pane', () => {
    const layout = splitLayout(content, 'left')
    expect(layout.left).toEqual({ x: R, y: 84 + R, width: 640 - 2 * R, height: 716 - 2 * R })
    expect(layout.right).toEqual({ x: 640 + R, y: 84 + R, width: 640 - 2 * R, height: 716 - 2 * R })
  })

  it('paints the ring behind the focused half', () => {
    expect(splitLayout(content, 'left').ring).toEqual({ x: 0, y: 84, width: 640, height: 716 })
    expect(splitLayout(content, 'right').ring).toEqual({ x: 640, y: 84, width: 640, height: 716 })
  })

  it('gives an odd pixel to the right pane and never overlaps', () => {
    const layout = splitLayout({ ...content, width: 1001 }, 'left')
    expect(layout.left.x + layout.left.width).toBeLessThanOrEqual(layout.right.x)
    expect(layout.right.x + layout.right.width + R).toBe(1001)
  })

  it('never produces negative sizes in a tiny window', () => {
    const layout = splitLayout({ x: 0, y: 0, width: 3, height: 1 }, 'right')
    for (const box of [layout.left, layout.right]) {
      expect(box.width).toBeGreaterThanOrEqual(0)
      expect(box.height).toBeGreaterThanOrEqual(0)
    }
  })
})

describe('orderPair', () => {
  it('puts the tab that comes first in the strip on the left', () => {
    expect(orderPair([1, 2, 3], 3, 1)).toEqual({ leftId: 1, rightId: 3 })
    expect(orderPair([1, 2, 3], 2, 3)).toEqual({ leftId: 2, rightId: 3 })
  })
})
