import { existsSync } from 'node:fs'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { OnBeforeRequestListenerDetails } from 'electron'
import type { Threat } from '@shared/ipc'
import type { BeforeRequestDecision } from '../sessions/request-pipeline'
import {
  buildIndex,
  EMPTY_INDEX,
  fingerprint,
  indexFromBytes,
  indexHas,
  indexToBytes,
  parseDomainList,
  type ThreatIndex
} from './threat-index'

/**
 * The lists (owner decision 2026-11-15: open lists, compared on this
 * computer; addresses never leave it). Licences checked on 2026-11-15:
 *  - phishing: Phishing.Database "ACTIVE" domains, MIT licence, community run.
 *  - malware: malware-filter's URLhaus domains, CC0 / MIT (URLhaus is CC0).
 * OpenPhish-based lists are NOT used: OpenPhish's terms forbid product
 * development and customer protection without its written consent.
 */
export const THREAT_LISTS: readonly { threat: Threat; urls: readonly string[] }[] = [
  {
    threat: 'phishing',
    urls: [
      'https://raw.githubusercontent.com/Phishing-Database/Phishing.Database/master/phishing-domains-ACTIVE.txt',
      'https://phish.co.za/latest/phishing-domains-ACTIVE.txt'
    ]
  },
  {
    threat: 'malware',
    urls: [
      'https://malware-filter.gitlab.io/malware-filter/urlhaus-filter-domains.txt',
      'https://curbengh.github.io/malware-filter/urlhaus-filter-domains.txt'
    ]
  }
]

/** Lists are fetched again after this long. */
export const REFRESH_MS = 24 * 60 * 60 * 1000
/** The first check waits this long after startup (startup stays fast). */
const FIRST_CHECK_DELAY_MS = 20_000
/** A list with fewer names is broken (an error page, an empty answer): kept out. */
const MIN_LIST_SIZE = 100
/** e2e tests only (ignored when packaged): JSON {"phishing": [...hosts], "malware": [...]}. */
export const THREATS_TEST_ENV = 'TENEKE_E2E_THREATS'

export interface FetchedList {
  /** 304: unchanged since `etag`. */
  status: number
  text: string
  etag: string | null
}

export interface SafeBrowsingOptions {
  /** The setting (off: nothing is checked, nothing is downloaded). */
  enabled: () => boolean
  /** Folder for the downloaded lists (profile\Safe Browsing). */
  directory: string
  /** Downloads a list without cookies; rejects on network errors. */
  fetchList: (url: string, etag: string | null) => Promise<FetchedList>
  now?: () => number
}

interface Meta {
  etag: string | null
  fetchedAt: number
  count: number
}

function hostOf(url: string): string | null {
  try {
    const { protocol, hostname } = new URL(url)
    return protocol === 'http:' || protocol === 'https:' ? hostname : null
  } catch {
    return null
  }
}

/**
 * The deceptive / malicious site check. As a request rule it stops a page of
 * a listed site before anything is sent; the tab then shows the warning
 * (TabManager asks `threatFor` after the failed load). Requests from inside
 * a page to listed sites are stopped silently.
 */
export class SafeBrowsing {
  private readonly indexes: Record<Threat, ThreatIndex> = {
    phishing: EMPTY_INDEX,
    malware: EMPTY_INDEX
  }
  /** Sites the user chose to open anyway (this run only, never stored). */
  private readonly allowed = new Set<string>()
  /** The page stopped last, per tab (webContents id). */
  private readonly stopped = new Map<number, { url: string; threat: Threat }>()
  private timer: NodeJS.Timeout | null = null
  private readonly now: () => number

  constructor(private readonly options: SafeBrowsingOptions) {
    this.now = options.now ?? Date.now
  }

  /** onBeforeRequest rule (see RequestPipeline): runs first. */
  readonly rule = (details: OnBeforeRequestListenerDetails): BeforeRequestDecision | null => {
    if (!this.options.enabled()) return null
    const host = hostOf(details.url)
    if (host === null || this.allowed.has(host)) return null
    const threat = this.threatOf(host)
    if (threat === null) return null
    if (details.resourceType === 'mainFrame' && details.webContentsId !== undefined) {
      this.stopped.set(details.webContentsId, { url: details.url, threat })
      console.warn(`[safety] Stopped a ${threat} site: ${host}`)
    }
    return { cancel: true }
  }

  /** What a host is listed as, if anything (also "www." and the bare name). */
  threatOf(host: string): Threat | null {
    const value = fingerprint(host)
    if (indexHas(this.indexes.phishing, value)) return 'phishing'
    if (indexHas(this.indexes.malware, value)) return 'malware'
    return null
  }

  /** After a failed page load of tab `webContentsId`: the threat that stopped it, if any. */
  threatFor(webContentsId: number, failedUrl: string): Threat | null {
    const stopped = this.stopped.get(webContentsId)
    return stopped && stopped.url === failedUrl ? stopped.threat : null
  }

  /** "Riski anlıyorum, siteye git": the site opens until the browser closes. */
  allow(url: string): void {
    const host = hostOf(url)
    if (host !== null) this.allowed.add(host)
  }

