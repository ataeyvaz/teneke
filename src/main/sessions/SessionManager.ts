import { app, session, type Session, type WebContents } from 'electron'
import { CONTENT_PARTITION, SERVICES_PARTITION, UI_PARTITION } from '@shared/constants'
import type { PermissionManager } from '../permissions/PermissionManager'
import type { DisplayCaptureGate } from '../permissions/display-capture-gate'
import type { SitePermissions } from '../permissions/SitePermissions'
import { buildAcceptLanguages, buildUserAgents } from '../app/url-policy'
import { userAgentFor, type UserAgents } from './site-identity'
import { buildClientHintHeaders, installRequestHeaders, pageIdentitySchema } from './client-hints'

/**
 * Owns the Electron sessions. The browser UI and web content never share a
 * session (cookies, cache, storage, permissions are fully separate).
 * Incognito (in-memory partition) is added in Phase 3.
 */
export class SessionManager {
  private ui: Session | null = null
  private content: Session | null = null
  private services: Session | null = null
  private clientHints: Promise<void> | null = null
  private agents: UserAgents = { own: '', chromeForm: '' }

  constructor(
    private readonly permissions: PermissionManager,
    /** Screen recording: the UI session alone may capture its own window. */
    private readonly selfCapture: DisplayCaptureGate
  ) {}

  /**
   * Call once after app 'ready'. `sitePermissions` decides what websites may
   * be allowed by the user; only the websites' session gets it.
   */
  init(sitePermissions: SitePermissions): void {
    this.ui = session.fromPartition(UI_PARTITION)
    this.content = session.fromPartition(CONTENT_PARTITION)
    // No "persist:" prefix: kept in memory only, nothing is written to disk.
    this.services = session.fromPartition(SERVICES_PARTITION)

    this.permissions.apply(this.ui, { selfCapture: this.selfCapture })
    this.permissions.apply(this.content, { site: sitePermissions })
    this.permissions.apply(this.services)

    // One identity everywhere: app.userAgentFallback also covers service and
    // shared workers, which session.setUserAgent alone misses (a page/worker
    // mismatch is what Cloudflare Turnstile rejects). See buildUserAgent().
    this.agents = buildUserAgents(app.userAgentFallback, app.getName(), app.getVersion())
    app.userAgentFallback = this.agents.own
    this.content.setUserAgent(this.agents.own)
  }

  /**
   * Makes the request headers agree with what pages see in JavaScript, using
   * our own (trusted) UI renderer as the source: Sec-CH-UA from
   * navigator.userAgentData.brands, Accept-Language from navigator.languages.
   * Runs once; failures are logged and only mean the defaults stay in place.
   */
  applyBrowserIdentity(uiContents: WebContents): Promise<void> {
    this.clientHints ??= uiContents
      .executeJavaScript(
        `({
          brands: navigator.userAgentData
            ? navigator.userAgentData.brands.map(({ brand, version }) => ({ brand, version }))
            : null,
          languages: [...navigator.languages]
        })`
      )
      .then((raw: unknown) => {
        const identity = pageIdentitySchema.safeParse(raw)
        if (!identity.success) {
          console.warn('[sessions] Unusable page identity; headers unchanged:', raw)
          return
        }
        this.contentSession.setUserAgent(
          this.agents.own,
          buildAcceptLanguages(identity.data.languages)
        )
        installRequestHeaders(
          this.contentSession,
          buildClientHintHeaders(identity.data.brands, process.platform),
          (url) => this.userAgentFor(url)
        )
      })
      .catch((error: unknown) => {
        console.warn('[sessions] Could not read the page identity:', error)
      })
    return this.clientHints
  }

  /** The user agent a site gets (see site-identity.ts). */
  userAgentFor(url: string): string {
    return userAgentFor(url, this.agents)
  }

  /** Opened by a window's ScreenRecorder when its UI starts a recording. */
  get selfCaptureGate(): DisplayCaptureGate {
    return this.selfCapture
  }

  get uiSession(): Session {
    if (!this.ui) throw new Error('SessionManager.init() has not been called')
    return this.ui
  }

  /** The browser's own background requests (weather); never used by websites. */
  get servicesSession(): Session {
    if (!this.services) throw new Error('SessionManager.init() has not been called')
    return this.services
  }

  get contentSession(): Session {
    if (!this.content) throw new Error('SessionManager.init() has not been called')
    return this.content
  }
}
