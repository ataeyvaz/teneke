import type {
  OnBeforeRedirectListenerDetails,
  OnBeforeRequestListenerDetails,
  OnCompletedListenerDetails,
  OnErrorOccurredListenerDetails,
  OnHeadersReceivedListenerDetails,
  Session
} from 'electron'

/**
 * Electron allows ONE listener per webRequest event and session; a second
 * registration silently replaces the first. Every feature that looks at
 * website requests (ad blocker, HTTPS upgrade, Google without AI) therefore
 * registers a rule here, and this pipeline is the only webRequest listener
 * of the content session.
 *
 * onBeforeRequest rules run in order; the first one that decides (cancel or
 * redirect) wins, the rest are skipped. A failing rule is logged and skipped:
 * it never stops the page from loading, and never lets a request through
 * that an earlier rule blocked.
 */

export type BeforeRequestDecision = { cancel: true } | { redirectURL: string }

export type BeforeRequestRule = (
  details: OnBeforeRequestListenerDetails
) => BeforeRequestDecision | null

export interface HeadersDecision {
  /** Replacement response headers. */
  responseHeaders?: Record<string, string | string[]>
  cancel?: boolean
}

export type HeadersReceivedRule = (
  details: OnHeadersReceivedListenerDetails,
  headers: Record<string, string[]>
) => HeadersDecision | null

export interface RequestObserver {
  onBeforeRedirect?: (details: OnBeforeRedirectListenerDetails) => void
  onCompleted?: (details: OnCompletedListenerDetails) => void
  onErrorOccurred?: (details: OnErrorOccurredListenerDetails) => void
}

interface Named<T> {
  name: string
  rule: T
}

export class RequestPipeline {
  private readonly beforeRequest: Named<BeforeRequestRule>[] = []
  private readonly headersReceived: Named<HeadersReceivedRule>[] = []
  private readonly observers: Named<RequestObserver>[] = []

  addBeforeRequest(name: string, rule: BeforeRequestRule): void {
    this.beforeRequest.push({ name, rule })
  }

  addHeadersReceived(name: string, rule: HeadersReceivedRule): void {
    this.headersReceived.push({ name, rule })
  }

  addObserver(name: string, observer: RequestObserver): void {
    this.observers.push({ name, rule: observer })
  }

  /** The decision for one request (exposed for tests). */
  decideBeforeRequest(details: OnBeforeRequestListenerDetails): BeforeRequestDecision | null {
    for (const { name, rule } of this.beforeRequest) {
      try {
        const decision = rule(details)
        if (decision !== null) return decision
      } catch (error) {
        console.error(`[requests] Rule "${name}" failed; skipped:`, error)
      }
    }
    return null
  }

  /** Response headers after every rule (exposed for tests); null = unchanged. */
  decideHeadersReceived(details: OnHeadersReceivedListenerDetails): HeadersDecision | null {
    let headers = normalizeHeaders(details.responseHeaders ?? {})
    let changed = false
    for (const { name, rule } of this.headersReceived) {
      try {
        const decision = rule(details, headers)
        if (decision === null) continue
        if (decision.cancel === true) return { cancel: true }
        if (decision.responseHeaders) {
          headers = normalizeHeaders(decision.responseHeaders)
          changed = true
        }
      } catch (error) {
        console.error(`[requests] Header rule "${name}" failed; skipped:`, error)
      }
    }
    return changed ? { responseHeaders: headers } : null
  }

  install(ses: Session): void {
    ses.webRequest.onBeforeRequest((details, callback) => {
      callback(this.decideBeforeRequest(details) ?? {})
    })
    if (this.headersReceived.length > 0) {
      ses.webRequest.onHeadersReceived((details, callback) => {
        callback(this.decideHeadersReceived(details) ?? {})
      })
    }
    ses.webRequest.onBeforeRedirect((details) => {
      this.notify('onBeforeRedirect', details)
    })
    ses.webRequest.onCompleted((details) => {
      this.notify('onCompleted', details)
    })
    ses.webRequest.onErrorOccurred((details) => {
      this.notify('onErrorOccurred', details)
    })
  }

  private notify<K extends keyof RequestObserver>(
    event: K,
    details: Parameters<NonNullable<RequestObserver[K]>>[0]
  ): void {
    for (const { name, rule } of this.observers) {
      const handler = rule[event] as ((d: typeof details) => void) | undefined
      if (!handler) continue
      try {
        handler(details)
      } catch (error) {
        console.error(`[requests] Observer "${name}" failed on ${event}:`, error)
      }
    }
  }
}

/** Header values always as arrays (Electron hands in and accepts both). */
function normalizeHeaders(headers: Record<string, string | string[]>): Record<string, string[]> {
  const out: Record<string, string[]> = {}
  for (const [key, value] of Object.entries(headers))
    out[key] = Array.isArray(value) ? value : [value]
  return out
}
