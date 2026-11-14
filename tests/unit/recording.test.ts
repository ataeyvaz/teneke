import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { encodeDuration, INCOMPLETE, prepareWebmHeader } from '../../src/main/capture/webm-duration'
import { ScreenRecorder, type RecorderUi } from '../../src/main/capture/ScreenRecorder'
import {
  DISPLAY_CAPTURE_GRANT_MS,
  DisplayCaptureGate
} from '../../src/main/permissions/display-capture-gate'
import { recordChunkArgs, recordStopArgs } from '../../src/main/ipc/schemas'
import { recordingLimitMs, RECORDING_LIMIT_TEST_ENV } from '../../src/main/capture/capture-files'
import { parseSetting } from '../../src/main/settings/settings-schema'
import { DEFAULT_SETTINGS, RECORDING_LIMIT_MINUTES } from '../../src/shared/settings'
import { MAX_RECORDING_CHUNK_BYTES, MAX_RECORDING_DURATION_MS } from '../../src/shared/capture'
import {
  areaInVideo,
  evenSize,
  fitInside,
  formatElapsed,
  recordingNotice
} from '../../src/renderer/src/lib/recording'

/**
 * The start of a real MediaRecorder WebM (Electron 45): EBML header, live
 * Segment (unknown size), Info (TimecodeScale, MuxingApp, WritingApp), then
 * the beginning of Tracks and a Cluster.
 */
const CHROME_START = Buffer.from(
  '1a45dfa39f4286810142f7810142f2810442f381084282847765626d42878104' +
    '428581021853806701ffffffffffffff1549a966992ad7b1830f42404d808643' +
    '68726f6d655741864368726f6d65' +
    '1654ae6b84aabbccdd' + // Tracks (4 bytes of made-up content)
    '1f43b67501ffffffffffffff', // Cluster, live
  'hex'
)
const INFO_SIZE_AT = 52 // the byte after Info's ID
const INFO_END = 78 // where Tracks starts

function readDuration(bytes: Uint8Array, offset: number): number {
  return new DataView(bytes.buffer, bytes.byteOffset).getFloat64(offset, false)
}

describe('WebM duration', () => {
  it('adds an 8-byte Duration at the end of Info and grows Info by its size', () => {
    const prepared = prepareWebmHeader(CHROME_START)
    if (prepared === null || prepared === INCOMPLETE) throw new Error('not prepared')
    expect(prepared.bytes.length).toBe(CHROME_START.length + 11)
    expect(prepared.bytes[INFO_SIZE_AT]).toBe(0x80 | (25 + 11))
    expect([...prepared.bytes.subarray(INFO_END, INFO_END + 3)]).toEqual([0x44, 0x89, 0x88])
    expect(prepared.durationOffset).toBe(INFO_END + 3)
    expect(prepared.timecodeScaleNs).toBe(1_000_000)
    // Everything after Info is unchanged, just moved.
    expect(Buffer.from(prepared.bytes.subarray(INFO_END + 11))).toEqual(
      CHROME_START.subarray(INFO_END)
    )
  })

  it('writes the duration in the file’s ticks', () => {
    expect(readDuration(encodeDuration(2500, 1_000_000), 0)).toBe(2500)
    expect(readDuration(encodeDuration(2500, 1_000), 0)).toBe(2_500_000)
    expect(readDuration(encodeDuration(-5, 1_000_000), 0)).toBe(0)
  })

  it('waits for more bytes when the start arrives in small pieces', () => {
    // MediaRecorder's first piece can be a single byte.
    for (const length of [1, 4, 5, 20, 36, 44, 50, 65, 77]) {
      expect(prepareWebmHeader(CHROME_START.subarray(0, length))).toBe(INCOMPLETE)
    }
    expect(prepareWebmHeader(CHROME_START.subarray(0, INFO_END))).not.toBe(INCOMPLETE)
  })

  it('gives up on bytes that are not a MediaRecorder WebM', () => {
    expect(prepareWebmHeader(Buffer.from('89504e470d0a1a0a', 'hex'))).toBeNull() // PNG
    expect(prepareWebmHeader(Buffer.from([0x00, 0x01, 0x02]))).toBeNull()
    // A Cluster before any Info: no place for a duration.
    const noInfo = Buffer.concat([CHROME_START.subarray(0, 48), CHROME_START.subarray(INFO_END)])
    expect(prepareWebmHeader(noInfo)).toBeNull()
  })

  it('reuses an existing 8-byte Duration instead of adding a second one', () => {
    const prepared = prepareWebmHeader(CHROME_START)
    if (prepared === null || prepared === INCOMPLETE) throw new Error('not prepared')
    const again = prepareWebmHeader(prepared.bytes)
    if (again === null || again === INCOMPLETE) throw new Error('not prepared')
    expect(again.bytes.length).toBe(prepared.bytes.length)
    expect(again.durationOffset).toBe(prepared.durationOffset)
  })
})

