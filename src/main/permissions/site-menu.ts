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
  /** Opens the last pop-up the page was not allowed to open. */
  openBlockedPopup(): void
}

/** Pop-ups the page tried to open without a click. */
export interface BlockedPopups {
  blocked: number
  /** Where the last one wanted to go (a site label), if it can still be opened. */
  lastHost: string | null
}

interface Choice {
  label: string
  decision: SitePermissionDecision | null
}

const CHOICES: readonly Choice[] = [
  { label: 'Sor (varsayılan)', decision: null },
  { label: 'Her zaman izin ver', decision: 'allow' },
  { label: 'Reddet', decision: 'deny' }
]

/** Pop-ups are never asked about: without a click they are blocked unless allowed. */
const POPUP_CHOICES: readonly Choice[] = [
  { label: 'Tıklamadan açılanları engelle (varsayılan)', decision: null },
  { label: 'Her zaman izin ver', decision: 'allow' }
]

const STATE: Record<SitePermissionDecision, string> = { allow: 'izinli', deny: 'reddedildi' }

function stateOf(kind: SitePermissionKind, decision: SitePermissionDecision | null): string {
  if (kind === 'popups') return decision === 'allow' ? 'izinli' : 'tıklamadan açılanlar engellenir'
  return decision === null ? 'sorulur' : STATE[decision]
}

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
  popups: BlockedPopups,
  actions: SiteMenuActions
): SiteMenuItem[] {
  const items: SiteMenuItem[] = [{ label: `${siteName} için izinler`, enabled: false }]
  if (inUse.length > 0) {
    items.push({ label: `Bu sayfa şu an ${mediaNames(inUse)} kullanabilir`, enabled: false })
  }
  if (popups.blocked > 0) {
    items.push(
      { type: 'separator' },
      { label: `Bu sayfa ${String(popups.blocked)} açılır pencere açmak istedi`, enabled: false }
    )
    if (popups.lastHost !== null && popups.lastHost !== '') {
      items.push({
        label: `Engellenen pencereyi aç: ${popups.lastHost}`,
        click: () => {
          actions.openBlockedPopup()
        }
      })
    }
  }
  items.push({ type: 'separator' })
  for (const kind of SITE_PERMISSION_KINDS) {
    const current = decisions[kind]
    const choices = kind === 'popups' ? POPUP_CHOICES : CHOICES
    // A stored "deny" for pop-ups is the same as the default: blocked.
    const chosen = kind === 'popups' && current === 'deny' ? null : current
    items.push({
      label: `${SITE_PERMISSION_NAMES[kind]}: ${stateOf(kind, current)}`,
      submenu: choices.map(({ label, decision }) => ({
        label,
        type: 'radio',
        checked: chosen === decision,
        click: () => {
          if (chosen !== decision) actions.decide(kind, decision)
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
