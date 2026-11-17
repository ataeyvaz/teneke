/**
 * Cookie banners (owner request 2026-11-17): answered "reject" / "only
 * necessary" by themselves. Only a reject button is ever pressed — never
 * "accept"; a banner without one is left as it is (many Turkish KVKK banners
 * only have "Kabul et").
 *
 * The few lines below run in the page in their own isolated world
 * (Chromium keeps it apart from the page's scripts; it has no extra powers);
 * banners inside a consent provider's frame are clicked in that frame. The
 * answer is untrusted and only used for the log.
 */
import type { WebContents, WebFrameMain } from 'electron'

/** Ad blocker 1_000_001 ... passwords 1_000_006. */
export const COOKIE_WORLD_ID = 1_000_007

/** Banners are often drawn late: looked for again after these delays (ms). */
export const RETRY_DELAYS_MS = [1500, 4000] as const

/** Reject buttons of the common consent providers. */
const KNOWN_REJECT_SELECTORS = [
  '#onetrust-reject-all-handler', // OneTrust
  '#CybotCookiebotDialogBodyButtonDecline', // Cookiebot
  '#CybotCookiebotDialogBodyLevelButtonLevelOptinDeclineAll',
  '#didomi-notice-disagree-button', // Didomi
  '.cky-btn-reject', // CookieYes
  '.cmplz-btn.cmplz-deny', // Complianz
  '.osano-cm-denyAll', // Osano
  '.iubenda-cs-reject-btn', // iubenda
  '[data-tid="banner-decline"]', // Termly
  '#axeptio_btn_dismiss', // Axeptio
  '.cm-btn-decline', // Klaro
  'button[data-testid="uc-deny-all-button"]', // Usercentrics
  '#truste-consent-required', // TrustArc
  '.fc-cta-do-not-consent' // Google Funding Choices
]

/** Button texts that mean "reject" (exact, lower-cased the Turkish way). */
export const REJECT_TEXTS = [
  'tümünü reddet',
  'hepsini reddet',
  'reddet',
  'kabul etme',
  'kabul etmiyorum',
  'kabul etmeden devam et',
  'yalnızca gerekli',
  'yalnızca gerekli çerezler',
  'sadece gerekli',
  'sadece gerekli çerezler',
  'yalnızca zorunlu',
  'yalnızca zorunlu çerezler',
  'sadece zorunlu',
  'sadece zorunlu çerezler',
  'zorunlu çerezler dışındakileri reddet',
  'reject',
  'reject all',
  'reject all cookies',
  'decline',
  'decline all',
  'deny',
  'deny all',
  'refuse',
  'refuse all',
  'do not accept',
  'i do not accept',
  'do not consent',
  'continue without accepting',
  'only necessary',
  'only necessary cookies',
  'necessary only',
  'necessary cookies only',
  'only essential',
  'only essential cookies',
  'essential only',
  'use necessary cookies only',
  'alle ablehnen',
  'ablehnen',
  'tout refuser',
  'refuser',
  'rechazar todo',
  'rechazar',
  'rifiuta tutto',
  'rifiuta'
]

/** Containers that are about cookies: by id, class or aria-label ... */
const BANNER_HINT = 'cookie|consent|gdpr|kvkk|çerez|cerez|cmp'
/** ... or a dialog whose text speaks of cookies ("Reddet" elsewhere is not ours to press). */
const COOKIE_WORD = 'cookie|çerez|cerez'

/**
 * Finds a visible reject button (known providers first, then a button whose
 * whole text is a reject phrase inside a cookie banner) and clicks it.
 * Returns what it clicked, or null.
 */
