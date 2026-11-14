import { webContents as allWebContents, type Session, type WebContents } from 'electron'
import type { DisplayCaptureGate } from './display-capture-gate'
import { checkedKinds, decidePermission, requestedKinds, siteOf } from './permission-policy'
import type { SitePermissions } from './SitePermissions'

export interface PermissionOptions {
  /**
   * Browser UI session only: the gate through which the UI may record its
   * own window (screen recording). Never passed for the websites' session.
   */
  selfCapture?: DisplayCaptureGate
  /**
   * Websites' session only: the permissions the user is asked about, per
   * site (camera, microphone, notifications, clipboard reading). Sessions
   * without it (browser UI, background services) never ask and never grant
   * them.
   */
  site?: SitePermissions
}

/**
 * Installs deny-by-default permission handlers on a session. Every request and
 * every synchronous check goes through decidePermission(); device pickers
 * (USB, HID, serial, Bluetooth) and screen capture are refused outright —
 * except the browser UI recording its own window through an opened gate.
 * In the websites' session a few permissions are decided per site by the
 * user (SitePermissions); the rule there is still "no answer = denied".
 */
export class PermissionManager {
  /** Tabs whose navigation and closing already cancel their open question. */
  private readonly watched = new WeakSet<WebContents>()

  apply(ses: Session, options: PermissionOptions = {}): void {
    const gate = options.selfCapture
    const site = options.site
    ses.setPermissionRequestHandler((webContents, permission, callback, details) => {
      // Chromium asks "display-capture" before the capture request itself.
      if (permission === 'display-capture' && gate && details.isMainFrame) {
        const granted = gate.isOpen(webContents.id)
        if (!granted) console.info('[permissions] Denied "display-capture" (no recording started)')
        callback(granted)
        return
      }
      const requestingOrigin = originOf(details.requestingUrl || webContents.getURL())
      const kinds = site
        ? requestedKinds(permission, 'mediaTypes' in details ? details.mediaTypes : undefined)
        : null
      if (site && kinds) {
        // Decisions belong to the page the user sees (the address bar), never
        // to an embedded frame.
        const page = siteOf(webContents.getURL())
        if (details.isMainFrame && siteOf(details.requestingUrl) === page) {
          this.watch(webContents, site)
          site.request(webContents.id, page, kinds, callback)
          return
        }
        // Embedded frame (or a request that does not match the page): it can
        // use what the user already allowed the page — Chromium itself only
        // lets it get this far if the page delegated the feature to the frame
        // — but it can never make us ask.
        const granted = site.isGranted(webContents.id, page, kinds)
        if (granted) {
          this.watch(webContents, site)
          site.noteUse(webContents.id, kinds)
        } else {
          console.info(`[permissions] Denied "${permission}" for a frame of ${page || 'unknown'}`)
        }
        callback(granted)
        return
      }
      const granted = decidePermission({ permission, requestingOrigin })
      if (!granted) {
        console.info(
          `[permissions] Denied "${permission}" for ${requestingOrigin || 'unknown origin'}`
        )
      }
      callback(granted)
    })

    ses.setPermissionCheckHandler((webContents, permission, requestingOrigin, details) => {
      const kinds = site ? checkedKinds(permission, details.mediaType) : null
      if (site && kinds) {
        // Without a tab there is no page the user could have decided for.
        if (!webContents) return false
        return site.isGranted(webContents.id, siteOf(webContents.getURL()), kinds)
      }
      return decidePermission({ permission, requestingOrigin })
    })

    ses.setDevicePermissionHandler(() => false)
    ses.setUSBProtectedClassesHandler((details) => details.protectedClasses)
    ses.setBluetoothPairingHandler((_details, callback) => {
      callback({ confirmed: false })
    })
    ses.setDisplayMediaRequestHandler((request, callback) => {
      const frame = request.frame
      const contents = gate && frame?.parent === null ? allWebContents.fromFrame(frame) : undefined
      const grant = contents && gate ? gate.take(contents.id) : null
      if (!grant) {
        console.info('[permissions] Denied screen capture request')
        callback(null)
        return
      }
      // Only the window's own picture; never the screen or another window.
      console.info('[permissions] Screen recording of the browser window started')
      callback(
        grant.audio && request.audioRequested
          ? { video: { id: grant.sourceId, name: 'Teneke' }, audio: 'loopback' }
          : { video: { id: grant.sourceId, name: 'Teneke' } }
      )
    })
  }

  /** Leaving the page or closing the tab answers its open question with "no". */
  private watch(contents: WebContents, site: SitePermissions): void {
    if (this.watched.has(contents)) return
    this.watched.add(contents)
    const id = contents.id
    contents.on('did-start-navigation', (details) => {
      if (details.isMainFrame && !details.isSameDocument) site.cancelTab(id)
    })
    contents.once('destroyed', () => {
      site.forgetTab(id)
    })
  }
}

function originOf(raw: string): string {
  try {
    return new URL(raw).origin
  } catch {
    return ''
  }
}
