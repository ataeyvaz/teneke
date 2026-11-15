import { describe, expect, it } from 'vitest'
import { shortcutOf, tabDigitOf, type ShortcutInput } from '../../src/main/app/shortcuts'
import { completeWithCom } from '../../src/renderer/src/lib/address'

function press(key: string, mods: Partial<ShortcutInput> = {}): ReturnType<typeof shortcutOf> {
  return shortcutOf({
    type: 'keyDown',
    key,
    control: false,
    alt: false,
    shift: false,
    meta: false,
    ...mods
  })
}

describe('shortcutOf', () => {
  it.each([
    ['F5', {}, 'reload'],
    ['r', { control: true }, 'reload'],
    ['R', { control: true, shift: true }, 'reloadIgnoringCache'],
    ['F5', { control: true }, 'reloadIgnoringCache'],
    ['ArrowLeft', { alt: true }, 'back'],
    ['ArrowRight', { alt: true }, 'forward'],
    ['l', { control: true }, 'focusAddress'],
    ['L', { control: true }, 'focusAddress'],
    ['d', { alt: true }, 'focusAddress'],
    ['F6', {}, 'focusAddress'],
    ['Escape', {}, 'stop'],
    ['t', { control: true }, 'newTab'],
    ['w', { control: true }, 'closeTab'],
    ['F4', { control: true }, 'closeTab'],
    ['T', { control: true, shift: true }, 'reopenClosedTab'],
    ['Tab', { control: true }, 'nextTab'],
    ['PageDown', { control: true }, 'nextTab'],
    ['Tab', { control: true, shift: true }, 'previousTab'],
    ['PageUp', { control: true }, 'previousTab'],
    ['1', { control: true }, 'selectTab1'],
    ['8', { control: true }, 'selectTab8'],
    ['9', { control: true }, 'selectTab9']
  ] as const)('%s with %j -> %s', (key, mods, action) => {
    expect(press(key, mods)).toBe(action)
  })

  it.each([
    ['a', {}],
    ['r', {}],
    ['ArrowLeft', {}],
    ['ArrowLeft', { alt: true, control: true }],
    ['l', { control: true, shift: true }],
    ['F5', { alt: true }],
    ['r', { control: true, meta: true }],
    ['Escape', { shift: true }],
    ['t', {}],
    ['Tab', {}],
    ['Tab', { shift: true }],
    ['w', { control: true, shift: true }],
    // Ctrl+0 resets the zoom (since 2026-11-15); with Alt it is nothing.
    ['0', { control: true, alt: true }],
    ['1', { control: true, alt: true }],
    ['t', { alt: true }]
  ] as const)('ignores %s with %j', (key, mods) => {
    expect(press(key, mods)).toBeNull()
  })

  it.each([
    ['f', { control: true }, 'find'],
    ['p', { control: true }, 'print'],
    ['+', { control: true }, 'zoomIn'],
    // Turkish keyboards: "+" is Shift+4.
    ['+', { control: true, shift: true }, 'zoomIn'],
    ['=', { control: true }, 'zoomIn'],
    ['-', { control: true }, 'zoomOut'],
    ['0', { control: true }, 'zoomReset']
  ] as const)('%s with %j: %s', (key, mods, action) => {
    expect(press(key, mods)).toBe(action)
  })

  it('reads the digit of tab-number shortcuts', () => {
    expect(tabDigitOf('selectTab3')).toBe(3)
    expect(tabDigitOf('newTab')).toBeNull()
  })

  it('ignores key releases', () => {
    expect(press('F5', { type: 'keyUp' })).toBeNull()
  })
})

describe('completeWithCom', () => {
  it.each([
    ['google', 'www.google.com'],
    ['  youtube ', 'www.youtube.com'],
    ['türkiye', 'www.türkiye.com'],
    ['my-site', 'www.my-site.com']
  ])('completes %j', (input, expected) => {
    expect(completeWithCom(input)).toBe(expected)
  })

  it.each([
    ['github.com', 'github.com'],
    ['https://a.com', 'https://a.com'],
    ['hava durumu', 'hava durumu'],
    ['localhost:3000', 'localhost:3000'],
    ['a/b', 'a/b'],
    ['', '']
  ])('leaves %j alone', (input, expected) => {
    expect(completeWithCom(input)).toBe(expected)
  })
})

describe('hidden tabs shortcut', () => {
  it('Ctrl+Shift+H opens the hidden tabs; Ctrl+H stays the history', () => {
    const at = (shift: boolean): ReturnType<typeof shortcutOf> =>
      shortcutOf({
        type: 'keyDown',
        key: shift ? 'H' : 'h',
        control: true,
        alt: false,
        shift,
        meta: false
      })
    expect(at(true)).toBe('hiddenTabs')
    expect(at(false)).toBe('history')
  })
})
