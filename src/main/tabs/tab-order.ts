/**
 * Pure tab-order rules (no Electron), so they can be unit tested.
 * `ids` is always the visible left-to-right order of the tabs.
 */

/**
 * Which tab becomes active when `closedId` closes: the tab to its right, or
 * the one to its left when it was the last (Chrome behaviour). Null when no
 * tab is left.
 */
export function activeAfterClose(ids: readonly number[], closedId: number): number | null {
  const index = ids.indexOf(closedId)
  const rest = ids.filter((id) => id !== closedId)
  if (rest.length === 0) return null
  if (index === -1) return rest[0] ?? null
  return rest[Math.min(index, rest.length - 1)] ?? null
}

/** Moves `id` to position `toIndex` (clamped to the valid range). */
export function moveTo(ids: readonly number[], id: number, toIndex: number): number[] {
  const from = ids.indexOf(id)
  if (from === -1) return [...ids]
  const rest = ids.filter((other) => other !== id)
  const target = Math.max(0, Math.min(Math.trunc(toIndex), rest.length))
  rest.splice(target, 0, id)
  return rest
}

/** The tab `step` positions away from `activeId`, wrapping around (Ctrl+Tab). */
export function cycle(
  ids: readonly number[],
  activeId: number | null,
  step: number
): number | null {
  if (ids.length === 0) return null
  const index = activeId === null ? -1 : ids.indexOf(activeId)
  if (index === -1) return ids[0] ?? null
  const next = (((index + step) % ids.length) + ids.length) % ids.length
  return ids[next] ?? null
}

/** Ctrl+1..8 picks that position, Ctrl+9 always the last tab. */
export function idForNumberKey(ids: readonly number[], digit: number): number | null {
  if (!Number.isInteger(digit) || digit < 1 || digit > 9) return null
  if (digit === 9) return ids[ids.length - 1] ?? null
  return ids[digit - 1] ?? null
}

/**
 * Where a tab opened from `openerId` goes: right after the opener and after
 * the tabs it already opened (so links opened one by one stay in order).
 * Returns the insert position; the end when the opener is gone.
 */
export function insertIndexForChild(
  tabs: readonly { id: number; openerId: number | null }[],
  openerId: number
): number {
  const openerIndex = tabs.findIndex((tab) => tab.id === openerId)
  if (openerIndex === -1) return tabs.length
  let index = openerIndex + 1
  while (index < tabs.length && tabs[index]?.openerId === openerId) index++
  return index
}

/** Small stack of recently closed tab addresses (Ctrl+Shift+T). */
export class ClosedTabStack {
  private readonly urls: string[] = []

  constructor(private readonly limit = 25) {}

  push(url: string): void {
    if (url === '') return
    this.urls.push(url)
    if (this.urls.length > this.limit) this.urls.shift()
  }

  pop(): string | null {
    return this.urls.pop() ?? null
  }

  get size(): number {
    return this.urls.length
  }

  clear(): void {
    this.urls.length = 0
  }
}
