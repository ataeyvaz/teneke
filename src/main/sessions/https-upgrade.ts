import type {
  OnBeforeRedirectListenerDetails,
  OnBeforeRequestListenerDetails,
  OnCompletedListenerDetails
} from 'electron'
import type { BeforeRequestDecision, RequestObserver } from './request-pipeline'

/**
 * "Yalnızca HTTPS" (HTTPS-only mode): page loads over plain http:// are
 * upgraded to https://. If the site has no working HTTPS (connection fails,
 * certificate problem, or it redirects back to http), the tab shows a warning
 * and the user may choose to continue over HTTP; that host is then allowed
 * over HTTP until the browser closes.
 *
 * Not upgraded (like Chrome's HTTPS-Upgrades): addresses with an explicit port,
 * IP addresses, single-word names ("router") and local-network suffixes;
 * these are usually devices at home or at work that have no certificate.
 */

const LOCAL_SUFFIXES = [
  '.local',
  '.localhost',
  '.test',
  '.internal',
  '.lan',
  '.home.arpa',
  '.invalid',
  '.example'
]

/** IP addresses and local names are never upgraded. */
export function isLocalHost(hostname: string): boolean {
  const host = hostname.toLowerCase()
  if (host === 'localhost' || !host.includes('.')) return true
  if (host.startsWith('[') || /^\d{1,3}(?:\.\d{1,3}){3}$/.test(host)) return true
  return LOCAL_SUFFIXES.some((suffix) => host.endsWith(suffix))
}

/** The https:// address to load instead of `raw`, or null when it stays as it is. */
export function upgradeTarget(raw: string, allowedHosts: ReadonlySet<string>): string | null {
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    return null
  }
  if (url.protocol !== 'http:' || url.port !== '') return null
  if (isLocalHost(url.hostname) || allowedHosts.has(url.hostname)) return null
  url.protocol = 'https:'
  return url.href
}

function hostOf(raw: string): string | null {
  try {
    return new URL(raw).hostname
  } catch {
    return null
  }
}

interface PendingUpgrade {
  host: string
  /** The original http:// address (offered as "continue over HTTP"). */
  httpUrl: string
  /** The https:// page redirected back to http:// (it does not want HTTPS). */
  downgraded: boolean
}

export class HttpsUpgrader {
  /** Hosts the user chose to open over HTTP (this run only, never stored). */
  private readonly allowedHosts = new Set<string>()
  /** The main-frame upgrade in progress, per tab (webContents id). */
  private readonly pending = new Map<number, PendingUpgrade>()

  constructor(private readonly isEnabled: () => boolean) {}

  /** onBeforeRequest rule (see RequestPipeline). */
  readonly rule = (details: OnBeforeRequestListenerDetails): BeforeRequestDecision | null => {
    if (details.resourceType !== 'mainFrame' || details.webContentsId === undefined) return null
    if (!this.isEnabled()) return null
    const host = hostOf(details.url)
    if (host === null) return null
    const pending = this.pending.get(details.webContentsId)
    // https -> http redirect loop: stop it and show the warning instead.
    if (pending?.downgraded && pending.host === host && details.url.startsWith('http:')) {
      return { cancel: true }
    }
    const target = upgradeTarget(details.url, this.allowedHosts)
    if (target === null) return null
    this.pending.set(details.webContentsId, { host, httpUrl: details.url, downgraded: false })
    return { redirectURL: target }
  }

  /** Watches the upgraded loads: success clears them, a redirect to http marks them. */
  readonly observer: RequestObserver = {
    onBeforeRedirect: (details: OnBeforeRedirectListenerDetails) => {
      const pending = this.pendingFor(details)
      if (!pending || !details.url.startsWith('https:')) return
      if (details.redirectURL.startsWith('http:') && hostOf(details.redirectURL) === pending.host) {
        pending.downgraded = true
      }
    },
    onCompleted: (details: OnCompletedListenerDetails) => {
      const pending = this.pendingFor(details)
      if (pending && details.url.startsWith('https:') && hostOf(details.url) === pending.host) {
        this.pending.delete(details.webContentsId ?? -1)
      }
    }
  }

  /**
   * After a failed page load: the http:// address to offer when the failure
   * belongs to an HTTPS upgrade of that tab, otherwise null.
   */
  fallbackFor(webContentsId: number, failedUrl: string): string | null {
    const pending = this.pending.get(webContentsId)
    if (!pending || hostOf(failedUrl) !== pending.host) return null
    return pending.httpUrl
  }

  /** The user chose "continue over HTTP" for this address' site. */
  allowHttp(webContentsId: number, httpUrl: string): void {
    const host = hostOf(httpUrl)
    if (host !== null) this.allowedHosts.add(host)
    this.pending.delete(webContentsId)
  }

  /** A tab closed. */
  forget(webContentsId: number): void {
    this.pending.delete(webContentsId)
  }

  private pendingFor(details: {
    resourceType: string
    webContentsId?: number
  }): PendingUpgrade | undefined {
    if (details.resourceType !== 'mainFrame' || details.webContentsId === undefined)
      return undefined
    return this.pending.get(details.webContentsId)
  }
}
