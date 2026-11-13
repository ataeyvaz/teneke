import { describe, expect, it, vi } from 'vitest'
import type { TabTranslation } from '../../src/shared/translation'
import { detectLanguage } from '../../src/main/translation/detect-language'
import {
  batchesOf,
  googleTranslateUrl,
  PageTranslation,
  pageTextsOf,
  type PageTranslator,
  type TranslatableContents
} from '../../src/main/translation/PageTranslation'
import { MAX_PAGE_ITEMS, TRANSLATION_WORLD_ID } from '../../src/main/translation/page-scripts'
import { translateButtonView } from '../../src/renderer/src/lib/translation'

const ENGLISH =
  'This is the page that you can read in your own language, and it is easy to use for all of the people who visit it. The weather is good and the park is open for you.'
const TURKISH =
  'Bu sayfa bir test sayfasıdır ve için çok daha kolay bir şekilde ile okunur. Her gün bu sayfada yeni bir şey var ama çok değil, gibi olarak da.'

describe('detectLanguage', () => {
  it('reads English and Turkish from the text, even under a wrong lang attribute', () => {
    expect(detectLanguage('', ENGLISH)).toBe('en')
    expect(detectLanguage('tr', ENGLISH)).toBe('en')
    expect(detectLanguage('en-US', TURKISH)).toBe('tr')
  })

  it('falls back to the attribute; other languages become "other"', () => {
    const german = 'Dies ist eine Testseite. Das Wetter ist heute schön und der Park ist geöffnet.'
    expect(detectLanguage('de', german)).toBe('other')
    expect(detectLanguage('ja', '日本語のページ')).toBe('other')
    expect(detectLanguage('', german)).toBeNull()
    // Too little text to trust an "en" attribute.
    expect(detectLanguage('en', 'Login')).toBeNull()
    expect(detectLanguage('<script>', ENGLISH)).toBe('en')
    expect(detectLanguage('x'.repeat(30), 'hello')).toBeNull()
    // A "de" page full of English is not German.
    expect(detectLanguage('de', ENGLISH)).toBe('en')
  })
})

describe('page text handling', () => {
  it('batches keep order and stay small', () => {
    const texts = Array.from({ length: 95 }, (_, i) => `t${String(i)}`)
    const batches = batchesOf(texts)
    expect(batches.map((b) => b.start)).toEqual([0, 40, 80])
    expect(batches.flatMap((b) => b.texts)).toEqual(texts)
    const big = batchesOf(['a'.repeat(5000), 'b'.repeat(5000), 'c'])
    expect(big.map((b) => b.texts.length)).toEqual([1, 2])
    expect(batchesOf([])).toEqual([])
  })

  it('page answers are checked as untrusted data', () => {
    expect(pageTextsOf(['a', 'b'])).toEqual(['a', 'b'])
    expect(pageTextsOf('a')).toBeNull()
    expect(pageTextsOf(['a', 5])).toBeNull()
    expect(pageTextsOf(Array.from({ length: MAX_PAGE_ITEMS + 1 }, () => 'a'))).toBeNull()
    expect(pageTextsOf(['x'.repeat(10_000)])?.[0]).toHaveLength(6000)
  })

  it('Google Translate only for web pages, address encoded', () => {
    expect(googleTranslateUrl('https://example.de/a?b=1&c=2', 'tr')).toBe(
      'https://translate.google.com/translate?sl=auto&tl=tr&u=https%3A%2F%2Fexample.de%2Fa%3Fb%3D1%26c%3D2'
    )
    expect(googleTranslateUrl('file:///C:/x.html', 'tr')).toBeNull()
    expect(googleTranslateUrl('about:blank', 'en')).toBeNull()
  })
})

/** A page whose isolated-world answers are scripted by the test. */
function fakePage(url = 'https://example.com/'): TranslatableContents & { scripts: string[] } {
  const scripts: string[] = []
  return {
    id: 1,
    scripts,
    getURL: () => url,
    isDestroyed: () => false,
    executeJavaScriptInIsolatedWorld: (world, [script]) => {
      expect(world).toBe(TRANSLATION_WORLD_ID)
      const code = script?.code ?? ''
      scripts.push(code)
      if (code.includes('document.documentElement.lang'))
        return Promise.resolve({ lang: 'en', text: ENGLISH })
      if (code.includes('__tenekeTranslation = {')) return Promise.resolve(['Hello', 'World'])
      return Promise.resolve(true)
    }
  }
}