describe('DisplayCaptureGate', () => {
  it('grants one capture to the view it was opened for, within the time limit', () => {
    let now = 1000
    const gate = new DisplayCaptureGate(() => now)
    expect(gate.isOpen(7)).toBe(false)
    expect(gate.take(7)).toBeNull()

    gate.open(7, { sourceId: 'window:1:0', audio: true })
    expect(gate.isOpen(8)).toBe(false)
    expect(gate.take(8)).toBeNull()
    expect(gate.isOpen(7)).toBe(true)
    // The permission check does not use the grant up; the capture does.
    expect(gate.isOpen(7)).toBe(true)
    expect(gate.take(7)).toEqual({ sourceId: 'window:1:0', audio: true })
    expect(gate.take(7)).toBeNull()
    expect(gate.isOpen(7)).toBe(false)

    gate.open(7, { sourceId: 'window:1:0', audio: false })
    now += DISPLAY_CAPTURE_GRANT_MS + 1
    expect(gate.isOpen(7)).toBe(false)
    expect(gate.take(7)).toBeNull()
  })

  it('can be closed before it is used', () => {
    const gate = new DisplayCaptureGate()
    gate.open(3, { sourceId: 'window:1:0', audio: false })
    gate.close(3)
    expect(gate.take(3)).toBeNull()
  })
})

