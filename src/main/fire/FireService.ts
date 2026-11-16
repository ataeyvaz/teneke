import type { FirePreview, FireRange, FireResult } from '@shared/fire'
import {
  burnHosts,
  cookieBurns,
  cookieUrl,
  fireRangeStart,
  isProtected,
  originsOf,
  siteCount
} from './fire-policy'

function hostOf(origin: string): string {
  try {
    return new URL(origin).hostname
  } catch {
    return ''
  }
}

/** Site data other than cookies and the cache (Chromium's BrowsingDataRemover types). */
const SITE_DATA = [
  'backgroundFetch',
  'fileSystems',
  'indexedDB',
  'localStorage',
  'serviceWorkers',
  'webSQL'
] as const

interface CookieLike {
  name: string
  domain?: string
  path?: string
  secure?: boolean
}

/** The parts of an Electron session the fire button uses. */
export interface BurnableSession {
  cookies: {
    get(filter: Record<string, never>): Promise<CookieLike[]>
    remove(url: string, name: string): Promise<void>
  }
  clearData(options: {
    dataTypes: (typeof SITE_DATA)[number][]
    origins?: string[]
    excludeOrigins?: string[]
  }): Promise<void>
  clearCache(): Promise<void>
  clearAuthCache(): Promise<void>
}

/** A window's tabs: forget back/forward lists and closed tabs (TabManager). */
export interface FireTabs {
  forgetHistory(): void
}

export interface FireServiceOptions {
  /** The websites' session of normal windows (private windows are never touched). */
  session: BurnableSession
  history: {
    originsSince(cutoff: number): string[]
    removeSince(cutoff: number): number
    clear(): void
  }
  /** The protected sites (setting). */
  fireproof: () => string[]
  /** Removes finished downloads from the list (the files stay). */
  clearDownloads: () => void
  now?: () => Date
}

/**
 * The fire button. Electron deletes site data per site, not per time: for a
 * range, the sites visited in it (from the history) lose all their data.
 * The cache goes entirely (it holds no logins). Every step runs even when
 * one fails; failures are logged and reported as `ok: false`.
 */
export class FireService {
  private readonly windows = new Set<FireTabs>()
  private burning: Promise<FireResult> | null = null
  private readonly now: () => Date

  constructor(private readonly options: FireServiceOptions) {
    this.now = options.now ?? (() => new Date())
  }

  /** A normal window's tabs; returns the function that forgets it. */
  register(tabs: FireTabs): () => void {
    this.windows.add(tabs)
    return () => {
      this.windows.delete(tabs)
    }
  }

  preview(range: FireRange): FirePreview {
    const fireproof = this.options.fireproof()
    return {
      range,
      sites: range === 'all' ? null : siteCount(this.targets(range, fireproof)),
      protectedSites: [...fireproof]
    }
  }

  /** Burns once at a time: a second click while burning gets the same result. */
  burn(range: FireRange): Promise<FireResult> {
    this.burning ??= this.run(range).finally(() => {
      this.burning = null
    })
    return this.burning
  }

  private targets(range: FireRange, fireproof: readonly string[]): string[] {
    const cutoff = fireRangeStart(range, this.now())
    return burnHosts(this.options.history.originsSince(cutoff).map(hostOf), fireproof)
  }

  private async run(range: FireRange): Promise<FireResult> {
    const { session, history } = this.options
    const fireproof = this.options.fireproof()
    const cutoff = fireRangeStart(range, this.now())
    // Widened on purpose: the steps below set it from inside callbacks.
    let ok = true as boolean
    const step = async (name: string, action: () => unknown): Promise<void> => {
      try {
        await action()
      } catch (error) {
        ok = false
        console.error(`[fire] ${name} failed:`, error)
      }
    }

    // Read before the history goes. Origins keep their port (site data is per origin).
    let hosts: string[] = []
    let rangeOrigins: string[] = []
    let everyOrigin: string[] = []
    await step('reading the history', () => {
      everyOrigin = history.originsSince(0)
      if (range !== 'all') {
        hosts = burnHosts(history.originsSince(cutoff).map(hostOf), fireproof)
        rangeOrigins = history
          .originsSince(cutoff)
          .filter((origin) => !isProtected(hostOf(origin), fireproof))
      }
    })
    const targets: string[] | 'all' = range === 'all' ? 'all' : hosts

    await step('cookies', async () => {
      const cookies = await session.cookies.get({})
      for (const cookie of cookies) {
        if (!cookieBurns(cookie.domain ?? '', targets, fireproof)) continue
        try {
          await session.cookies.remove(cookieUrl(cookie), cookie.name)
        } catch (error) {
          ok = false
          console.error('[fire] A cookie could not be removed:', error)
        }
      }
    })
    await step('site data', async () => {
      if (targets === 'all') {
        // Everything except the protected sites (the ones in the history and the bare names).
        const keep = [
          ...new Set([
            ...originsOf(fireproof),
            ...everyOrigin.filter((origin) => isProtected(hostOf(origin), fireproof))
          ])
        ]
        await session.clearData({
          dataTypes: [...SITE_DATA],
          ...(keep.length > 0 ? { excludeOrigins: keep } : {})
        })
      } else if (targets.length > 0) {
        await session.clearData({
          dataTypes: [...SITE_DATA],
          origins: [...new Set([...originsOf(targets), ...rangeOrigins])]
        })
      }
    })
    await step('cache', () => session.clearCache())
    await step('saved HTTP logins', () => session.clearAuthCache())
    await step('history', () => {
      if (range === 'all') history.clear()
      else history.removeSince(cutoff)
    })
    await step('downloads list', () => {
      this.options.clearDownloads()
    })
    for (const tabs of this.windows) {
      await step('tabs', () => {
        tabs.forgetHistory()
      })
    }
    console.info(
      `[fire] Burnt (${range}): ${range === 'all' ? 'every site' : `${String(siteCount(hosts))} sites`}${ok ? '' : ', with errors'}`
    )
    return { ok, sites: range === 'all' ? null : siteCount(hosts) }
  }
}