function fakeTranslator(needsDownload = false): PageTranslator & { calls: string[][] } {
  const calls: string[][] = []
  return {
    calls,
    needsDownload: () => Promise.resolve(needsDownload),
    translate: (pair, texts) => {
      calls.push([...texts])
      return Promise.resolve(texts.map((text) => `[${pair}] ${text}`))
    }
  }
}

describe('PageTranslation', () => {
  it('detects, translates (download first time), and restores', async () => {
    const translator = fakeTranslator(true)
    const pages = new PageTranslation(translator, () => 'tr')
    const page = fakePage()
    await pages.detect(page)
    expect(pages.stateOf(page)).toEqual({ language: 'en', target: 'tr', status: 'idle' })

    const seen: TabTranslation['status'][] = []
    const changed = (): void => {
      const status = pages.stateOf(page)?.status
      if (status) seen.push(status)
    }
    expect(await pages.translate(page, changed)).toBe(true)
    expect(seen).toEqual(['downloading', 'translating', 'translated'])
    expect(translator.calls).toEqual([['Hello', 'World']])
    expect(page.scripts.at(-1)).toContain('"texts":["[en-tr] Hello","[en-tr] World"]')
    // Already translated: a second "translate" does nothing.
    expect(await pages.translate(page, changed)).toBe(false)

    expect(await pages.restore(page, changed)).toBe(true)
    expect(pages.stateOf(page)?.status).toBe('idle')
    expect(page.scripts.at(-1)).toContain('replaceChildren(...children)')
  })

  it('no offer for the target language, non-web pages, or after navigating', async () => {
    const pages = new PageTranslation(fakeTranslator(), () => 'en')
    const page = fakePage()
    await pages.detect(page)
    expect(pages.stateOf(page)).toBeNull()

    const local = fakePage('file:///C:/a.html')
    await new PageTranslation(fakeTranslator(), () => 'tr').detect(local)
    expect(local.scripts).toEqual([])

    const tr = new PageTranslation(fakeTranslator(), () => 'tr')
    await tr.detect(page)
    expect(tr.stateOf(page)).not.toBeNull()
    tr.pageChanged(page)
    expect(tr.stateOf(page)).toBeNull()
  })

  it('a navigation during translation stops it quietly', async () => {
    const translator = fakeTranslator()
    const pages = new PageTranslation(translator, () => 'tr')
    const page = fakePage()
    await pages.detect(page)
    translator.translate = vi.fn(() => {
      pages.pageChanged(page)
      return Promise.resolve(['x', 'y'])
    })
    expect(await pages.translate(page, () => undefined)).toBe(false)
    expect(page.scripts.some((code) => code.includes('"texts":["x","y"]'))).toBe(false)
    expect(pages.stateOf(page)).toBeNull()
  })

  it('a failure shows "failed" and can be tried again', async () => {
    const translator = fakeTranslator()
    const pages = new PageTranslation(translator, () => 'tr')
    const page = fakePage()
    await pages.detect(page)
    const working = translator.translate.bind(translator)
    translator.translate = () => Promise.reject(new Error('offline'))
    expect(await pages.translate(page, () => undefined)).toBe(false)
    expect(pages.stateOf(page)?.status).toBe('failed')
    translator.translate = working
    expect(await pages.translate(page, () => undefined)).toBe(true)
  })
})

describe('translate button', () => {
  const offer = (changes: Partial<TabTranslation>): TabTranslation => ({
    language: 'en',
    target: 'tr',
    status: 'idle',
    ...changes
  })

  it('shows what will happen next', () => {
    expect(translateButtonView(offer({}))).toMatchObject({ text: 'Çevir', action: 'translate' })
    expect(translateButtonView(offer({ status: 'downloading' }))).toMatchObject({
      action: null,
      busy: true
    })
    expect(translateButtonView(offer({ status: 'translated' }))).toMatchObject({
      text: 'Orijinali göster',
      action: 'restore'
    })
    expect(translateButtonView(offer({ status: 'failed' })).action).toBe('translate')
    const google = translateButtonView(offer({ language: 'other' }))
    expect(google).toMatchObject({ text: 'Google ile çevir', action: 'google' })
    expect(google.title).toMatch(/Google üzerinden/)
  })
})