  /** A tab closed. */
  forget(webContentsId: number): void {
    this.stopped.delete(webContentsId)
  }

  /** Lists in memory: phishing and malware names. */
  sizes(): Record<Threat, number> {
    return { phishing: this.indexes.phishing.length, malware: this.indexes.malware.length }
  }

  /** Loads the saved lists and keeps them up to date (or uses the e2e lists). */
  async start(testLists: string | undefined): Promise<void> {
    if (testLists !== undefined) {
      this.useTestLists(testLists)
      return
    }
    let oldest = Number.POSITIVE_INFINITY
    for (const { threat } of THREAT_LISTS) {
      const meta = await this.loadSaved(threat)
      oldest = Math.min(oldest, meta?.fetchedAt ?? 0)
    }
    const due = oldest + REFRESH_MS - this.now()
    this.schedule(Math.max(FIRST_CHECK_DELAY_MS, due))
  }

  stop(): void {
    if (this.timer !== null) clearTimeout(this.timer)
    this.timer = null
  }

  /** Downloads every list that changed; failures keep the previous list. */
  async refresh(): Promise<void> {
    if (!this.options.enabled()) return
    for (const { threat, urls } of THREAT_LISTS) {
      try {
        await this.refreshList(threat, urls)
      } catch (error) {
        console.warn(`[safety] Updating the ${threat} list failed:`, error)
      }
    }
  }

  private schedule(delay: number): void {
    this.stop()
    this.timer = setTimeout(() => {
      this.timer = null
      void this.refresh().finally(() => {
        this.schedule(REFRESH_MS)
      })
    }, delay)
    this.timer.unref()
  }

  private async refreshList(threat: Threat, urls: readonly string[]): Promise<void> {
    const meta = await this.readMeta(threat)
    for (const url of urls) {
      let fetched: FetchedList
      try {
        fetched = await this.options.fetchList(url, meta?.etag ?? null)
      } catch (error) {
        console.info(`[safety] ${url} unavailable:`, String(error))
        continue
      }
      if (fetched.status === 304 && meta) {
        await this.writeMeta(threat, { ...meta, fetchedAt: this.now() })
        return
      }
      if (fetched.status !== 200) continue
      const hosts = parseDomainList(fetched.text)
      if (hosts.length < MIN_LIST_SIZE) {
        console.warn(`[safety] ${url} answered with too few names (${String(hosts.length)})`)
        continue
      }
      const index = await this.indexInSteps(hosts)
      this.indexes[threat] = index
      await mkdir(this.options.directory, { recursive: true })
      await writeFile(join(this.options.directory, `${threat}.bin`), indexToBytes(index))
      await this.writeMeta(threat, {
        etag: fetched.etag,
        fetchedAt: this.now(),
        count: index.length
      })
      console.info(`[safety] ${threat} list updated: ${String(index.length)} sites`)
      return
    }
  }

  /** Fingerprints in batches, letting the browser breathe in between. */
  private async indexInSteps(hosts: readonly string[]): Promise<ThreatIndex> {
    const values: bigint[] = []
    // ~45 ms of work per step on the owner's computer (450 000 names: ~4 s in all).
    const step = 5_000
    for (let start = 0; start < hosts.length; start += step) {
      for (const host of hosts.slice(start, start + step)) values.push(fingerprint(host))
      await new Promise<void>((resolve) => {
        setImmediate(resolve)
      })
    }
    return buildIndex(values)
  }

  private async loadSaved(threat: Threat): Promise<Meta | null> {
    const file = join(this.options.directory, `${threat}.bin`)
    if (!existsSync(file)) return null
    try {
      const index = indexFromBytes(await readFile(file))
      if (!index) {
        console.warn(`[safety] The saved ${threat} list is damaged; it will be downloaded again`)
        return null
      }
      this.indexes[threat] = index
      return await this.readMeta(threat)
    } catch (error) {
      console.warn(`[safety] Reading the saved ${threat} list failed:`, error)
      return null
    }
  }

  private async readMeta(threat: Threat): Promise<Meta | null> {
    try {
      const raw: unknown = JSON.parse(
        await readFile(join(this.options.directory, `${threat}.json`), 'utf8')
      )
      if (typeof raw !== 'object' || raw === null) return null
      const { etag, fetchedAt, count } = raw as Record<string, unknown>
      if (typeof fetchedAt !== 'number' || typeof count !== 'number') return null
      return { etag: typeof etag === 'string' ? etag : null, fetchedAt, count }
    } catch {
      return null
    }
  }

  private async writeMeta(threat: Threat, meta: Meta): Promise<void> {
    await mkdir(this.options.directory, { recursive: true })
    await writeFile(join(this.options.directory, `${threat}.json`), JSON.stringify(meta))
  }

  private useTestLists(json: string): void {
    try {
      const raw = JSON.parse(json) as Partial<Record<Threat, string[]>>
      for (const threat of ['phishing', 'malware'] as const) {
        const hosts = parseDomainList((raw[threat] ?? []).join('\n'))
        this.indexes[threat] = buildIndex(hosts.map(fingerprint))
      }
      console.info('[safety] Using the e2e test lists')
    } catch (error) {
      console.warn('[safety] Unusable e2e test lists:', error)
    }
  }
}