describe('ScreenRecorder', () => {
  let videos: string
  let gate: DisplayCaptureGate
  let ui: RecorderUi & { throttling: boolean[]; destroyed: boolean }
  let saved: string[]
  let clock: number
  let limitMs: number

  const recorder = (maxBytes?: number): ScreenRecorder =>
    new ScreenRecorder({
      ui,
      gate,
      sourceId: () => 'window:42:0',
      videosDir: () => videos,
      onSaved: (path) => saved.push(path),
      limitMs: () => limitMs,
      now: () => new Date(clock),
      ...(maxBytes === undefined ? {} : { maxBytes })
    })

  const files = (): string[] => {
    try {
      return readdirSync(join(videos, 'Teneke'))
    } catch {
      return []
    }
  }

  beforeEach(() => {
    videos = mkdtempSync(join(tmpdir(), 'teneke-rec-test-'))
    gate = new DisplayCaptureGate()
    saved = []
    limitMs = 60_000
    clock = new Date(2026, 10, 14, 10, 5, 7).getTime()
    ui = {
      id: 5,
      destroyed: false,
      throttling: [],
      isDestroyed() {
        return this.destroyed
      },
      setBackgroundThrottling(allowed) {
        this.throttling.push(allowed)
      }
    }
  })

  afterEach(() => {
    rmSync(videos, { recursive: true, force: true })
  })

  it('opens the gate for its own UI and window, and writes a file with a duration', async () => {
    const rec = recorder()
    expect(await rec.start(true)).toEqual({ limitMs: 60_000 })
    expect(rec.isRecording).toBe(true)
    expect(ui.throttling).toEqual([false])
    expect(gate.take(5)).toEqual({ sourceId: 'window:42:0', audio: true })

    // The start arrives byte by byte at first (as MediaRecorder may send it).
    expect(await rec.chunk(CHROME_START.subarray(0, 1))).toBe(true)
    expect(await rec.chunk(CHROME_START.subarray(1))).toBe(true)
    expect(await rec.chunk(Buffer.from([1, 2, 3]))).toBe(true)
    clock += 3000
    const result = await rec.stop(2400)
    expect(result).toEqual({ ok: true, fileName: 'Teneke 2026-11-14 10.05.07.webm', limit: null })
    expect(ui.throttling).toEqual([false, true])
    expect(rec.isRecording).toBe(false)

    const bytes = readFileSync(join(videos, 'Teneke', 'Teneke 2026-11-14 10.05.07.webm'))
    expect(bytes.length).toBe(CHROME_START.length + 11 + 3)
    expect(readDuration(bytes, INFO_END + 3)).toBe(2400)
    expect([...bytes.subarray(-3)]).toEqual([1, 2, 3])
    expect(saved).toEqual([join(videos, 'Teneke', 'Teneke 2026-11-14 10.05.07.webm')])
  })

  it('caps the reported duration by the time that really passed', async () => {
    const rec = recorder()
    await rec.start(false)
    await rec.chunk(CHROME_START)
    clock += 1000
    await rec.stop(50_000)
    const bytes = readFileSync(join(videos, 'Teneke', files()[0] ?? ''))
    expect(readDuration(bytes, INFO_END + 3)).toBe(1000)
  })

  it('refuses a second recording while one runs, and never overwrites a file', async () => {
    const first = recorder()
    expect(await first.start(false)).not.toBeNull()
    expect(await first.start(false)).toBeNull()
    await first.chunk(CHROME_START)
    await first.stop(10)
    const second = recorder()
    expect(await second.start(false)).not.toBeNull()
    await second.chunk(CHROME_START)
    const result = await second.stop(10)
    expect(result.fileName).toBe('Teneke 2026-11-14 10.05.07 (1).webm')
    expect(files().sort()).toEqual([
      'Teneke 2026-11-14 10.05.07 (1).webm',
      'Teneke 2026-11-14 10.05.07.webm'
    ])
  })

  it('leaves no file when nothing was recorded, and closes the unused gate', async () => {
    const rec = recorder()
    await rec.start(false)
    expect(await rec.stop(0)).toEqual({ ok: false, fileName: null, limit: null })
    expect(files()).toEqual([])
    expect(gate.isOpen(5)).toBe(false)
    expect(saved).toEqual([])
  })

  it('stops taking pieces at the size limit and says the video was cut off', async () => {
    const rec = recorder(CHROME_START.length + 20)
    await rec.start(false)
    expect(await rec.chunk(CHROME_START)).toBe(true)
    expect(await rec.chunk(new Uint8Array(30))).toBe(false)
    expect(await rec.chunk(new Uint8Array(1))).toBe(false)
    const result = await rec.stop(100)
    expect(result.ok).toBe(true)
    expect(result.limit).toBe('size')
  })

  it('stops at the time limit even if the UI keeps sending', async () => {
    limitMs = 10_000
    const rec = recorder()
    await rec.start(false)
    expect(await rec.chunk(CHROME_START)).toBe(true)
    // Late pieces right after the limit are still taken (the UI's last ones)...
    clock += 12_000
    expect(await rec.chunk(new Uint8Array(4))).toBe(true)
    // ...but not long after it.
    clock += 4_000
    expect(await rec.chunk(new Uint8Array(4))).toBe(false)
    const result = await rec.stop(16_000)
    expect(result.limit).toBe('time')
    // The video says it is as long as the limit.
    const bytes = readFileSync(join(videos, 'Teneke', files()[0] ?? ''))
    expect(readDuration(bytes, INFO_END + 3)).toBe(10_000)
  })

  it('says "time limit" when the UI stopped it at the limit', async () => {
    limitMs = 5_000
    const rec = recorder()
    await rec.start(false)
    await rec.chunk(CHROME_START)
    clock += 5_100
    expect((await rec.stop(5_000)).limit).toBe('time')
  })

  it('reads the limit when a recording starts', async () => {
    limitMs = 60_000
    const rec = recorder()
    expect(await rec.start(false)).toEqual({ limitMs: 60_000 })
    limitMs = 1_000
    await rec.chunk(CHROME_START)
    clock += 30_000
    expect(await rec.chunk(new Uint8Array(1))).toBe(true)
    await rec.stop(30_000)
  })

  it('ignores pieces without a recording', async () => {
    expect(await recorder().chunk(CHROME_START)).toBe(false)
    expect(await recorder().stop(5)).toEqual({ ok: false, fileName: null, limit: null })
  })

  it('keeps what was recorded when the UI goes away mid-recording', async () => {
    const rec = recorder()
    await rec.start(false)
    await rec.chunk(CHROME_START)
    clock += 1500
    ui.destroyed = true
    rec.abandon()
    await expect.poll(() => saved.length).toBe(1)
    const bytes = readFileSync(join(videos, 'Teneke', files()[0] ?? ''))
    expect(readDuration(bytes, INFO_END + 3)).toBe(1500)
    // A destroyed view is not touched.
    expect(ui.throttling).toEqual([false])
  })
})

