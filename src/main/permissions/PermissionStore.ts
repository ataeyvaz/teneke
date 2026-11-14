import {
  isSitePermissionKind,
  type SitePermissionDecision,
  type SitePermissionKind
} from '@shared/permissions'
import type { Database } from '../storage/database'
import { siteOf } from './permission-policy'

export interface StoredSitePermission {
  site: string
  kind: SitePermissionKind
  decision: SitePermissionDecision
  /** Milliseconds since 1970. */
  updatedAt: number
}

/** What SitePermissions needs from a store (incognito will use a memory-only one). */
export interface SitePermissionMemory {
  get(site: string, kind: SitePermissionKind): SitePermissionDecision | null
  set(site: string, kind: SitePermissionKind, decision: SitePermissionDecision): void
}

function isDecision(value: unknown): value is SitePermissionDecision {
  return value === 'allow' || value === 'deny'
}

/**
 * The user's remembered answers ("Her zaman izin ver" / "Reddet"), kept in
 * SQLite (table `site_permissions`) and mirrored in memory, because Chromium
 * asks synchronously. Rows that do not validate (damaged file, a kind from
 * another version) are ignored and logged: an unreadable row never grants.
 */
export class PermissionStore implements SitePermissionMemory {
  private readonly bySite = new Map<string, Map<SitePermissionKind, StoredSitePermission>>()

  constructor(
    private readonly db: Database,
    private readonly now: () => number = Date.now
  ) {
    this.load()
  }

  get(site: string, kind: SitePermissionKind): SitePermissionDecision | null {
    return this.bySite.get(site)?.get(kind)?.decision ?? null
  }

  set(site: string, kind: SitePermissionKind, decision: SitePermissionDecision): void {
    if (site === '' || siteOf(site) !== site) {
      console.warn('[permissions] Not storing a decision for a non-website origin')
      return
    }
    const entry: StoredSitePermission = { site, kind, decision, updatedAt: this.now() }
    this.db
      .prepare(
        `INSERT INTO site_permissions (site, kind, decision, updated_at) VALUES (?, ?, ?, ?)
         ON CONFLICT(site, kind) DO UPDATE SET decision = excluded.decision, updated_at = excluded.updated_at`
      )
      .run(site, kind, decision, entry.updatedAt)
    this.remember(entry)
  }

  /** Forgets one answer, or every answer for the site: it will be asked again. */
  remove(site: string, kind?: SitePermissionKind): void {
    if (kind === undefined) {
      this.db.prepare('DELETE FROM site_permissions WHERE site = ?').run(site)
      this.bySite.delete(site)
      return
    }
    this.db.prepare('DELETE FROM site_permissions WHERE site = ? AND kind = ?').run(site, kind)
    const kinds = this.bySite.get(site)
    kinds?.delete(kind)
    if (kinds?.size === 0) this.bySite.delete(site)
  }

  /** Every remembered answer, sites in alphabetical order. */
  list(): StoredSitePermission[] {
    return [...this.bySite.values()]
      .flatMap((kinds) => [...kinds.values()])
      .map((entry) => ({ ...entry }))
      .sort((a, b) => a.site.localeCompare(b.site) || a.kind.localeCompare(b.kind))
  }

  private remember(entry: StoredSitePermission): void {
    let kinds = this.bySite.get(entry.site)
    if (!kinds) {
      kinds = new Map()
      this.bySite.set(entry.site, kinds)
    }
    kinds.set(entry.kind, entry)
  }

  private load(): void {
    const rows = this.db
      .prepare('SELECT site, kind, decision, updated_at FROM site_permissions')
      .all() as { site: unknown; kind: unknown; decision: unknown; updated_at: unknown }[]
    for (const row of rows) {
      const { site, kind, decision, updated_at: updatedAt } = row
      if (
        typeof site !== 'string' ||
        site === '' ||
        siteOf(site) !== site ||
        !isSitePermissionKind(kind) ||
        !isDecision(decision) ||
        typeof updatedAt !== 'number'
      ) {
        console.warn('[permissions] Ignoring an unreadable stored site permission')
        continue
      }
      this.remember({ site, kind, decision, updatedAt })
    }
  }
}
