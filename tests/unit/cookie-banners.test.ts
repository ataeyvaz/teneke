import { describe, expect, it, vi } from 'vitest'
import {
  CookieBanners,
  REJECT_SCRIPT,
  REJECT_TEXTS,
  isConsentFrame
} from '../../src/main/blocker/cookie-banners'

describe('cookie banner rules', () => {
  it('no "accept" text is ever a reject text', () => {
    for (const text of REJECT_TEXTS) {
      expect(text).not.toMatch(/kabul et$|^accept|agree|allow|onayla|izin ver/)
    }
    expect(REJECT_SCRIPT).not.toMatch(/accept-btn|acceptAll|allow-all/i)
  })

  it('consent provider frames', () => {
    expect(isConsentFrame('https://cdn.privacy-mgmt.com/index.html')).toBe(true)
    expect(isConsentFrame('https://cmp.example.com/x')).toBe(true)
    expect(isConsentFrame('https://www.youtube.com/embed/x')).toBe(false)
    expect(isConsentFrame('not a url')).toBe(false)
  })
})

type Handler = () => void
function fakeContents(answer: unknown) {
  const handlers = new Map<string, Handler[]>()
  const contents = {
    id: 1,
    isDestroyed: () => false,
    getURL: () => 'https://a.com/',
    executeJavaScriptInIsolatedWorld: vi.fn(() => Promise.resolve(answer)),
    mainFrame: { framesInSubtree: [] },
    on: (event: string, handler: Handler) => {
      handlers.set(event, [...(handlers.get(event) ?? []), handler])
      return contents
    },
    emit: (event: string) => {
      for (const handler of handlers.get(event) ?? []) handler()
    }
  }
  return contents
}
const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0))

describe('CookieBanners', () => {
  it('answers once per page; again after a navigation', async () => {
    const contents = fakeContents('#onetrust-reject-all-handler')
    new CookieBanners(() => true).attach(contents as never)
    contents.emit('dom-ready')
    await flush()
    contents.emit('dom-ready')
    await flush()
    expect(contents.executeJavaScriptInIsolatedWorld).toHaveBeenCalledOnce()
    contents.emit('did-navigate')
    contents.emit('dom-ready')
    await flush()
    expect(contents.executeJavaScriptInIsolatedWorld).toHaveBeenCalledTimes(2)
  })

  it('does nothing when switched off for the page', async () => {
    const contents = fakeContents(null)
    new CookieBanners(() => false).attach(contents as never)
    contents.emit('dom-ready')
    await flush()
    expect(contents.executeJavaScriptInIsolatedWorld).not.toHaveBeenCalled()
  })
})
