import type { SiteMenuItem } from '../permissions/site-menu'
import type { ShieldOwner } from './PageShield'

/** Companies listed in the menu; the rest are summed up in one line. */
export const MENU_OWNERS = 12

/** on: blocking here. site-off: the user turned it off for this site. off: off everywhere. */
export type ShieldBlocking = 'on' | 'site-off' | 'off'

export interface ShieldMenuActions {
  /** Turns blocking on / off for this site (then the page is reloaded). */
  setBlocked(on: boolean): void
}

/** "12 reklam ve izleyici engellendi" — the count, in a sentence. */
export function blockedText(count: number): string {
  return count === 0
    ? 'Bu sayfada reklam ya da izleyici engellenmedi'
    : `${String(count)} reklam ve izleyici engellendi`
}

/**
 * The privacy dashboard (address bar shield, native menu): how many ads and
 * trackers were blocked on this page and whose they are, with the switch for
 * the site. `siteName` is the main process' own label of the active site.
 */
export function shieldMenuTemplate(
  siteName: string,
  count: number,
  owners: readonly ShieldOwner[],
  blocking: ShieldBlocking,
  actions: ShieldMenuActions
): SiteMenuItem[] {
  const items: SiteMenuItem[] = [{ label: siteName, enabled: false }]
  if (blocking === 'off') {
    items.push({
      label: 'Reklam ve izleyici engelleyici kapalı (Ayarlar’dan açılır)',
      enabled: false
    })
    return items
  }
  if (blocking === 'site-off') {
    items.push({ label: 'Bu sitede engelleme kapalı', enabled: false })
  } else {
    items.push({ label: blockedText(count), enabled: false })
    if (owners.length > 0) {
      items.push({ type: 'separator' })
      for (const owner of owners.slice(0, MENU_OWNERS)) {
        items.push({ label: `${owner.name}: ${String(owner.count)}`, enabled: false })
      }
      const rest = owners.slice(MENU_OWNERS)
      if (rest.length > 0) {
        const sum = rest.reduce((total, owner) => total + owner.count, 0)
        items.push({
          label: `ve ${String(rest.length)} kaynak daha: ${String(sum)}`,
          enabled: false
        })
      }
    }
  }
  items.push(
    { type: 'separator' },
    blocking === 'on'
      ? {
          label: 'Bu sitede engellemeyi kapat (sayfa yenilenir)',
          click: () => {
            actions.setBlocked(false)
          }
        }
      : {
          label: 'Bu sitede engellemeyi aç (sayfa yenilenir)',
          click: () => {
            actions.setBlocked(true)
          }
        }
  )
  return items
}
