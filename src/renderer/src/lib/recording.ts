import type { RecordingResult } from '@shared/capture'
import type { Rect } from '@shared/ipc'

interface Size {
  width: number
  height: number
}

/**
 * The page area inside the window's video, in video pixels. The video shows
 * the window's inside (no frame, no title bar) and this UI view covers the
 * whole window, so window DIP map to video pixels by a plain scale.
 */
export function areaInVideo(area: Rect, windowSize: Size, video: Size): Rect | null {
  if (windowSize.width <= 0 || windowSize.height <= 0) return null
  if (video.width <= 0 || video.height <= 0) return null
  const sx = video.width / windowSize.width
  const sy = video.height / windowSize.height
  const x = clamp(Math.round(area.x * sx), 0, video.width)
  const y = clamp(Math.round(area.y * sy), 0, video.height)
  const width = clamp(Math.round(area.width * sx), 0, video.width - x)
  const height = clamp(Math.round(area.height * sy), 0, video.height - y)
  return width > 0 && height > 0 ? { x, y, width, height } : null
}

/**
 * Where a picture of `source` size goes in a `target` frame without being
 * stretched (the page area may change size while recording: the video keeps
 * its size and the picture is fitted in, with dark bars).
 */
export function fitInside(source: Size, target: Size): Rect {
  const scale = Math.min(target.width / source.width, target.height / source.height)
  const width = Math.round(source.width * scale)
  const height = Math.round(source.height * scale)
  return {
    x: Math.floor((target.width - width) / 2),
    y: Math.floor((target.height - height) / 2),
    width,
    height
  }
}

/** Video encoders want even sizes (at least 2). */
export function evenSize(value: number): number {
  return Math.max(2, Math.floor(value / 2) * 2)
}

/** "0:07", "12:34", "1:02:03" shown next to the red dot. */
export function formatElapsed(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000))
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const seconds = String(total % 60).padStart(2, '0')
  return hours > 0
    ? `${String(hours)}:${String(minutes).padStart(2, '0')}:${seconds}`
    : `${String(minutes)}:${seconds}`
}

/** What the toolbar tells the user after a recording. */
export function recordingNotice(result: RecordingResult): string {
  if (!result.ok || result.fileName === null) return 'Video kaydedilemedi'
  const why =
    result.limit === 'time'
      ? ' (süre doldu, kayıt durdu)'
      : result.limit === 'size'
        ? ' (boyut sınırına ulaşıldı, kayıt durdu)'
        : ''
  return `Kaydedildi: Videolar\\Teneke\\${result.fileName}${why}`
}

/** WebM formats to try, best first (VP9 is smaller; VP8 is the fallback). */
export const RECORDING_MIME_TYPES = [
  'video/webm;codecs=vp9,opus',
  'video/webm;codecs=vp8,opus',
  'video/webm'
] as const

/** ~5 Mbit/s: sharp text at window sizes, about 2.2 GB per hour. */
export const VIDEO_BITS_PER_SECOND = 5_000_000
/** A piece goes to main every second (a crash loses at most that). */
export const CHUNK_INTERVAL_MS = 1000

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max)
}
