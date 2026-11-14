/**
 * Gives a recorded WebM a duration. Chromium's MediaRecorder writes a live
 * stream: the Segment "Info" has no Duration, so players show no length and
 * seeking is poor. Before the first bytes are written, an 8-byte Duration
 * (0 for now) is put into Info; when the recording ends only those 8 bytes
 * are overwritten in the file (no rewrite of a large file). Pure, unit tested.
 *
 * EBML (Matroska/WebM) in short: every element is ID, size, data. IDs and
 * sizes are "variable size integers" whose first byte tells their length.
 */

const EBML_ID = 0x1a45dfa3
const SEGMENT_ID = 0x18538067
const INFO_ID = 0x1549a966
const CLUSTER_ID = 0x1f43b675
const TIMECODE_SCALE_ID = 0x2ad7b1
const DURATION_ID = 0x4489

/** Matroska's default: one tick = 1 ms. */
const DEFAULT_TIMECODE_SCALE_NS = 1_000_000

/** Duration element with an 8-byte float of 0: ID 0x4489, size 8. */
const DURATION_ELEMENT = [0x44, 0x89, 0x88, 0, 0, 0, 0, 0, 0, 0, 0] as const
const DURATION_HEADER_BYTES = 3

export interface PreparedHeader {
  /** The first piece of the file, now with a Duration in Info. */
  bytes: Uint8Array
  /** Where in the file the Duration's 8-byte float is (to fill in at the end). */
  durationOffset: number
  /** Nanoseconds per tick of the file's timestamps. */
  timecodeScaleNs: number
}

interface Vint {
  value: number
  length: number
  /** All value bits set: "unknown size" (a live stream's Segment / Cluster). */
  unknown: boolean
}

/** Not enough bytes yet to read this; "bad" means it can never be read. */
type Read = Vint | 'short' | 'bad'

/** Reads an element ID (the length marker bit stays part of the ID). */
function readId(bytes: Uint8Array, at: number): Read {
  const first = bytes[at]
  if (first === undefined) return 'short'
  if (first === 0) return 'bad'
  const length = Math.clz32(first) - 23
  if (length > 4) return 'bad'
  if (at + length > bytes.length) return 'short'
  let value = 0
  for (let i = 0; i < length; i++) value = value * 256 + (bytes[at + i] ?? 0)
  return { value, length, unknown: false }
}

/** Reads an element size (the length marker bit removed). */
function readSize(bytes: Uint8Array, at: number): Read {
  const first = bytes[at]
  if (first === undefined) return 'short'
  if (first === 0) return 'bad'
  const length = Math.clz32(first) - 23
  if (length > 8) return 'bad'
  if (at + length > bytes.length) return 'short'
  let value = first & (0xff >> length)
  let allOnes = value === 0xff >> length
  for (let i = 1; i < length; i++) {
    const byte = bytes[at + i] ?? 0
    value = value * 256 + byte
    if (byte !== 0xff) allOnes = false
  }
  return { value, length, unknown: allOnes }
}

/** What a failed read means for the file's start. */
function failure(read: 'short' | 'bad'): typeof INCOMPLETE | null {
  return read === 'short' ? INCOMPLETE : null
}

/** A size written in exactly `length` bytes; null when it does not fit. */
function encodeSize(value: number, length: number): number[] | null {
  // All-ones is reserved for "unknown", hence the - 1.
  if (value < 0 || value >= 2 ** (7 * length) - 1) return null
  const out: number[] = []
  let rest = value
  for (let i = 0; i < length; i++) {
    out.unshift(rest % 256)
    rest = Math.floor(rest / 256)
  }
  out[0] = (out[0] ?? 0) | (0x80 >> (length - 1))
  return out
}

function readUint(bytes: Uint8Array, at: number, length: number): number {
  let value = 0
  for (let i = 0; i < length; i++) value = value * 256 + (bytes[at + i] ?? 0)
  return value
}

/** The start of the file is not complete yet: wait for the next piece. */
export const INCOMPLETE = 'incomplete'

/**
 * Adds a Duration placeholder to the Info of the start of a WebM. Returns
 * INCOMPLETE when Info has not fully arrived yet (MediaRecorder's first piece
 * can be just a few bytes), and null when the bytes do not look like the
 * start of a MediaRecorder WebM (then they are written unchanged and the file
 * simply has no duration).
 */
