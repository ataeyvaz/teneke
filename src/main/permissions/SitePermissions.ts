import type { PermissionAnswer, SitePermissionKind } from '@shared/permissions'
import type { SitePermissionMemory } from './PermissionStore'

/** A question waiting for the user's answer. */
export interface PermissionPrompt {
  id: number
  /** The tab (its webContents id) that asked. */
  tabId: number
  /** The page's origin, as main saw it. Never taken from the page or the UI. */
  site: string
  /** Only what is not decided yet. */
  kinds: SitePermissionKind[]
}

/** Whoever shows the question to the user (the browser UI; wired in main). */
export interface PermissionPresenter {
  show(prompt: PermissionPrompt): void
  dismiss(promptId: number): void
  /** What the page of some tab was let use (camera, microphone) changed. */
  usageChanged?(): void
}

interface Pending extends PermissionPrompt {
  done: (granted: boolean) => void
}

/** Questions open at once across all tabs; more are denied (a flood is not a real need). */
export const MAX_OPEN_PROMPTS = 20

/**
 * Site permission decisions for one browsing session (camera, microphone,
 * notifications, clipboard reading). No Electron imports; unit tested.
 *
 * Order of every decision:
 *  1. a remembered "Reddet" for any requested kind denies the whole request;
 *  2. kinds remembered as allowed, or allowed "this time" in this tab, pass;
 *  3. whatever is left is asked — one question per tab at a time;
 *  4. no answer is a denial: leaving the page or closing the tab denies
 *     without remembering anything, and so does having nobody to ask.
 */
export class SitePermissions {
  private readonly pending = new Map<number, Pending>()
  /** "Bu sefer izin ver": tab -> site -> kinds; gone when the tab closes. */
  private readonly once = new Map<number, Map<string, Set<SitePermissionKind>>>()
  /**
   * Camera / microphone the page of each tab was let use since it loaded.
   * Chromium does not tell us whether the device is on right now, so this
   * means "may be using", not "is using".
   */
  private readonly inUse = new Map<number, Set<SitePermissionKind>>()
  private presenter: PermissionPresenter | null = null
  private nextId = 1

  constructor(private readonly memory: SitePermissionMemory) {}

  /** Without a presenter nothing can be asked, so undecided requests are denied. */
  setPresenter(presenter: PermissionPresenter | null): void {
    this.presenter = presenter
  }

  /** The synchronous answer: is every one of `kinds` allowed right now? Never asks. */
  isGranted(tabId: number | null, site: string, kinds: readonly SitePermissionKind[]): boolean {
    if (site === '' || kinds.length === 0) return false
    return kinds.every((kind) => this.state(tabId, site, kind) === 'allow')
  }

  /**
   * A page in tab `tabId` wants `kinds`. `done` is called exactly once, now or
   * when the user answers.
   */
  request(
    tabId: number,
    site: string,
    kinds: readonly SitePermissionKind[],
    answered: (granted: boolean) => void
  ): void {
    const done = (granted: boolean): void => {
      // Recorded first: it must be known even if the page is already gone.
      if (granted) this.noteUse(tabId, kinds)
      answered(granted)
    }
    if (site === '' || kinds.length === 0) {
      done(false)
      return
    }
    const states = kinds.map((kind) => this.state(tabId, site, kind))
    if (states.includes('deny')) {
      done(false)
      return
    }
    const undecided = kinds.filter((_kind, index) => states[index] === null)
    if (undecided.length === 0) {
      done(true)
      return
    }
    const refusal = this.cannotAsk(tabId)
    if (refusal || !this.presenter) {
      console.info(`[permissions] Denied without asking (${refusal ?? 'no question bar'}): ${site}`)
      done(false)
      return
    }
    const prompt: Pending = { id: this.nextId++, tabId, site, kinds: [...new Set(undecided)], done }
    this.pending.set(prompt.id, prompt)
    this.presenter.show({ id: prompt.id, tabId, site, kinds: [...prompt.kinds] })
  }

  /**
   * The user's answer to question `promptId`. Returns false when there is no
   * such open question (already answered, or the page went away).
   */
  answer(promptId: number, answer: PermissionAnswer): boolean {
    const prompt = this.pending.get(promptId)
    if (!prompt) return false
    if (answer === 'allow-once') {
      let sites = this.once.get(prompt.tabId)
      if (!sites) {
        sites = new Map()
        this.once.set(prompt.tabId, sites)
      }
      const kinds = sites.get(prompt.site) ?? new Set<SitePermissionKind>()
      for (const kind of prompt.kinds) kinds.add(kind)
      sites.set(prompt.site, kinds)
    } else {
      const decision = answer === 'allow-always' ? 'allow' : 'deny'
      for (const kind of prompt.kinds) this.memory.set(prompt.site, kind, decision)
    }
    this.close(prompt, answer !== 'deny')
    return true
  }

  /** The tab's page is going away (navigation): an open question is denied, nothing is remembered. */
  cancelTab(tabId: number): void {
    for (const prompt of [...this.pending.values()]) {
      if (prompt.tabId === tabId) this.close(prompt, false)
    }
    if (this.inUse.delete(tabId)) this.presenter?.usageChanged?.()
  }

  /** The page in `tabId` (or a frame it handed the feature to) was just let use `kinds`. */
  noteUse(tabId: number, kinds: readonly SitePermissionKind[]): void {
    const media = kinds.filter((kind) => kind === 'camera' || kind === 'microphone')
    const known = this.inUse.get(tabId) ?? new Set<SitePermissionKind>()
    const before = known.size
    for (const kind of media) known.add(kind)
    if (known.size === before) return
    this.inUse.set(tabId, known)
    this.presenter?.usageChanged?.()
  }

  /** Camera / microphone the current page of the tab was let use (camera first). */
  mediaInUse(tabId: number): SitePermissionKind[] {
    const known = this.inUse.get(tabId)
    if (!known) return []
    return (['camera', 'microphone'] as const).filter((kind) => known.has(kind))
  }

  /** The tab closed: like cancelTab, and its "this time" permissions are forgotten. */
  forgetTab(tabId: number): void {
    this.cancelTab(tabId)
    this.once.delete(tabId)
  }

  /** Open questions, oldest first. */
  openPrompts(): PermissionPrompt[] {
    return [...this.pending.values()].map(({ id, tabId, site, kinds }) => ({
      id,
      tabId,
      site,
      kinds: [...kinds]
    }))
  }

  private state(
    tabId: number | null,
    site: string,
    kind: SitePermissionKind
  ): 'allow' | 'deny' | null {
    const stored = this.memory.get(site, kind)
    if (stored) return stored
    if (tabId !== null && this.once.get(tabId)?.get(site)?.has(kind)) return 'allow'
    return null
  }

  private cannotAsk(tabId: number): string | null {
    if (this.pending.size >= MAX_OPEN_PROMPTS) return 'too many open questions'
    for (const prompt of this.pending.values()) {
      if (prompt.tabId === tabId) return 'this tab already has an open question'
    }
    return null
  }

  private close(prompt: Pending, granted: boolean): void {
    this.pending.delete(prompt.id)
    try {
      prompt.done(granted)
    } catch (error) {
      // The page that asked may be gone; the decision itself is already recorded.
      console.warn('[permissions] Could not deliver a permission answer:', error)
    }
    this.presenter?.dismiss(prompt.id)
  }
}
