import { webContents as allWebContents, type Session } from 'electron'
import type { DisplayCaptureGate } from './display-capture-gate'
import { decidePermission } from './permission-policy'

export interface PermissionOptions {
  /**
   * Browser UI session only: the gate through which the UI may record its
   * own window (screen recording). Never passed for the websites' session.
   */
  selfCapture?: DisplayCaptureGate
}

/**
 * Installs deny-by-default permission handlers on a session. Every request and
 * every synchronous check goes through decidePermission(); device pickers
 * (USB, HID, serial, Bluetooth) and screen capture are refused outright —
 * except the browser UI recording its own window through an opened gate.
 */
export class PermissionManager {
  apply(ses: Session, options: PermissionOptions = {}): void {
    const gate = options.selfCapture
    ses.setPermissionRequestHandler((webContents, permission, callback, details) => {
      // Chromium asks "display-capture" before the capture request itself.
      if (permission === 'display-capture' && gate && details.isMainFrame) {
        const granted = gate.isOpen(webContents.id)
        if (!granted) console.info('[permissions] Denied "display-capture" (no recording started)')
        callback(granted)
        return
      }
      const requestingOrigin = originOf(details.requestingUrl || webContents.getURL())
      const granted = decidePermission({ permission, requestingOrigin })
      if (!granted) {
        console.info(
          `[permissions] Denied "${permission}" for ${requestingOrigin || 'unknown origin'}`
        )
      }
      callback(granted)
    })

    ses.setPermissionCheckHandler((_webContents, permission, requestingOrigin) =>
      decidePermission({ permission, requestingOrigin })
    )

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
}

function originOf(raw: string): string {
  try {
    return new URL(raw).origin
  } catch {
    return ''
  }
}
