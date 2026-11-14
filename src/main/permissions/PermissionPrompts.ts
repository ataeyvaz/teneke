import {
  PERMISSION_ARM_MS,
  type PermissionAnswer,
  type PermissionPromptView
} from '@shared/permissions'
import { siteOf } from './permission-policy'
import type { PermissionPresenter, PermissionPrompt, SitePermissions } from './SitePermissions'

/** Longest site name the question bar shows; longer ones keep their end. */
export const MAX_SITE_LABEL_LENGTH = 48

/**
 * How a site is named in the question bar. `site` is an origin as main saw
 * it. HTTPS sites show their host; anything else keeps its scheme so an
 * unencrypted page is recognisable. A very long name keeps its END: the part
 * that says whose site it is ("….evil.example") must never be cut off.
 */
export function siteLabel(site: string): string {
  if (siteOf(site) === '') return ''
  const { protocol, host } = new URL(site)
  const label = protocol === 'https:' ? host : `${protocol}//${host}`
  return label.length <= MAX_SITE_LABEL_LENGTH
    ? label
    : `…${label.slice(label.length - MAX_SITE_LABEL_LENGTH + 1)}`
}

/**
 * The question a window shows: the oldest open one of a tab that is on
 * screen, the active tab's first (`shownTabIds` is in that order). Questions
 * of background tabs wait until their tab is looked at.
 */
export function pickPrompt(
  open: readonly PermissionPrompt[],
  shownTabIds: readonly number[]
): PermissionPrompt | null {
  for (const tabId of shownTabIds) {
    const prompt = open.find((candidate) => candidate.tabId === tabId)
    if (prompt) return prompt
  }
  return null
}

export function promptView(prompt: PermissionPrompt): PermissionPromptView {
  return { id: prompt.id, site: siteLabel(prompt.site), kinds: [...prompt.kinds] }
}

/** The question a window has on screen, and since when. */
export interface ShownPrompt {
  id: number
  shownAt: number
}

/**
 * May the answer for question `promptId` be accepted? Only for the question
 * that is on screen, and only once its buttons were usable.
 */
export function acceptsAnswer(shown: ShownPrompt | null, promptId: number, now: number): boolean {
  return shown !== null && shown.id === promptId && now - shown.shownAt >= PERMISSION_ARM_MS
}

/**
 * Connects SitePermissions to the windows: every window is told when the set
 * of open questions changes and shows the one that belongs to its visible
 * tab. No Electron imports.
 */
export class PermissionPrompts implements PermissionPresenter {
  private readonly listeners = new Set<() => void>()

  constructor(private readonly site: SitePermissions) {
    site.setPresenter(this)
  }

  show(): void {
    this.emit()
  }

  dismiss(): void {
    this.emit()
  }

  /** Open questions of all tabs, oldest first. */
  open(): PermissionPrompt[] {
    return this.site.openPrompts()
  }

  answer(promptId: number, answer: PermissionAnswer): boolean {
    return this.site.answer(promptId, answer)
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  private emit(): void {
    for (const listener of [...this.listeners]) {
      try {
        listener()
      } catch (error) {
        console.error('[permissions] A window could not update its question bar:', error)
      }
    }
  }
}