export function prepareWebmHeader(bytes: Uint8Array): PreparedHeader | typeof INCOMPLETE | null {
  const ebml = readId(bytes, 0)
  if (typeof ebml === 'string') return failure(ebml)
  if (ebml.value !== EBML_ID) return null
  const ebmlSize = readSize(bytes, ebml.length)
  if (typeof ebmlSize === 'string') return failure(ebmlSize)
  if (ebmlSize.unknown) return null
  const segmentAt = ebml.length + ebmlSize.length + ebmlSize.value
  const segment = readId(bytes, segmentAt)
  if (typeof segment === 'string') return failure(segment)
  if (segment.value !== SEGMENT_ID) return null
  const segmentSize = readSize(bytes, segmentAt + segment.length)
  if (typeof segmentSize === 'string') return failure(segmentSize)
  const segmentSizeAt = segmentAt + segment.length
  const segmentEnd = segmentSize.unknown
    ? bytes.length
    : Math.min(bytes.length, segmentSizeAt + segmentSize.length + segmentSize.value)

  let at = segmentSizeAt + segmentSize.length
  while (at < segmentEnd) {
    const id = readId(bytes, at)
    if (typeof id === 'string') return failure(id)
    if (id.value === CLUSTER_ID) return null
    const size = readSize(bytes, at + id.length)
    if (typeof size === 'string') return failure(size)
    if (size.unknown) return null
    const dataAt = at + id.length + size.length
    const dataEnd = dataAt + size.value
    if (dataEnd > bytes.length) return INCOMPLETE
    if (id.value === INFO_ID) {
      return withDuration(bytes, {
        sizeAt: at + id.length,
        size,
        dataAt,
        dataEnd,
        segmentSizeAt,
        segmentSize
      })
    }
    at = dataEnd
  }
  // Ran out of bytes before Info, or a known-size Segment ended without one.
  const segmentDeclaredEnd = segmentSizeAt + segmentSize.length + segmentSize.value
  return segmentSize.unknown || segmentDeclaredEnd > bytes.length ? INCOMPLETE : null
}

function withDuration(
  bytes: Uint8Array,
  info: {
    sizeAt: number
    size: Vint
    dataAt: number
    dataEnd: number
    segmentSizeAt: number
    segmentSize: Vint
  }
): PreparedHeader | null {
  let timecodeScaleNs = DEFAULT_TIMECODE_SCALE_NS
  for (let at = info.dataAt; at < info.dataEnd;) {
    const id = readId(bytes, at)
    if (typeof id === 'string') return null
    const size = readSize(bytes, at + id.length)
    if (typeof size === 'string' || size.unknown) return null
    const dataAt = at + id.length + size.length
    if (dataAt + size.value > info.dataEnd) return null
    // Already has a duration: nothing to add (only an 8-byte one can be filled in).
    if (id.value === DURATION_ID) {
      if (size.value !== 8) return null
      return { bytes, durationOffset: dataAt, timecodeScaleNs }
    }
    if (id.value === TIMECODE_SCALE_ID && size.value >= 1 && size.value <= 6) {
      timecodeScaleNs = readUint(bytes, dataAt, size.value) || DEFAULT_TIMECODE_SCALE_NS
    }
    at = dataAt + size.value
  }

  const added = DURATION_ELEMENT.length
  const infoSize = encodeSize(info.size.value + added, info.size.length)
  if (!infoSize) return null
  let segmentSize: number[] | null = null
  if (!info.segmentSize.unknown) {
    segmentSize = encodeSize(info.segmentSize.value + added, info.segmentSize.length)
    if (!segmentSize) return null
  }

  const out = new Uint8Array(bytes.length + added)
  out.set(bytes.subarray(0, info.dataEnd), 0)
  out.set(infoSize, info.sizeAt)
  if (segmentSize) out.set(segmentSize, info.segmentSizeAt)
  out.set(DURATION_ELEMENT, info.dataEnd)
  out.set(bytes.subarray(info.dataEnd), info.dataEnd + added)
  return {
    bytes: out,
    durationOffset: info.dataEnd + DURATION_HEADER_BYTES,
    timecodeScaleNs
  }
}

/** The 8 bytes to write at durationOffset: the length in the file's ticks. */
export function encodeDuration(durationMs: number, timecodeScaleNs: number): Uint8Array {
  const ticks = (Math.max(0, durationMs) * 1_000_000) / timecodeScaleNs
  const out = new Uint8Array(8)
  new DataView(out.buffer).setFloat64(0, ticks, false)
  return out
}
