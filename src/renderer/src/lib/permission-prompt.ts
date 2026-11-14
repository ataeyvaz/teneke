import type { PermissionAnswer, SitePermissionKind } from '@shared/permissions'

const WANTS: Record<SitePermissionKind, string> = {
  camera: 'kameranı kullanmak',
  microphone: 'mikrofonunu kullanmak',
  notifications: 'sana bildirim göndermek',
  'clipboard-read': 'panoya kopyaladıklarını okumak'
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
