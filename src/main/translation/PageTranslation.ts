import {
  pairOf,
  type TabTranslation,
  type TranslationLanguage,
  type TranslationPair
} from '@shared/translation'
import { detectLanguage } from './detect-language'
import {
  applyScript,
  collectScript,
  DETECT_SCRIPT,
  MAX_PAGE_CHARS,
  MAX_PAGE_ITEMS,
  RESTORE_SCRIPT,
  TRANSLATION_WORLD_ID
} from './page-scripts'

/** The parts of a WebContents page translation uses. */
export interface TranslatableContents {
  readonly id: number
  getURL(): string
  isDestroyed(): boolean
  executeJavaScriptInIsolatedWorld(worldId: number, scripts: { code: string }[]): Promise<unknown>
}

export interface PageTranslator {
  translate(pair: TranslationPair, texts: readonly string[], html: boolean): Promise<string[]>
  /** True when the pair's models still have to be downloaded. */
  needsDownload(pair: TranslationPair): Promise<boolean>
}

/** One engine call: small enough to show progress, big enough to be quick. */
const BATCH_ITEMS = 40
const BATCH_CHARS = 6000

/** Splits texts into engine calls, keeping order. */
export function batchesOf(texts: readonly string[]): { start: number; texts: string[] }[] {
  const batches: { start: number; texts: string[] }[] = []
  let current: string[] = []
  let start = 0
  let chars = 0
  texts.forEach((text, index) => {
    if (
      current.length > 0 &&
      (current.length >= BATCH_ITEMS || chars + text.length > BATCH_CHARS)
    ) {
      batches.push({ start, texts: current })
      current = []
      chars = 0
      start = index
    }
    current.push(text)
    chars += text.length
  })
  if (current.length > 0) batches.push({ start, texts: current })
  return batches
}

/** Collected page texts, checked: strings only, within the page limits. */
export function pageTextsOf(raw: unknown): string[] | null {
  if (!Array.isArray(raw) || raw.length > MAX_PAGE_ITEMS) return null
  let chars = 0
  const texts: string[] = []
  for (const value of raw) {
    // A single text bigger than one engine call is cut (rare: a giant paragraph).
    if (typeof value !== 'string') return null
    const text = value.slice(0, BATCH_CHARS)
    chars += text.length
    if (chars > MAX_PAGE_CHARS) return null
    texts.push(text)
  }
  return texts
}

function hintsOf(raw: unknown): { lang: string; text: string } {
  if (typeof raw !== 'object' || raw === null) return { lang: '', text: '' }
  const { lang, text } = raw as { lang?: unknown; text?: unknown }
  return {
    lang: typeof lang === 'string' ? lang.slice(0, 35) : '',
    text: typeof text === 'string' ? text.slice(0, 4000) : ''
  }
}

const isWebPage = (url: string): boolean => /^https?:\/\//i.test(url)

interface PageState {
  translation: TabTranslation | null
  /** Bumped by every navigation and restore: stale work stops. */
  generation: number
}

/**
 * Page translation for website tabs: detects the language when a page has
 * loaded, translates on request (visible part first, batch by batch) and
 * puts the original back.
 */
export class PageTranslation {
  private readonly pages = new Map<number, PageState>()

  constructor(
    private readonly translator: PageTranslator,
    private readonly target: () => TranslationLanguage
  ) {}

  /** Current offer for a tab's page. */
  stateOf(contents: TranslatableContents): TabTranslation | null {
    return this.pages.get(contents.id)?.translation ?? null
  }

  /** A new main-frame document: the old offer and work are gone. */
  pageChanged(contents: TranslatableContents): void {
    const page = this.page(contents)
    page.generation++
    page.translation = null
  }

  forget(contents: { id: number }): void {
    this.pages.delete(contents.id)
  }

  /** The page finished loading: work out what to offer. */
  async detect(contents: TranslatableContents): Promise<void> {
    const page = this.page(contents)
    const generation = page.generation
    if (!isWebPage(contents.getURL())) return
    const hints = hintsOf(
      await contents.executeJavaScriptInIsolatedWorld(TRANSLATION_WORLD_ID, [
        { code: DETECT_SCRIPT }
      ])
    )
    if (page.generation !== generation || contents.isDestroyed()) return
    const language = detectLanguage(hints.lang, hints.text)
    const target = this.target()
    page.translation =
      language === null || language === target ? null : { language, target, status: 'idle' }
  }

  /** "Çevir": translates the page in place. Calls `changed` on every status change. */
  async translate(contents: TranslatableContents, changed: () => void): Promise<boolean> {
    const page = this.page(contents)
    const offer = page.translation
    if (offer === null || offer.language === 'other') return false
    if (offer.status !== 'idle' && offer.status !== 'failed') return false
    const pair = pairOf(offer.language, offer.target)
    if (pair === null) return false
    const generation = ++page.generation
    const current = (): boolean => page.generation === generation && !contents.isDestroyed()
    const setStatus = (status: TabTranslation['status']): void => {
      page.translation = { ...offer, status }
      changed()
    }
    try {
      setStatus((await this.translator.needsDownload(pair)) ? 'downloading' : 'translating')
      const texts = pageTextsOf(
        await contents.executeJavaScriptInIsolatedWorld(TRANSLATION_WORLD_ID, [
          { code: collectScript(generation) }
        ])
      )
      if (texts === null) throw new Error('Unexpected page text')
      for (const batch of batchesOf(texts)) {
        if (!current()) return false
        const translated = await this.translator.translate(pair, batch.texts, true)
        if (!current()) return false
        if (page.translation?.status === 'downloading') setStatus('translating')
        await contents.executeJavaScriptInIsolatedWorld(TRANSLATION_WORLD_ID, [
          { code: applyScript(generation, batch.start, translated) }
        ])
      }
      if (!current()) return false
      setStatus('translated')
      return true
    } catch (error) {
      console.warn('[translation] Page translation failed:', error)
      if (current()) setStatus('failed')
      return false
    }
  }

  /** "Orijinali göster": puts the page's own text back. */
  async restore(contents: TranslatableContents, changed: () => void): Promise<boolean> {
    const page = this.page(contents)
    const offer = page.translation
    if (offer === null || offer.status === 'idle') return false
    page.generation++
    page.translation = { ...offer, status: 'idle' }
    changed()
    await contents.executeJavaScriptInIsolatedWorld(TRANSLATION_WORLD_ID, [
      { code: RESTORE_SCRIPT }
    ])
    return true
  }

  private page(contents: TranslatableContents): PageState {
    let page = this.pages.get(contents.id)
    if (!page) {
      page = { translation: null, generation: 0 }
      this.pages.set(contents.id, page)
    }
    return page
  }
}

/** Google Translate's page proxy for an address (other languages). */
export function googleTranslateUrl(pageUrl: string, target: TranslationLanguage): string | null {
  if (!isWebPage(pageUrl)) return null
  return `https://translate.google.com/translate?sl=auto&tl=${target}&u=${encodeURIComponent(pageUrl)}`
}
