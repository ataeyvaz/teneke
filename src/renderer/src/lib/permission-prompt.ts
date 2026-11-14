import type { PermissionAnswer, SitePermissionEntry, SitePermissionKind } from '@shared/permissions'

const WANTS: Record<SitePermissionKind, string> = {
  camera: 'kameranı kullanmak',
  microphone: 'mikrofonunu kullanmak',
  notifications: 'sana bildirim göndermek',
  'clipboard-read': 'panoya kopyaladıklarını okumak',
  // Never asked about in the bar (blocked pop-ups show a toolbar mark instead).
  popups: 'açılır pencere açmak'
}

/**
 * What follows the site name in the question bar, e.g. "kameranı ve
 * mikrofonunu kullanmak istiyor".
 */
export function permissionQuestion(kinds: readonly SitePermissionKind[]): string {
  const asked = new Set(kinds)
  const wants: string[] = []
  if (asked.has('camera') && asked.has('microphone')) {
    wants.push('kameranı ve mikrofonunu kullanmak')
    asked.delete('camera')
    asked.delete('microphone')
  }
  for (const kind of asked) wants.push(WANTS[kind])
  return wants.length === 0 ? 'bir izin istiyor' : `${wants.join(', ')} istiyor`
}

export interface PermissionButton {
  answer: PermissionAnswer
  /** Full name (also what screen readers hear). */
  label: string
  /** Shown when the window is narrow. */
  short: string
  title: string
}

export const PERMISSION_BUTTONS: readonly PermissionButton[] = [
  {
    answer: 'allow-once',
    label: 'Bu sefer izin ver',
    short: 'Bu sefer',
    title: 'Yalnız bu sekme için izin ver; sekme kapanınca unutulur'
  },
  {
    answer: 'allow-always',
    label: 'Her zaman izin ver',
    short: 'Her zaman',
    title: 'Bu siteye her zaman izin ver; Ayarlar’dan geri alabilirsin'
  },
  {
    answer: 'deny',
    label: 'Reddet',
    short: 'Reddet',
    title: 'İzin verme; bu site bir daha sormaz'
  }
]

/** Tooltip of the toolbar's site permissions button. */
export function siteButtonTitle(inUse: readonly SitePermissionKind[]): string {
  const names: string[] = []
  if (inUse.includes('camera')) names.push('kamerayı')
  if (inUse.includes('microphone')) names.push('mikrofonu')
  return names.length === 0
    ? 'Bu sitenin izinleri (kamera, mikrofon, bildirim, pano)'
    : `Bu sayfa ${names.join(' ve ')} kullanabilir. Değiştirmek için tıkla`
}

/** The address bar shows a website (the site permissions button makes sense). */
export function isWebsiteUrl(url: string): boolean {
  return /^https?:\/\//i.test(url)
}

export interface SitePermissionGroup {
  label: string
  entries: SitePermissionEntry[]
}

/** The settings list: one block per site, in the order main sent (alphabetical). */
export function groupBySite(entries: readonly SitePermissionEntry[]): SitePermissionGroup[] {
  const groups = new Map<string, SitePermissionGroup>()
  for (const entry of entries) {
    const group = groups.get(entry.site) ?? { label: entry.label, entries: [] }
    group.entries.push(entry)
    groups.set(entry.site, group)
  }
  return [...groups.values()]
}

/** Tooltip of the toolbar's "pop-up blocked" mark. */
export function blockedPopupsTitle(count: number): string {
  return `Bu sayfa tıklamadan ${String(count)} açılır pencere açmak istedi; engellendi. Açmak ya da bu siteye izin vermek için tıkla`
}