export const REJECT_SCRIPT = `(() => {
  const known = ${JSON.stringify(KNOWN_REJECT_SELECTORS)}
  const texts = new Set(${JSON.stringify(REJECT_TEXTS)})
  const hint = new RegExp(${JSON.stringify(BANNER_HINT)}, 'i')
  const cookieWord = new RegExp(${JSON.stringify(COOKIE_WORD)}, 'i')
  const visible = (el) => {
    const r = el.getBoundingClientRect()
    if (r.width < 2 || r.height < 2) return false
    const s = getComputedStyle(el)
    return s.visibility !== 'hidden' && s.display !== 'none' && Number(s.opacity) > 0.05
  }
  const roots = [document]
  // Open shadow roots (Usercentrics and others draw their banner in one).
  for (const host of document.querySelectorAll('*')) if (host.shadowRoot) roots.push(host.shadowRoot)
  for (const root of roots) {
    for (const selector of known) {
      const el = root.querySelector(selector)
      if (el && visible(el)) { el.click(); return selector }
    }
  }
  const aboutCookies = (el) => {
    for (let node = el, depth = 0; node && depth < 12; node = node.parentElement || (node.getRootNode && node.getRootNode().host), depth++) {
      const label = (node.id || '') + ' ' + (typeof node.className === 'string' ? node.className : '') + ' ' + ((node.getAttribute && node.getAttribute('aria-label')) || '')
      if (hint.test(label)) return true
      if (node.getAttribute && (node.getAttribute('role') === 'dialog' || node.getAttribute('aria-modal') === 'true') && cookieWord.test((node.textContent || '').slice(0, 3000))) return true
    }
    return false
  }
  for (const root of roots) {
    const buttons = root.querySelectorAll('button, [role="button"], a, input[type="button"], input[type="submit"]')
    for (const el of buttons) {
      const text = ((el.value !== undefined && el.tagName === 'INPUT' ? el.value : el.textContent) || '')
        .replace(/\\s+/g, ' ').trim().toLocaleLowerCase('tr')
      if (!texts.has(text) || !visible(el) || !aboutCookies(el)) continue
      el.click()
      return 'text:' + text
    }
  }
  return null
})()`

/** Frames of consent providers whose banner lives in its own frame (Sourcepoint and others). */
export function isConsentFrame(frameUrl: string): boolean {
  try {
    const host = new URL(frameUrl).hostname
    return /(^|\.)(privacy-mgmt\.com|consentmanager\.net|cookielaw\.org|trustarc\.com|cmp\.[a-z0-9-]+\.[a-z]+)$/.test(
      host
    )
  } catch {
    return false
  }
}

type BannerContents = Pick<
  WebContents,
  'id' | 'isDestroyed' | 'getURL' | 'executeJavaScriptInIsolatedWorld' | 'on'
> & { mainFrame: Pick<WebFrameMain, 'framesInSubtree'> }

/** Rejects cookie banners on the pages of a web contents. */
export class CookieBanners {
  /** Web contents whose current page already had its banner answered (until it navigates). */
  private readonly done = new Set<number>()

  constructor(private readonly isEnabled: (pageUrl: string) => boolean) {}

  attach(contents: BannerContents): void {
    const id = contents.id
    contents.on('did-navigate', () => {
      this.done.delete(id)
    })
    const look = (): void => {
      void this.reject(contents)
    }
    contents.on('dom-ready', look)
    contents.on('did-finish-load', () => {
      look()
      for (const delay of RETRY_DELAYS_MS) setTimeout(look, delay)
    })
    contents.on('destroyed', () => {
      this.done.delete(id)
    })
  }

  private async reject(contents: BannerContents): Promise<void> {
    if (contents.isDestroyed()) return
    const pageUrl = contents.getURL()
    if (this.done.has(contents.id) || !this.isEnabled(pageUrl)) return
    try {
      let clicked: unknown = await contents.executeJavaScriptInIsolatedWorld(COOKIE_WORLD_ID, [
        { code: REJECT_SCRIPT }
      ])
      if (typeof clicked !== 'string') {
        for (const frame of contents.mainFrame.framesInSubtree) {
          if (!isConsentFrame(frame.url)) continue
          clicked = await frame.executeJavaScript(REJECT_SCRIPT)
          if (typeof clicked === 'string') break
        }
      }
      if (typeof clicked === 'string' && !contents.isDestroyed()) {
        this.done.add(contents.id)
        console.info('[cookies] Banner rejected:', clicked.slice(0, 80))
      }
    } catch {
      // The page went away, or a frame closed while looked at: nothing to do.
    }
  }
}