describe('recording IPC arguments', () => {
  it('accepts bytes within the size limit and a duration', () => {
    expect(recordChunkArgs.safeParse([new Uint8Array(10)]).success).toBe(true)
    expect(recordChunkArgs.safeParse([Buffer.from([1])]).success).toBe(true)
    expect(recordStopArgs.safeParse([0]).success).toBe(true)
    expect(recordStopArgs.safeParse([MAX_RECORDING_DURATION_MS]).success).toBe(true)
  })

  it.each([
    [[]],
    [[new Uint8Array(0)]],
    [[new Uint8Array(MAX_RECORDING_CHUNK_BYTES + 1)]],
    [['C:\\Windows\\x.webm']],
    [[[1, 2, 3]]],
    [[new Uint8Array(1), 'extra']]
  ])('rejects chunk %#', (args) => {
    expect(recordChunkArgs.safeParse(args).success).toBe(false)
  })

  it.each([[[-1]], [[Number.NaN]], [[Infinity]], [[MAX_RECORDING_DURATION_MS + 1]], [['5']], [[]]])(
    'rejects duration %#',
    (args) => {
      expect(recordStopArgs.safeParse(args).success).toBe(false)
    }
  )
})

describe('recording time limit', () => {
  it('comes from the setting; the e2e override only in development builds', () => {
    expect(recordingLimitMs(10, true, {})).toBe(600_000)
    expect(recordingLimitMs(10, false, { [RECORDING_LIMIT_TEST_ENV]: '2500' })).toBe(2500)
    expect(recordingLimitMs(10, true, { [RECORDING_LIMIT_TEST_ENV]: '2500' })).toBe(600_000)
    expect(recordingLimitMs(1, false, { [RECORDING_LIMIT_TEST_ENV]: 'x' })).toBe(60_000)
  })

  it('accepts only the offered lengths as a setting', () => {
    for (const minutes of RECORDING_LIMIT_MINUTES) {
      expect(parseSetting('recordingLimitMinutes', minutes).ok).toBe(true)
    }
    for (const bad of [0, 2, 61, -1, 1.5, '10', null, 1e9]) {
      expect(parseSetting('recordingLimitMinutes', bad).ok).toBe(false)
    }
    expect(DEFAULT_SETTINGS.recordingLimitMinutes).toBe(10)
  })
})

describe('recording helpers (UI)', () => {
  it('maps the page area to video pixels', () => {
    const area = { x: 0, y: 84, width: 1280, height: 716 }
    expect(areaInVideo(area, { width: 1280, height: 800 }, { width: 1600, height: 1000 })).toEqual({
      x: 0,
      y: 105,
      width: 1600,
      height: 895
    })
    expect(areaInVideo(area, { width: 0, height: 800 }, { width: 1, height: 1 })).toBeNull()
    expect(areaInVideo(area, { width: 1280, height: 800 }, { width: 0, height: 0 })).toBeNull()
    // Never outside the video.
    expect(
      areaInVideo(
        { x: 100, y: 100, width: 5000, height: 5000 },
        { width: 200, height: 200 },
        { width: 200, height: 200 }
      )
    ).toEqual({ x: 100, y: 100, width: 100, height: 100 })
  })

  it('fits a picture without stretching it', () => {
    expect(fitInside({ width: 100, height: 50 }, { width: 100, height: 100 })).toEqual({
      x: 0,
      y: 25,
      width: 100,
      height: 50
    })
    expect(fitInside({ width: 50, height: 50 }, { width: 100, height: 50 })).toEqual({
      x: 25,
      y: 0,
      width: 50,
      height: 50
    })
  })

  it('keeps video sizes even', () => {
    expect(evenSize(895)).toBe(894)
    expect(evenSize(1600)).toBe(1600)
    expect(evenSize(1)).toBe(2)
  })

  it('shows the time like a clock', () => {
    expect(formatElapsed(0)).toBe('0:00')
    expect(formatElapsed(7_900)).toBe('0:07')
    expect(formatElapsed(754_000)).toBe('12:34')
    expect(formatElapsed(3_723_000)).toBe('1:02:03')
  })

  it('tells where the video went', () => {
    expect(recordingNotice({ ok: true, fileName: 'Teneke 1.webm', limit: null })).toBe(
      'Kaydedildi: Videolar\\Teneke\\Teneke 1.webm'
    )
    expect(recordingNotice({ ok: true, fileName: 'a.webm', limit: 'size' })).toContain('boyut')
    expect(recordingNotice({ ok: true, fileName: 'a.webm', limit: 'time' })).toContain('süre doldu')
    expect(recordingNotice({ ok: false, fileName: null, limit: null })).toBe('Video kaydedilemedi')
  })
})
