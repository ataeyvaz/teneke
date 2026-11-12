import type { DownloadEntry } from '@shared/ipc'

/** Display helpers for the downloads panel (Turkish, Windows-style units). */

const UNITS = ['B', 'KB', 'MB', 'GB', 'TB']

/** 1536 → "1,5 KB"; 12_900_000 → "12,3 MB" (1024-based, like Windows Explorer). */
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '?'
  let value = bytes
  let unit = 0
  while (value >= 1024 && unit < UNITS.length - 1) {
    value /= 1024
    unit++
  }
  const digits = unit === 0 || value >= 100 ? 0 : 1
  return `${value.toLocaleString('tr-TR', { maximumFractionDigits: digits })} ${UNITS[unit] ?? ''}`
}

/** 5 → "5 sn"; 65 → "1 dk 5 sn"; 3720 → "1 sa 2 dk". */
export function formatDuration(totalSeconds: number): string {
  if (!Number.isFinite(totalSeconds) || totalSeconds < 0) return '?'
  const seconds = Math.round(totalSeconds)
  const hours = Math.floor(seconds / 3600)
  const minutes = Math.floor((seconds % 3600) / 60)
  const rest = seconds % 60
  if (hours > 0) return `${String(hours)} sa ${String(minutes)} dk`
  if (minutes > 0) return `${String(minutes)} dk ${String(rest)} sn`
  return `${String(rest)} sn`
}

/** 0..1, or null when the size is unknown. */
export function progressOf(entry: DownloadEntry): number | null {
  if (entry.status === 'completed') return 1
  if (entry.totalBytes <= 0) return null
  return Math.min(1, entry.receivedBytes / entry.totalBytes)
}

/** Seconds left at the current speed; null when it cannot be said. */
export function remainingSeconds(entry: DownloadEntry): number | null {
  if (entry.status !== 'progressing' || entry.totalBytes <= 0 || entry.bytesPerSecond <= 0) {
    return null
  }
  return Math.max(0, entry.totalBytes - entry.receivedBytes) / entry.bytesPerSecond
}

/** Seconds since the download started (until it ended). */
export function elapsedSeconds(entry: DownloadEntry, now: number): number {
  return Math.max(0, ((entry.endedAt ?? now) - entry.startedAt) / 1000)
}

export function isRunning(entry: DownloadEntry): boolean {
  return entry.status === 'progressing' || entry.status === 'paused'
}

/** "12,3 MB / 48 MB" (or just what arrived when the size is unknown). */
export function sizeText(entry: DownloadEntry): string {
  if (entry.status === 'completed') {
    return formatBytes(entry.totalBytes > 0 ? entry.totalBytes : entry.receivedBytes)
  }
  if (entry.totalBytes <= 0) return `${formatBytes(entry.receivedBytes)} / boyut bilinmiyor`
  return `${formatBytes(entry.receivedBytes)} / ${formatBytes(entry.totalBytes)}`
}

/** The second line of a row: what is happening right now. */
export function statusText(entry: DownloadEntry, now: number): string {
  const elapsed = `geçen ${formatDuration(elapsedSeconds(entry, now))}`
  switch (entry.status) {
    case 'progressing': {
      const parts = [sizeText(entry)]
      if (entry.bytesPerSecond > 0) parts.push(`${formatBytes(entry.bytesPerSecond)}/sn`)
      const left = remainingSeconds(entry)
      parts.push(left === null ? 'kalan süre hesaplanıyor' : `kalan ${formatDuration(left)}`)
      parts.push(elapsed)
      return parts.join(' · ')
    }
    case 'paused':
      return `Duraklatıldı · ${sizeText(entry)} · ${elapsed}`
    case 'awaiting':
      return 'Program dosyası: tutmak ya da silmek için açılan pencereye bak'
    case 'completed':
      return `Tamamlandı · ${sizeText(entry)} · ${formatDuration(elapsedSeconds(entry, now))} sürdü`
    case 'cancelled':
      return 'İptal edildi'
    case 'interrupted':
      return entry.canResume
        ? 'Kesildi · devam ettirilebilir'
        : 'Kesildi (bağlantı ya da disk sorunu)'
    case 'deleted':
      return 'Silindi (program dosyası tutulmadı)'
  }
}

/**
 * Progress of all running downloads together (toolbar ring): 0..1, null when
 * a size is unknown, undefined when nothing is running.
 */
export function overallProgress(list: readonly DownloadEntry[]): number | null | undefined {
  const running = list.filter(isRunning)
  if (running.length === 0) return undefined
  if (running.some((d) => d.totalBytes <= 0)) return null
  const total = running.reduce((sum, d) => sum + d.totalBytes, 0)
  const received = running.reduce((sum, d) => sum + Math.min(d.receivedBytes, d.totalBytes), 0)
  return received / total
}
