import { describe, expect, it } from 'vitest'
import { MAX_ADDRESS_INPUT_LENGTH, MAX_TAB_INDEX } from '../../src/shared/ipc'
import {
  booleanArgs,
  moveTabArgs,
  navigateArgs,
  noArgs,
  tabIdArgs
} from '../../src/main/ipc/schemas'
import { isTrustedSender, type SenderInfo } from '../../src/main/ipc/sender'

const UI_ORIGIN = 'app://ui'
const trusted = new Set([7])
const uiSender: SenderInfo = {
  webContentsId: 7,
  frameUrl: 'app://ui/index.html',
  isMainFrame: true
}

describe('isTrustedSender', () => {
  it('accepts the registered UI view top frame on the UI origin', () => {
    expect(isTrustedSender(uiSender, trusted, UI_ORIGIN)).toBe(true)
  })

  it('accepts the dev server origin in development', () => {
    expect(
      isTrustedSender(
        { ...uiSender, frameUrl: 'http://localhost:5173/' },
        trusted,
        'http://localhost:5173'
      )
    ).toBe(true)
  })

  it('rejects a website (unregistered web contents)', () => {
    expect(
      isTrustedSender(
        { webContentsId: 12, frameUrl: 'https://evil.example/', isMainFrame: true },
        trusted,
        UI_ORIGIN
      )
    ).toBe(false)
  })

  it('rejects an iframe inside the UI view', () => {
    expect(isTrustedSender({ ...uiSender, isMainFrame: false }, trusted, UI_ORIGIN)).toBe(false)
  })

  it('rejects the UI view after it navigated to another origin', () => {
    expect(
      isTrustedSender({ ...uiSender, frameUrl: 'https://evil.example/' }, trusted, UI_ORIGIN)
    ).toBe(false)
  })

  it('rejects unknown senders and destroyed frames', () => {
    expect(isTrustedSender({ ...uiSender, webContentsId: null }, trusted, UI_ORIGIN)).toBe(false)
    expect(isTrustedSender({ ...uiSender, frameUrl: null }, trusted, UI_ORIGIN)).toBe(false)
  })
})

describe('IPC argument schemas', () => {
  it('accepts a normal address', () => {
    expect(navigateArgs.safeParse(['example.com']).success).toBe(true)
    expect(navigateArgs.safeParse(['kedi resimleri']).success).toBe(true)
  })

  it.each([
    ['no arguments', []],
    ['too many arguments', ['a', 'b']],
    ['a number', [42]],
    ['an object', [{ url: 'https://x.com' }]],
    ['an empty string', ['']],
    ['only spaces', ['   ']],
    ['control characters', ['https://x.com/\nSet-Cookie: a=b']],
    ['a NUL byte', ['x\u0000y']],
    ['an overly long string', ['a'.repeat(MAX_ADDRESS_INPUT_LENGTH + 1)]]
  ])('rejects navigate with %s', (_label, args) => {
    expect(navigateArgs.safeParse(args).success).toBe(false)
  })

  it('accepts no-argument calls and rejects extra arguments', () => {
    expect(noArgs.safeParse([]).success).toBe(true)
    expect(noArgs.safeParse(['unexpected']).success).toBe(false)
  })

  it('accepts a tab id', () => {
    expect(tabIdArgs.safeParse([1]).success).toBe(true)
    expect(tabIdArgs.safeParse([123456]).success).toBe(true)
  })

  it.each([
    ['no arguments', []],
    ['zero', [0]],
    ['a negative id', [-1]],
    ['a fraction', [1.5]],
    ['a string', ['1']],
    ['NaN', [Number.NaN]],
    ['Infinity', [Number.POSITIVE_INFINITY]],
    ['an unsafe integer', [Number.MAX_SAFE_INTEGER + 1]],
    ['too many arguments', [1, 2]]
  ])('rejects a tab id that is %s', (_label, args) => {
    expect(tabIdArgs.safeParse(args).success).toBe(false)
  })

  it('accepts only a single boolean for switches', () => {
    expect(booleanArgs.safeParse([true]).success).toBe(true)
    expect(booleanArgs.safeParse([false]).success).toBe(true)
    for (const bad of [[], ['true'], [1], [null], [true, true]]) {
      expect(booleanArgs.safeParse(bad).success).toBe(false)
    }
  })

  it('accepts a tab move and rejects bad positions', () => {
    expect(moveTabArgs.safeParse([3, 0]).success).toBe(true)
    expect(moveTabArgs.safeParse([3, MAX_TAB_INDEX]).success).toBe(true)
    expect(moveTabArgs.safeParse([3, -1]).success).toBe(false)
    expect(moveTabArgs.safeParse([3, MAX_TAB_INDEX + 1]).success).toBe(false)
    expect(moveTabArgs.safeParse([3, 1.5]).success).toBe(false)
    expect(moveTabArgs.safeParse([3]).success).toBe(false)
  })
})
