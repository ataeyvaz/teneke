import type { ReadingEntry } from '@shared/reading-list'

/** The list in two parts, each newest first (main already sends them in that order). */
export function splitReading(entries: readonly ReadingEntry[]): {
  unread: ReadingEntry[]
  read: ReadingEntry[]
} {
  return {
    unread: entries.filter((entry) => !entry.read),
    read: entries.filter((entry) => entry.read)
  }
}

const DAY_MS = 24 * 60 * 60 * 1000

/** "bugün eklendi", "dün eklendi", "5 gün önce eklendi", "12.03.2026'da eklendi". */
export function addedLabel(addedAt: number, now: number): string {
  const startOfToday = new Date(now)
  startOfToday.setHours(0, 0, 0, 0)
  const today = startOfToday.getTime()
  if (addedAt >= today) return 'bugün eklendi'
  if (addedAt >= today - DAY_MS) return 'dün eklendi'
  const days = Math.ceil((today - addedAt) / DAY_MS)
  if (days <= 7) return `${String(days)} gün önce eklendi`
  return `${new Date(addedAt).toLocaleDateString('tr-TR')} tarihinde eklendi`
}

/** Unread pages, for the toolbar button's number ("99+" above 99); null at 0. */
export function unreadBadge(entries: readonly ReadingEntry[]): string | null {
  const count = entries.filter((entry) => !entry.read).length
  if (count === 0) return null
  return count > 99 ? '99+' : String(count)
}
