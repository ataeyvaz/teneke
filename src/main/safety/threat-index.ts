/**
 * Compact, on-device lookup for the deceptive / malicious site lists. Pure
 * (node:crypto only), unit tested.
 *
 * Hundreds of thousands of host names would take tens of megabytes as text;
 * each is kept as a 64-bit fingerprint (the start of its SHA-256) in a sorted
 * array instead (~3.5 MB for 450 000 names) and found by binary search. Two
 * different names sharing a fingerprint is about as likely as a one in a
 * hundred thousand billion chance per lookup.
 */
import { createHash } from 'node:crypto'

export type ThreatIndex = BigUint64Array

export const EMPTY_INDEX: ThreatIndex = new BigUint64Array(0)

/** Longest host name accepted from a list. */
const MAX_HOST_LENGTH = 253
/** A host name: labels of at most 63 characters, at least one dot. */
const HOST =
  /^[a-z0-9_](?:[a-z0-9_-]{0,61}[a-z0-9_])?(?:\.[a-z0-9_](?:[a-z0-9_-]{0,61}[a-z0-9_])?)+$/

/** The form a host is compared in: lower case, no trailing dot, no "www.". */
export function hostKey(host: string): string {
  const lower = host.toLowerCase().replace(/\.$/, '')
  return lower.startsWith('www.') ? lower.slice(4) : lower
}

export function fingerprint(host: string): bigint {
  return createHash('sha256').update(hostKey(host)).digest().readBigUInt64BE(0)
}

/**
 * Host names from a domain list: one per line, "#" comments, an optional
 * hosts-file prefix ("0.0.0.0 example.com"). Anything that is not a plain
 * host name is skipped.
 */
export function parseDomainList(text: string): string[] {
  const hosts: string[] = []
  for (const raw of text.split('\n')) {
    const line = raw.trim()
    if (line === '' || line.startsWith('#') || line.startsWith('!')) continue
    const parts = line.split(/\s+/)
    const name =
      (parts.length > 1 && /^(?:0\.0\.0\.0|127\.0\.0\.1)$/.test(parts[0] ?? '')
        ? parts[1]
        : parts[0]) ?? ''
    const host = hostKey(name)
    if (host.length <= MAX_HOST_LENGTH && HOST.test(host)) hosts.push(host)
  }
  return hosts
}

/** A sorted index without duplicates. */
export function buildIndex(fingerprints: Iterable<bigint>): ThreatIndex {
  const index = BigUint64Array.from(fingerprints).sort()
  let size = 0
  for (let i = 0; i < index.length; i++) {
    const value = index[i] ?? 0n
    if (size === 0 || value !== index[size - 1]) index[size++] = value
  }
  return index.slice(0, size)
}

export function indexHas(index: ThreatIndex, value: bigint): boolean {
  let low = 0
  let high = index.length - 1
  while (low <= high) {
    const mid = (low + high) >>> 1
    const at = index[mid] ?? 0n
    if (at === value) return true
    if (at < value) low = mid + 1
    else high = mid - 1
  }
  return false
}

/** An index read back from its file; null when the bytes cannot be one. */
export function indexFromBytes(bytes: Buffer): ThreatIndex | null {
  if (bytes.length % 8 !== 0) return null
  const index = new BigUint64Array(bytes.length / 8)
  for (let i = 0; i < index.length; i++) index[i] = bytes.readBigUInt64LE(i * 8)
  for (let i = 1; i < index.length; i++) {
    if ((index[i - 1] ?? 0n) >= (index[i] ?? 0n)) return null
  }
  return index
}

export function indexToBytes(index: ThreatIndex): Buffer {
  const bytes = Buffer.alloc(index.length * 8)
  index.forEach((value, i) => bytes.writeBigUInt64LE(value, i * 8))
  return bytes
}
