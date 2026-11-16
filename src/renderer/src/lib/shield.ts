import type { ShieldStatus } from '@shared/permissions'

/** Tooltip of the address bar shield. */
export function shieldTitle(shield: ShieldStatus): string {
  if (!shield.blocking) return 'Gizlilik kalkanı: bu sitede reklam ve izleyici engelleme kapalı'
  if (shield.blocked === 0) return 'Gizlilik kalkanı: bu sayfada reklam ya da izleyici engellenmedi'
  return `Gizlilik kalkanı: bu sayfada ${String(shield.blocked)} reklam ve izleyici engellendi (kimlerin olduğunu görmek için tıkla)`
}

/** The number on the shield: hidden at 0, "99+" above 99. */
export function shieldBadge(shield: ShieldStatus): string | null {
  if (!shield.blocking || shield.blocked === 0) return null
  return shield.blocked > 99 ? '99+' : String(shield.blocked)
}
