import type { HistoryEntry } from '@shared/history'

const DAY_MS = 24 * 60 * 60 * 1000

function startOfDay(at: number): number {
  const date = new Date(at)
  date.setHours(0, 0, 0, 0)
  return date.getTime()
}

/** "Bugün", "Dün", or "12 Kasım 2026 Perşembe" (local time). */
export function dayLabel(at: number, now: number): string {
  const days = Math.round((startOfDay(now) - startOfDay(at)) / DAY_MS)
  if (days === 0) return 'Bugün'
  if (days === 1) return 'Dün'
  return new Intl.DateTimeFormat('tr-TR', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    weekday: 'long'
  }).format(at)
}

/** "09:05" (local time). */
export function timeLabel(at: number): string {
  const date = new Date(at)
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
}

/** "example.com" for a list row; the address itself when it cannot be read. */
export function hostLabel(url: string): string {
  try {
    return new URL(url).host.replace(/^www\./, '')
  } catch {
    return url
  }
}

export interface HistoryDay {
  label: string
  entries: HistoryEntry[]
}

/** Visits (newest first) grouped by day, in the same order. */
export function groupByDay(entries: readonly HistoryEntry[], now: number): HistoryDay[] {
  const days: HistoryDay[] = []
  for (const entry of entries) {
    const label = dayLabel(entry.visitedAt, now)
    const last = days.at(-1)
    if (last?.label === label) last.entries.push(entry)
    else days.push({ label, entries: [entry] })
  }
  return days
}
