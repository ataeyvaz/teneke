/**
 * Automatic updates (owner decision 2026-11-15: download silently, install
 * when the browser closes; a toolbar mark offers "install now").
 *
 * The engine is electron-updater in the packaged app: it reads latest.yml
 * from the GitHub release, downloads the installer over HTTPS and checks its
 * SHA-512 before anything runs. The builds are not code-signed yet, so the
 * publisher signature cannot be checked: whoever can publish a release on
 * the repository can ship an update (recorded in SUREC.md).
 */

/** What Updater needs from electron-updater's autoUpdater (keeps it testable). */
export interface UpdaterEngine {
  autoDownload: boolean
  autoInstallOnAppQuit: boolean
  allowDowngrade: boolean
  allowPrerelease: boolean
  on(event: 'update-downloaded', listener: (info: { version: string }) => void): unknown
  on(event: 'error', listener: (error: Error) => void): unknown
  checkForUpdates(): Promise<unknown>
  quitAndInstall(isSilent?: boolean, isForceRunAfter?: boolean): void
}

/** The first check waits this long after startup (startup stays fast). */
export const FIRST_CHECK_MS = 30_000
/** Then every this long. */
export const CHECK_INTERVAL_MS = 4 * 60 * 60 * 1000

export interface UpdaterOptions {
  /** A downloaded update is ready (its version), or not (null). */
  onReady: (version: string | null) => void
  firstCheckMs?: number
  intervalMs?: number
}

export class Updater {
  private ready: string | null = null
  private timer: NodeJS.Timeout | null = null
  private interval: NodeJS.Timeout | null = null

  constructor(
    private readonly engine: UpdaterEngine,
    private readonly options: UpdaterOptions
  ) {}

  start(): void {
    this.engine.autoDownload = true
    this.engine.autoInstallOnAppQuit = true
    // Never back to an older version, never a test build.
    this.engine.allowDowngrade = false
    this.engine.allowPrerelease = false
    this.engine.on('update-downloaded', (info) => {
      console.info(`[updater] Version ${info.version} downloaded; it installs when Teneke closes`)
      this.ready = info.version
      this.options.onReady(info.version)
    })
    this.engine.on('error', (error) => {
      // Offline, GitHub unreachable, a broken download: try again later.
      console.warn('[updater] Update check failed:', error.message)
    })
    this.timer = setTimeout(() => {
      this.timer = null
      this.check()
      this.interval = setInterval(() => {
        this.check()
      }, this.options.intervalMs ?? CHECK_INTERVAL_MS)
      this.interval.unref()
    }, this.options.firstCheckMs ?? FIRST_CHECK_MS)
    this.timer.unref()
  }

  /** The version waiting to be installed, if any. */
  readyVersion(): string | null {
    return this.ready
  }

  /** "Güncelleme hazır" clicked: install now and start again (pages may still ask to stay). */
  installNow(): boolean {
    if (this.ready === null) return false
    console.info(`[updater] Installing ${this.ready} now`)
    this.engine.quitAndInstall(true, true)
    return true
  }

  stop(): void {
    if (this.timer !== null) clearTimeout(this.timer)
    if (this.interval !== null) clearInterval(this.interval)
    this.timer = null
    this.interval = null
  }

  private check(): void {
    // Nothing more to fetch while an update waits to be installed.
    if (this.ready !== null) return
    this.engine.checkForUpdates().catch((error: unknown) => {
      console.warn('[updater] Update check failed:', error)
    })
  }
}

/** e2e tests only (ignored when packaged): pretend this version was downloaded. */
export const UPDATE_TEST_ENV = 'TENEKE_E2E_UPDATE_READY'

/** A stand-in engine for e2e tests: "downloads" `version` at once, never installs. */
export function testEngine(version: string): UpdaterEngine {
  const listeners: ((info: { version: string }) => void)[] = []
  return {
    autoDownload: false,
    autoInstallOnAppQuit: false,
    allowDowngrade: false,
    allowPrerelease: false,
    on(event: string, listener: unknown) {
      if (event === 'update-downloaded')
        listeners.push(listener as (info: { version: string }) => void)
      return this
    },
    checkForUpdates() {
      for (const listener of listeners) listener({ version })
      return Promise.resolve(null)
    },
    quitAndInstall() {
      console.log('E2E_UPDATE_INSTALL')
    }
  }
}
