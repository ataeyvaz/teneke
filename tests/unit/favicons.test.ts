import { describe, expect, it, vi } from 'vitest'
import {
  FaviconLoader,
  faviconCandidates,
  inlineImageBytes,
  isIconDataUrl,
  MAX_CACHED_ICONS,
  MAX_CANDIDATES,
  MAX_ICON_BYTES,
  type FaviconDeps,
  type IconDecoder
} from '../../src/main/tabs/favicons'
import { isIconDataUrl as uiIsIconDataUrl } from '../../src/renderer/src/lib/display'

const PNG = 'data:image/png;base64,iVBORw0KGgo='

describe('faviconCandidates', () => {
  it('http(s) and inline images only, without repeats, at most a few', () => {
    expect(
      faviconCandidates([
        'https://a.com/favicon.ico',
        'file:///C:/secret.png',
        'javascript:alert(1)',
        'chrome://favicon/x',
        'https://a.com/favicon.ico',
        'data:image/svg+xml,<svg/>',
        'data:text/html,<b>',
        'not a url'
      ])
    ).toEqual(['https://a.com/favicon.ico', 'data:image/svg+xml,<svg/>'])
    const many = Array.from({ length: 10 }, (_, i) => `https://a.com/${String(i)}.png`)
    expect(faviconCandidates(many)).toHaveLength(MAX_CANDIDATES)
    expect(faviconCandidates([`data:image/png;base64,${'A'.repeat(MAX_ICON_BYTES * 2)}`])).toEqual(
      []
    )
  })

  it('inline images: base64 only, within the size limit', () => {
    expect(inlineImageBytes('data:image/x-icon;base64,AAEC')).toEqual(new Uint8Array([0, 1, 2]))
    expect(inlineImageBytes('data:image/svg+xml,<svg/>')).toBeNull()
    expect(inlineImageBytes('data:image/png;base64,')).toBeNull()
    expect(inlineImageBytes('data:text/html;base64,AAEC')).toBeNull()
  })
})

describe('isIconDataUrl', () => {
  it('only a PNG data: address', () => {
    for (const check of [isIconDataUrl, uiIsIconDataUrl]) {
      expect(check(PNG)).toBe(true)
      expect(check('data:image/svg+xml;base64,PHN2Zz4=')).toBe(false)
      expect(check('https://a.com/x.png')).toBe(false)
      expect(check('data:image/png;base64,abc"onerror=x')).toBe(false)
    }
    expect(isIconDataUrl(null)).toBe(false)
    expect(isIconDataUrl({ toString: () => PNG })).toBe(false)
  })
})

function response(body: Uint8Array | string, init: ResponseInit = {}): Response {
  return new Response(body, init)
}

function setup(fetch?: FaviconDeps['fetch']) {
  const deps: FaviconDeps = {
    fetch: vi.fn<FaviconDeps['fetch']>(
      fetch ?? (() => Promise.resolve(response(new Uint8Array([1, 2]))))
    )
  }
  const decode = vi.fn<IconDecoder>(() => Promise.resolve(PNG))
  return { icons: new FaviconLoader(deps), fetch: deps.fetch, decode }
}

describe('FaviconLoader', () => {
  it('the first icon that loads; one the page cannot decode is skipped', async () => {
    const { icons, fetch } = setup((url) =>
      Promise.resolve(response(new Uint8Array([url.endsWith('broken.png') ? 9 : 1])))
    )
    const decode: IconDecoder = (source) => Promise.resolve(source.bytes[0] === 9 ? null : PNG)
    expect(await icons.load(['https://a.com/broken.png', 'https://a.com/ok.png'], decode)).toBe(PNG)
    expect(fetch).toHaveBeenCalledTimes(2)
  })

  it('no icon for errors, empty or too large files, or a page answer that is no PNG', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const cases: [Response | Error, unknown][] = [
      [response('', { status: 404 }), PNG],
      [response(new Uint8Array(0)), PNG],
      [response(new Uint8Array(MAX_ICON_BYTES + 1)), PNG],
      [response('x', { headers: { 'content-length': String(MAX_ICON_BYTES + 1) } }), PNG],
      [new Error('offline'), PNG],
      [response(new Uint8Array([1])), 'data:image/svg+xml,<svg onload=x>'],
      [response(new Uint8Array([1])), { evil: true }]
    ]
    for (const [answer, decoded] of cases) {
      const { icons } = setup(() =>
        answer instanceof Error ? Promise.reject(answer) : Promise.resolve(answer)
      )
      expect(await icons.load(['https://a.com/i.png'], () => Promise.resolve(decoded))).toBeNull()
    }
  })

  it('inline images are decoded by the page without a request', async () => {
    const { icons, fetch, decode } = setup()
    expect(await icons.load(['data:image/x-icon;base64,AAEC'], decode)).toBe(PNG)
    expect(fetch).not.toHaveBeenCalled()
    expect(decode).toHaveBeenCalledWith({ bytes: new Uint8Array([0, 1, 2]) })
  })

  it('remembers icons and loads one address once at a time', async () => {
    const { icons, fetch, decode } = setup()
    const both = await Promise.all([
      icons.load(['https://a.com/i.png'], decode),
      icons.load(['https://a.com/i.png'], decode)
    ])
    expect(both).toEqual([PNG, PNG])
    await icons.load(['https://a.com/i.png'], decode)
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it(`keeps at most ${String(MAX_CACHED_ICONS)} icons`, async () => {
    const { icons, fetch, decode } = setup()
    for (let i = 0; i <= MAX_CACHED_ICONS; i++) {
      await icons.load([`https://a.com/${String(i)}.png`], decode)
    }
    await icons.load(['https://a.com/0.png'], decode)
    expect(fetch).toHaveBeenCalledTimes(MAX_CACHED_ICONS + 2)
  })
})
