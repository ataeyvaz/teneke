import { describe, expect, it } from 'vitest'
import {
  activeAfterClose,
  ClosedTabStack,
  cycle,
  idForNumberKey,
  insertIndexForChild,
  moveTo
} from '../../src/main/tabs/tab-order'

describe('activeAfterClose', () => {
  it('activates the tab to the right of the closed one', () => {
    expect(activeAfterClose([1, 2, 3], 2)).toBe(3)
    expect(activeAfterClose([1, 2, 3], 1)).toBe(2)
  })

  it('activates the tab to the left when the last tab closes', () => {
    expect(activeAfterClose([1, 2, 3], 3)).toBe(2)
  })

  it('returns null when no tab is left', () => {
    expect(activeAfterClose([5], 5)).toBeNull()
    expect(activeAfterClose([], 5)).toBeNull()
  })

  it('falls back to the first tab for an unknown id', () => {
    expect(activeAfterClose([4, 7], 99)).toBe(4)
  })
})

describe('moveTo', () => {
  it('moves a tab forwards and backwards', () => {
    expect(moveTo([1, 2, 3, 4], 1, 2)).toEqual([2, 3, 1, 4])
    expect(moveTo([1, 2, 3, 4], 4, 0)).toEqual([4, 1, 2, 3])
  })

  it('clamps out-of-range positions', () => {
    expect(moveTo([1, 2, 3], 1, 100)).toEqual([2, 3, 1])
    expect(moveTo([1, 2, 3], 3, -5)).toEqual([3, 1, 2])
  })

  it('leaves the order unchanged for an unknown id', () => {
    expect(moveTo([1, 2, 3], 9, 0)).toEqual([1, 2, 3])
  })
})

describe('cycle', () => {
  it('goes to the next and previous tab, wrapping around', () => {
    expect(cycle([1, 2, 3], 1, 1)).toBe(2)
    expect(cycle([1, 2, 3], 3, 1)).toBe(1)
    expect(cycle([1, 2, 3], 1, -1)).toBe(3)
  })

  it('handles empty lists and unknown active tabs', () => {
    expect(cycle([], null, 1)).toBeNull()
    expect(cycle([4, 5], null, 1)).toBe(4)
  })
})

describe('idForNumberKey', () => {
  const ids = [10, 20, 30]

  it('maps 1..8 to positions and 9 to the last tab', () => {
    expect(idForNumberKey(ids, 1)).toBe(10)
    expect(idForNumberKey(ids, 3)).toBe(30)
    expect(idForNumberKey(ids, 9)).toBe(30)
  })

  it('ignores positions that do not exist and invalid digits', () => {
    expect(idForNumberKey(ids, 5)).toBeNull()
    expect(idForNumberKey(ids, 0)).toBeNull()
    expect(idForNumberKey(ids, 10)).toBeNull()
  })
})

describe('insertIndexForChild', () => {
  const t = (
    id: number,
    openerId: number | null = null
  ): { id: number; openerId: number | null } => ({
    id,
    openerId
  })

  it('puts the first child right after its opener', () => {
    expect(insertIndexForChild([t(1), t(2), t(3)], 2)).toBe(2)
  })

  it('keeps children of the same opener in the order they were opened', () => {
    expect(insertIndexForChild([t(1), t(2), t(4, 2), t(5, 2), t(3)], 2)).toBe(4)
  })

  it('appends at the end when the opener is gone', () => {
    expect(insertIndexForChild([t(1), t(2)], 9)).toBe(2)
  })
})

describe('ClosedTabStack', () => {
  it('returns the most recently closed address first', () => {
    const stack = new ClosedTabStack()
    stack.push('https://a.example/')
    stack.push('https://b.example/')
    expect(stack.pop()).toBe('https://b.example/')
    expect(stack.pop()).toBe('https://a.example/')
    expect(stack.pop()).toBeNull()
  })

  it('keeps only the newest entries and ignores empty addresses', () => {
    const stack = new ClosedTabStack(2)
    stack.push('')
    stack.push('https://1.example/')
    stack.push('https://2.example/')
    stack.push('https://3.example/')
    expect(stack.size).toBe(2)
    expect(stack.pop()).toBe('https://3.example/')
    expect(stack.pop()).toBe('https://2.example/')
  })
})
