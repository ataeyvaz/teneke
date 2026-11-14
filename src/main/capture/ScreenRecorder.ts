import { existsSync } from 'node:fs'
import { mkdir, open, unlink, type FileHandle } from 'node:fs/promises'
import { join } from 'node:path'
import {
  MAX_RECORDING_BYTES,
  type RecordingLimit,
  type RecordingResult,
  type RecordingStarted
} from '@shared/capture'
import { uniquePath } from '../downloads/download-location'
import type { DisplayCaptureGate } from '../permissions/display-capture-gate'
import { CAPTURE_FOLDER_NAME, captureFileName } from './capture-files'
import { encodeDuration, INCOMPLETE, prepareWebmHeader, type PreparedHeader } from './webm-duration'

/** The parts of the UI view the recorder needs (a WebContents). */
export interface RecorderUi {
  readonly id: number
  isDestroyed(): boolean
  /** Off while recording: the UI keeps drawing frames even when hidden (HTML fullscreen). */
  setBackgroundThrottling(allowed: boolean): void
}

export interface ScreenRecorderOptions {
  ui: RecorderUi
  gate: DisplayCaptureGate
  /** The window's own picture (BaseWindow.getMediaSourceId()). */
  sourceId: () => string
  /** The user's Videos folder (app.getPath('videos')). */
  videosDir: () => string
  /** A recording was saved (for "Klasörde göster"). */
  onSaved: (path: string) => void
  /** The time limit chosen in the settings (read when a recording starts). */
  limitMs: () => number
  now?: () => Date
  maxBytes?: number
}

interface Recording {
  path: string
  file: FileHandle
  startedAt: number
  bytes: number
  /** undefined until the file's start arrived; null when it had no usable header. */
  header: PreparedHeader | null | undefined
  /** The file's start, held back until its Info is complete. */
  head: Uint8Array
  /** Pieces are written strictly in order. */
  writes: Promise<void>
  limitMs: number
  /** Why main stopped taking pieces, if it did. */
  limit: RecordingLimit
  failed: boolean
}

const FAILED: RecordingResult = { ok: false, fileName: null, limit: null }

/**
 * Pieces still arriving this long after the time limit are accepted (the UI
 * stops on its own timer; its last pieces come a moment later). After that
 * main refuses them, even if the UI never stops.
 */
const LIMIT_GRACE_MS = 5000

/** The file's start is held back at most this long while waiting for its Info. */
const MAX_HEAD_BYTES = 256 * 1024

/**
 * Screen recordings of one window. The UI records (only a renderer has
 * MediaRecorder) and streams the WebM to main; main alone opens, names,
 * limits and finishes the file in Videos\Teneke. A recording starts only
 * here: start() opens the permission gate for this UI view, once, briefly,
 * for this window's own picture.
 */
export class ScreenRecorder {
  private recording: Recording | null = null
  private starting = false
  private readonly now: () => Date
  private readonly maxBytes: number

  constructor(private readonly options: ScreenRecorderOptions) {
    this.now = options.now ?? ((): Date => new Date())
    this.maxBytes = options.maxBytes ?? MAX_RECORDING_BYTES
  }

  get isRecording(): boolean {
    return this.recording !== null
  }

  /**
   * Opens the file and lets the UI capture its window once. Null if busy or
   * failed; otherwise the time limit the UI must stop at.
   */
  async start(audio: boolean): Promise<RecordingStarted | null> {
    // Two quick clicks: the second waits for nothing and is refused.
    if (this.recording || this.starting) return null
    const { ui, gate } = this.options
    if (ui.isDestroyed()) return null
    const dir = join(this.options.videosDir(), CAPTURE_FOLDER_NAME)
    let file: FileHandle
    let path: string
    this.starting = true
    try {
      await mkdir(dir, { recursive: true })
      path = uniquePath(dir, captureFileName(this.now(), 'webm'), existsSync)
      // 'wx': never overwrite, even if a file appeared since uniquePath looked.
      file = await open(path, 'wx')
    } catch (error) {
      console.error('[record] Could not create the video file:', error)
      return null
    } finally {
      this.starting = false
    }
    this.recording = {
      path,
      file,
      startedAt: this.now().getTime(),
      bytes: 0,
      header: undefined,
      head: new Uint8Array(0),
      writes: Promise.resolve(),
      limitMs: this.options.limitMs(),
      limit: null,
      failed: false
    }
    gate.open(ui.id, { sourceId: this.options.sourceId(), audio })
    ui.setBackgroundThrottling(false)
    console.info('[record] Recording started:', path, audio ? '(with sound)' : '')
    return { limitMs: this.recording.limitMs }
  }

