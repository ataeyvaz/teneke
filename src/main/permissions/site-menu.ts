import {
  SITE_PERMISSION_KINDS,
  SITE_PERMISSION_NAMES,
  type SitePermissionDecision,
  type SitePermissionKind
} from '@shared/permissions'

/** One entry of the menu, in the shape Electron's Menu takes (no Electron import). */
export interface SiteMenuItem {
  label?: string
  type?: 'separator' | 'radio'
  enabled?: boolean
  checked?: boolean
  click?: () => void
  submenu?: SiteMenuItem[]
}

export interface SiteMenuActions {
  /** null = forget the answer: the site will be asked about again. */
  decide(kind: SitePermissionKind, decision: SitePermissionDecision | null): void
  reload(): void
}

const CHOICES: readonly { label: string; decision: SitePermissionDecision | null }[] = [
  { label: 'Sor (varsayılan)', decision: null },
  { label: 'Her zaman izin ver', decision: 'allow' },
  { label: 'Reddet', decision: 'deny' }
]

const STATE: Record<SitePermissionDecision, string> = { allow: 'izinli', deny: 'reddedildi' }

/**
 * The "permissions of this site" menu (toolbar button). The user can decide
 * before a site asks — useful for sites that never ask because they already
 * read "blocked". `siteName` is the main process' own label of the active
 * tab's site.
 */
export function siteMenuTemplate(
  siteName: string,
  decisions: Readonly<Record<SitePermissionKind, SitePermissionDecision | null>>,
  inUse: readonly SitePermissionKind[],
  actions: SiteMenuActions
): SiteMenuItem[] {
  const items: SiteMenuItem[] = [{ label: `${siteName} için izinler`, enabled: false }]
  if (inUse.length > 0) {
    items.push({ label: `Bu sayfa şu an ${mediaNames(inUse)} kullanabilir`, enabled: false })
  }
  items.push({ type: 'separator' })
  for (const kind of SITE_PERMISSION_KINDS) {
    const current = decisions[kind]
    items.push({
      label: `${SITE_PERMISSION_NAMES[kind]}: ${current === null ? 'sorulur' : STATE[current]}`,
      submenu: CHOICES.map(({ label, decision }) => ({
        label,
        type: 'radio',
        checked: current === decision,
        click: () => {
          if (current !== decision) actions.decide(kind, decision)
        }
      }))
    })
  }
  items.push(
    { type: 'separator' },
    {
      label: 'Sayfayı yenile (değişiklik yenileyince geçerli olur)',
      click: () => {
        actions.reload()
      }
    }
  )
  return items
}

/** "kamerayı ve mikrofonu" — what a page was let use, for a sentence. */
export function mediaNames(kinds: readonly SitePermissionKind[]): string {
  const names: string[] = []
  if (kinds.includes('camera')) names.push('kamerayı')
  if (kinds.includes('microphone')) names.push('mikrofonu')
  return names.join(' ve ')
}
