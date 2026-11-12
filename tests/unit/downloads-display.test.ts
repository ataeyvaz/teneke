import { describe, expect, it } from 'vitest'
import type { DownloadEntry } from '../../src/shared/ipc'
import {
  elapsedSeconds,
  formatBytes,
  formatDuration,
  overallProgress,
  progressOf,
  remainingSeconds,
  sizeText,
  statusText
} from '../../src/renderer/src/lib/downloads'

const MB = 1024 * 1024

function entry(overrides: Partial<DownloadEntry> = {}): DownloadEntry {
  return {
    id: 1,
    fileName: 'a.zip',
    source: 'example.com',
    status: 'progressing',
    receivedBytes: 12 * MB,
    totalBytes: 48 * MB,
    bytesPerSecond: 2 * MB,
    startedAt: 1_000_000,
    endedAt: null,
    isProgram: false,
    canResume: false,
    ...overrides
  }
}

describe('formatBytes', () => {
  it.each([
    [0, '0 B'],
    [512, '512 B'],
    [1536, '1,5 KB'],
    [12.34 * MB, '12,3 MB'],
    [150 * MB, '150 MB'],
    [2.5 * 1024 * MB, '2,5 GB'],
    [-1, '?'],
    [Number.NaN, '?']
  ])('%d → %s', (bytes, expected) => {
    expect(formatBytes(bytes)).toBe(expected)
  })
})

describe('formatDuration', () => {
  it.each([
    [0, '0 sn'],
    [5.4, '5 sn'],
    [65, '1 dk 5 sn'],
    [3720, '1 sa 2 dk'],
    [-3, '?'],
    [Number.POSITIVE_INFINITY, '?']
  ])('%d → %s', (seconds, expected) => {
    expect(formatDuration(seconds)).toBe(expected)
  })
})

describe('download numbers', () => {
  it('progress, remaining and elapsed time', () => {
    const e = entry()
    expect(progressOf(e)).toBe(0.25)
    expect(remainingSeconds(e)).toBe(18) // 36 MB left at 2 MB/s
    expect(elapsedSeconds(e, 1_030_000)).toBe(30)
    expect(elapsedSeconds({ ...e, endedAt: 1_010_000 }, 9_999_999)).toBe(10)
  })

  it('cannot tell the remaining time without a size or speed', () => {
    expect(remainingSeconds(entry({ totalBytes: 0 }))).toBeNull()
    expect(remainingSeconds(entry({ bytesPerSecond: 0 }))).toBeNull()
    expect(remainingSeconds(entry({ status: 'paused' }))).toBeNull()
    expect(progressOf(entry({ totalBytes: 0 }))).toBeNull()
  })

  it('size text', () => {
    expect(sizeText(entry())).toBe('12 MB / 48 MB')
    expect(sizeText(entry({ totalBytes: 0 }))).toBe('12 MB / boyut bilinmiyor')
    expect(sizeText(entry({ status: 'completed', receivedBytes: 48 * MB }))).toBe('48 MB')
  })

  it('status line shows size, speed, remaining and elapsed time', () => {
    expect(statusText(entry(), 1_030_000)).toBe(
      '12 MB / 48 MB · 2 MB/sn · kalan 18 sn · geçen 30 sn'
    )
    expect(statusText(entry({ bytesPerSecond: 0 }), 1_030_000)).toBe(
      '12 MB / 48 MB · kalan süre hesaplanıyor · geçen 30 sn'
    )
    expect(statusText(entry({ status: 'paused' }), 1_030_000)).toBe(
      'Duraklatıldı · 12 MB / 48 MB · geçen 30 sn'
    )
    expect(
      statusText(entry({ status: 'completed', receivedBytes: 48 * MB, endedAt: 1_065_000 }), 0)
    ).toBe('Tamamlandı · 48 MB · 1 dk 5 sn sürdü')
  })

  it('overall progress of running downloads', () => {
    expect(overallProgress([])).toBeUndefined()
    expect(overallProgress([entry({ status: 'completed' })])).toBeUndefined()
    expect(overallProgress([entry(), entry({ receivedBytes: 36 * MB })])).toBe(0.5)
    expect(overallProgress([entry(), entry({ totalBytes: 0 })])).toBeNull()
  })
})
