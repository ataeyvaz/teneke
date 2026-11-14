import type { RecordingResult } from '@shared/capture'
import type { Rect } from '@shared/ipc'
import {
  areaInVideo,
  CHUNK_INTERVAL_MS,
  evenSize,
  fitInside,
  RECORDING_MIME_TYPES,
  VIDEO_BITS_PER_SECOND
} from './recording'

const FAILED: RecordingResult = { ok: false, fileName: null, limit: null }
const BACKGROUND = '#171717'
const FRAME_INTERVAL_MS = 1000 / 30

export interface PageRecorderOptions {
  /** Include the system sound (Windows: everything the computer plays). */
  audio: boolean
  /** The current page area (it follows resizes, layout changes, fullscreen). */
  area: () => Rect
  /** The recording ended by itself (time or size limit, capture lost) and was saved. */
  onEnded: (result: RecordingResult) => void
}

/**
 * Records the page area of this window. The main process grants exactly one
 * capture of the window's own picture after recordStart; the window video is
 * cut to the page area on a canvas (the browser's bars are left out), encoded
 * as WebM and sent to main piece by piece. Main writes and finishes the file.
 */
export class PageRecorder {
  private stopping: Promise<RecordingResult> | null = null
  private sending: Promise<void> = Promise.resolve()
  private startedAt = 0
  private drawTimer: ReturnType<typeof setInterval> | undefined
  private limitTimer: ReturnType<typeof setTimeout> | undefined
  /** Drawing goes on while a stop waits for the encoder's first output. */
  private drawing = true
  /** The encoder has given at least one piece of video. */
  private gotData = false

  private constructor(
    private readonly options: PageRecorderOptions,
    private readonly stream: MediaStream,
    private readonly video: HTMLVideoElement,
    private readonly canvas: HTMLCanvasElement,
    private readonly recorder: MediaRecorder,
    /** The time limit main gave (main refuses pieces after it, too). */
    readonly limitMs: number
  ) {}

  /** Starts recording; null when it could not start (logged). */
  static async start(options: PageRecorderOptions): Promise<PageRecorder | null> {
    const started = await window.teneke.recordStart(options.audio)
    if (!started) return null
    let stream: MediaStream | null = null
    try {
      stream = await navigator.mediaDevices.getDisplayMedia({
        video: { frameRate: { ideal: 30 } },
        // System sound as it is: no voice-call processing.
        audio: options.audio
          ? {
              echoCancellation: false,
              noiseSuppression: false,
              autoGainControl: false,
              channelCount: 2
            }
          : false
      })
      const video = document.createElement('video')
      video.muted = true
      video.srcObject = stream
      await video.play()
      const crop = areaInVideo(options.area(), windowSize(), videoSize(video))
      if (!crop) throw new Error('The page area is empty')
      const canvas = document.createElement('canvas')
      canvas.width = evenSize(crop.width)
      canvas.height = evenSize(crop.height)
      // Frames are pushed by hand (requestFrame after each drawing): a canvas
      // stream otherwise only takes a frame when this UI repaints, and a
      // still UI would give the encoder nothing (an empty video).
      const output = canvas.captureStream(0)
      for (const track of stream.getAudioTracks()) output.addTrack(track)
      const mimeType = RECORDING_MIME_TYPES.find((type) => MediaRecorder.isTypeSupported(type))
      const recorder = new MediaRecorder(output, {
        mimeType,
        videoBitsPerSecond: VIDEO_BITS_PER_SECOND,
        audioBitsPerSecond: 128_000
      })
      const self = new PageRecorder(options, stream, video, canvas, recorder, started.limitMs)
      self.begin()
      return self
    } catch (error) {
      console.error('[ui] Recording could not start:', error)
      for (const track of stream?.getTracks() ?? []) track.stop()
      // Main removes the empty file.
      await window.teneke.recordStop(0).catch(() => undefined)
      return null
    }
  }

  /** Milliseconds since the recording started. */
  elapsed(): number {
    return performance.now() - this.startedAt
  }

