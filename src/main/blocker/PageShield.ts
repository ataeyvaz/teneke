import { trackerOwner } from './tracker-owners'

/** At most this many companies are kept per page; the rest count as "others". */
export const MAX_OWNERS = 40
export const OTHERS = 'Diğerleri'
/** Toolbar updates are batched: at most one per this many ms. */
export const SHIELD_NOTIFY_MS = 250

/** One line of the dashboard: a company (or site) and how many requests were blocked. */
export interface ShieldOwner {
  name: string
  count: number
}

/** The parts of a WebContents the shield listens to (a fake in unit tests). */
export interface ShieldContents {
  id: number
  on(event: 'did-navigate' | 'destroyed', listener: () => void): unknown
}

interface PageCount {
  total: number
  owners: Map<string, number>
}

/**
 * Privacy dashboard counts: the ads and trackers blocked on each page (web
 * contents), by company. A new page (not an in-page address change) starts
 * again at zero. Kept in memory only, never stored.
 */
export class PageShield {
  private readonly pages = new Map<number, PageCount>()
  private readonly listeners = new Set<() => void>()
  private timer: ReturnType<typeof setTimeout> | null = null

  constructor(private readonly notifyMs = SHIELD_NOTIFY_MS) {}

  /** Starts counting for a page's web contents. */
  track(contents: ShieldContents): void {
    const id = contents.id
    contents.on('did-navigate', () => {
      if (this.pages.delete(id)) this.changed()
    })
    contents.on('destroyed', () => {
      this.pages.delete(id)
    })
  }

  /** The ad blocker cancelled `url` for the page in web contents `contentsId`. */
  noteBlocked(contentsId: number, url: string): void {
    const owner = trackerOwner(url)
    if (owner === null) return
    let page = this.pages.get(contentsId)
    if (!page) {
      page = { total: 0, owners: new Map() }
      this.pages.set(contentsId, page)
    }
    page.total += 1
    const key = page.owners.has(owner) || page.owners.size < MAX_OWNERS ? owner : OTHERS
    page.owners.set(key, (page.owners.get(key) ?? 0) + 1)
    this.changed()
  }

  /** How many requests were blocked on the page. */
  countOf(contentsId: number): number {
    return this.pages.get(contentsId)?.total ?? 0
  }

  /** The companies of the page, most blocked first ("others" last). */
  ownersOf(contentsId: number): ShieldOwner[] {
    const page = this.pages.get(contentsId)
    if (!page) return []
    return [...page.owners]
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => {
        if ((a.name === OTHERS) !== (b.name === OTHERS)) return a.name === OTHERS ? 1 : -1
        return b.count - a.count || a.name.localeCompare(b.name, 'tr')
      })
  }

  /** Called (batched) whenever a count changes. Returns the unsubscribe. */
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  private changed(): void {
    if (this.timer !== null) return
    this.timer = setTimeout(() => {
      this.timer = null
      for (const listener of [...this.listeners]) {
        try {
          listener()
        } catch (error) {
          console.error('[shield] A listener failed:', error)
        }
      }
    }, this.notifyMs)
    this.timer.unref()
  }
}
