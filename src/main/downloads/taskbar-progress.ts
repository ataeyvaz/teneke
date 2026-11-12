import type { DownloadEntry } from '@shared/ipc'

export interface TaskbarProgress {
  /** 0..1; -1 removes the bar; >1 with 'indeterminate'. */
  progress: number
  mode: 'none' | 'normal' | 'paused' | 'indeterminate'
}

/** Progress of all running downloads together, for the Windows taskbar icon. */
export function taskbarProgress(list: readonly DownloadEntry[]): TaskbarProgress {
  const running = list.filter((d) => d.status === 'progressing' || d.status === 'paused')
  if (running.length === 0) return { progress: -1, mode: 'none' }
  // One file of unknown size: no honest percentage for the whole.
  if (running.some((d) => d.totalBytes <= 0)) return { progress: 2, mode: 'indeterminate' }
  const total = running.reduce((sum, d) => sum + d.totalBytes, 0)
  const received = running.reduce((sum, d) => sum + Math.min(d.receivedBytes, d.totalBytes), 0)
  return {
    progress: received / total,
    mode: running.every((d) => d.status === 'paused') ? 'paused' : 'normal'
  }
}
