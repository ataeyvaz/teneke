import { describe, expect, it, vi } from 'vitest'
import { MAX_FIND_TEXT_LENGTH, nextZoom, ZOOM_STEPS } from '../../src/shared/page-tools'
import { findArgs, zoomArgs } from '../../src/main/ipc/schemas'
import { buildContextMenu, type ContextMenuInput } from '../../src/main/app/context-menu'

describe('nextZoom', () => {
  it('steps through Chrome’s levels', () => {
    expect(nextZoom(100, 'in')).toBe(110)
    expect(nextZoom(110, 'in')).toBe(125)
    expect(nextZoom(100, 'out')).toBe(90)
    expect(nextZoom(33, 'out')).toBe(25)
  })

  it('stays at the ends', () => {
    expect(nextZoom(ZOOM_STEPS.at(-1) ?? 500, 'in')).toBe(500)
    expect(nextZoom(ZOOM_STEPS[0], 'out')).toBe(25)
  })

  it('a level between steps goes to the next step, and reset is 100', () => {
    expect(nextZoom(105, 'in')).toBe(110)
    expect(nextZoom(105, 'out')).toBe(100)
    expect(nextZoom(237, 'reset')).toBe(100)
  })
})

describe('find and zoom IPC arguments', () => {
  it('accepts a text, a direction and "again" only', () => {
    expect(findArgs.safeParse(['kuş', true, false]).success).toBe(true)
    expect(findArgs.safeParse(['', true, false]).success).toBe(true)
    for (const args of [
      ['kuş', true],
      ['kuş', 'yes', false],
      ['a\nb', true, false],
      ['x'.repeat(MAX_FIND_TEXT_LENGTH + 1), true, false],
      [1, true, false]
    ]) {
      expect(findArgs.safeParse(args).success).toBe(false)
    }
    expect(zoomArgs.safeParse(['in']).success).toBe(true)
    expect(zoomArgs.safeParse(['200%']).success).toBe(false)
  })
})

describe('page menu: find and print', () => {
  const plain: ContextMenuInput = {
    isEditable: false,
    selectionText: '',
    linkURL: '',
    srcURL: '',
    mediaType: 'none',
    misspelledWord: '',
    dictionarySuggestions: [],
    editFlags: { canCut: false, canCopy: false, canPaste: false, canSelectAll: false }
  }
  const base = {
    canGoBack: false,
    canGoForward: false,
    goBack: vi.fn(),
    goForward: vi.fn(),
    reload: vi.fn(),
    copyText: vi.fn(),
    saveImage: vi.fn()
  }

  it('offers "Sayfada bul" and "Yazdır" on a web page', () => {
    const findInPage = vi.fn()
    const print = vi.fn()
    const items = buildContextMenu(plain, { ...base, findInPage, print })
    const find = items.find((item) => item.label === 'Sayfada bul… (Ctrl+F)')
    const printItem = items.find((item) => item.label === 'Yazdır… (Ctrl+P)')
    ;(find?.click as (() => void) | undefined)?.()
    ;(printItem?.click as (() => void) | undefined)?.()
    expect(findInPage).toHaveBeenCalledTimes(1)
    expect(print).toHaveBeenCalledTimes(1)
  })

  it('leaves them out where they make no sense (the browser’s own menu)', () => {
    const labels = buildContextMenu(plain, base).map((item) => item.label)
    expect(labels).not.toContain('Sayfada bul… (Ctrl+F)')
    expect(labels).not.toContain('Yazdır… (Ctrl+P)')
  })
})