  /** Appends the next piece. False when there is no recording or the limit is reached. */
  async chunk(bytes: Uint8Array): Promise<boolean> {
    const rec = this.recording
    if (!rec || rec.failed || rec.limit) return false
    // The UI capture started: an unused grant must not linger.
    this.options.gate.close(this.options.ui.id)
    if (this.elapsed(rec) > rec.limitMs + LIMIT_GRACE_MS) {
      rec.limit = 'time'
      console.warn('[record] Time limit passed; recording stops')
      return false
    }
    if (rec.bytes + bytes.byteLength > this.maxBytes) {
      rec.limit = 'size'
      console.warn('[record] Size limit reached; recording stops')
      return false
    }
    let piece = bytes
    if (rec.header === undefined) {
      const head = concat(rec.head, bytes)
      const prepared = prepareWebmHeader(head)
      if (prepared === INCOMPLETE && head.byteLength < MAX_HEAD_BYTES) {
        rec.head = head
        return true
      }
      rec.head = new Uint8Array(0)
      if (prepared && prepared !== INCOMPLETE) {
        rec.header = prepared
        piece = prepared.bytes
      } else {
        rec.header = null
        piece = head
        console.warn('[record] Unexpected WebM start; the file will have no duration')
      }
    }
    this.write(rec, piece)
    await rec.writes
    return !rec.failed
  }

  /** Queues `piece` at the end of the file (pieces are written strictly in order). */
  private write(rec: Recording, piece: Uint8Array): void {
    const at = rec.bytes
    rec.bytes += piece.byteLength
    rec.writes = rec.writes.then(async () => {
      if (rec.failed) return
      try {
        await rec.file.write(piece, 0, piece.byteLength, at)
      } catch (error) {
        rec.failed = true
        console.error('[record] Writing the video failed:', error)
      }
    })
  }

  /**
   * Finishes the file: fills in the duration and closes it. The duration
   * the UI reports is capped by the time main itself saw pass.
   */
  async stop(durationMs: number): Promise<RecordingResult> {
    const rec = this.recording
    if (!rec) return FAILED
    this.recording = null
    const { ui, gate } = this.options
    gate.close(ui.id)
    if (!ui.isDestroyed()) ui.setBackgroundThrottling(true)
    const limit = rec.limit ?? (this.elapsed(rec) >= rec.limitMs ? 'time' : null)
    // A very short recording: its start may still be held back.
    if (rec.head.byteLength > 0) {
      this.write(rec, rec.head)
      rec.head = new Uint8Array(0)
    }
    await rec.writes
    try {
      if (rec.header && !rec.failed) {
        const shown = Math.min(durationMs, this.elapsed(rec), rec.limitMs)
        const duration = encodeDuration(shown, rec.header.timecodeScaleNs)
        await rec.file.write(duration, 0, duration.byteLength, rec.header.durationOffset)
      }
    } catch (error) {
      rec.failed = true
      console.error('[record] Writing the duration failed:', error)
    } finally {
      await rec.file.close().catch((error: unknown) => {
        console.error('[record] Closing the video failed:', error)
      })
    }
    if (rec.bytes === 0) {
      // Nothing was recorded (capture refused, stopped at once): no empty file.
      await unlink(rec.path).catch((error: unknown) => {
        console.warn('[record] Could not remove the empty video:', error)
      })
      return FAILED
    }
    console.info('[record] Recording saved:', rec.path, `${String(rec.bytes)} bytes`)
    this.options.onSaved(rec.path)
    const dir = join(this.options.videosDir(), CAPTURE_FOLDER_NAME)
    return {
      ok: !rec.failed,
      fileName: rec.path.slice(dir.length + 1),
      limit
    }
  }

  /** The UI reloaded or the window closes mid-recording: keep what was recorded. */
  abandon(): void {
    const rec = this.recording
    if (!rec) return
    void this.stop(this.elapsed(rec))
  }

  private elapsed(rec: Recording): number {
    return Math.max(0, this.now().getTime() - rec.startedAt)
  }
}

function concat(a: Uint8Array, b: Uint8Array): Uint8Array {
  if (a.byteLength === 0) return b
  const out = new Uint8Array(a.byteLength + b.byteLength)
  out.set(a, 0)
  out.set(b, a.byteLength)
  return out
}