  /** Stops and lets main finish the file (safe to call more than once). */
  stop(): Promise<RecordingResult> {
    this.stopping ??= this.finish()
    return this.stopping
  }

  private begin(): void {
    const context = this.canvas.getContext('2d', { alpha: false })
    const frames = this.recorder.stream.getVideoTracks()[0] as
      CanvasCaptureMediaStreamTrack | undefined
    const draw = (): void => {
      if (!this.drawing || !context) return
      const crop = areaInVideo(this.options.area(), windowSize(), videoSize(this.video))
      context.fillStyle = BACKGROUND
      context.fillRect(0, 0, this.canvas.width, this.canvas.height)
      if (crop) {
        const to = fitInside(crop, this.canvas)
        context.drawImage(
          this.video,
          crop.x,
          crop.y,
          crop.width,
          crop.height,
          to.x,
          to.y,
          to.width,
          to.height
        )
      }
      frames?.requestFrame()
    }
    // A steady 30 frames a second, not only when the window picture changes:
    // Windows sends no new picture while nothing moves, and the video would
    // otherwise have gaps (or be empty when nothing moved at all). Main keeps
    // the UI's timers running while recording (background throttling off).
    draw()
    this.drawTimer = setInterval(draw, FRAME_INTERVAL_MS)

    this.recorder.ondataavailable = (event): void => {
      const piece = event.data
      if (piece.size === 0) return
      this.gotData = true
      this.sending = this.sending.then(async () => {
        try {
          const accepted = await window.teneke.recordChunk(
            new Uint8Array(await piece.arrayBuffer())
          )
          if (!accepted) this.endBySelf()
        } catch (error) {
          console.error('[ui] A recording piece could not be sent:', error)
          this.endBySelf()
        }
      })
    }
    // The window picture went away (e.g. the capture was ended by the system).
    for (const track of this.stream.getVideoTracks()) {
      track.addEventListener('ended', () => {
        this.endBySelf()
      })
    }
    this.startedAt = performance.now()
    this.recorder.start(CHUNK_INTERVAL_MS)
    // The chosen length: the recording stops and is saved by itself.
    this.limitTimer = setTimeout(() => {
      this.endBySelf()
    }, this.limitMs)
  }

  /** Asks the encoder for its output until the first piece comes (bounded). */
  private async waitForFirstData(): Promise<void> {
    for (let waited = 0; waited < FIRST_DATA_WAIT_MS; waited += FIRST_DATA_POLL_MS) {
      if (this.gotData || this.recorder.state !== 'recording') return
      this.recorder.requestData()
      await delay(FIRST_DATA_POLL_MS)
    }
    console.warn('[ui] The video encoder gave nothing; the recording may be empty')
  }

  private endBySelf(): void {
    if (this.stopping) return
    void this.stop().then(this.options.onEnded)
  }

  private async finish(): Promise<RecordingResult> {
    const duration = this.elapsed()
    clearTimeout(this.limitTimer)
    // The VP9 encoder can take over a second to start on a busy computer;
    // a recording stopped before its first output would be empty.
    if (!this.gotData) await this.waitForFirstData()
    this.drawing = false
    clearInterval(this.drawTimer)
    if (this.recorder.state !== 'inactive') {
      const stopped = new Promise<void>((resolve) => {
        this.recorder.addEventListener(
          'stop',
          () => {
            resolve()
          },
          { once: true }
        )
      })
      this.recorder.stop()
      await stopped
    }
    // The last piece arrives with 'stop'; wait until every piece reached main.
    await this.sending
    for (const track of this.stream.getTracks()) track.stop()
    this.video.srcObject = null
    try {
      return await window.teneke.recordStop(duration)
    } catch (error) {
      console.error('[ui] Finishing the recording failed:', error)
      return FAILED
    }
  }
}

const FIRST_DATA_WAIT_MS = 3000
const FIRST_DATA_POLL_MS = 200

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms)
  })
}

function windowSize(): { width: number; height: number } {
  return { width: window.innerWidth, height: window.innerHeight }
}

function videoSize(video: HTMLVideoElement): { width: number; height: number } {
  return { width: video.videoWidth, height: video.videoHeight }
}
