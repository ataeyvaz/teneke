import { createHash } from 'node:crypto'
import { access, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { zstdDecompressSync } from 'node:zlib'
import type { TranslationPair } from '@shared/translation'
import { MODEL_FILES, type ModelFile, type ModelFileType, type PinnedFile } from './model-catalog'

export type ModelFiles = Record<ModelFileType, Uint8Array>

export type Fetch = (url: string, init: { headers: Record<string, string> }) => Promise<Response>

/**
 * Mozilla's CDN answers "406 Not Acceptable" to browser user agents that
 * contain "Chrome" (ours does, for site compatibility). Model downloads
 * therefore say honestly what they are.
 */
export function modelRequestHeaders(appVersion: string): Record<string, string> {
  return { 'User-Agent': `Teneke/${appVersion} (translation models)` }
}

function sha256(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex')
}

/** True when the unpacked bytes are exactly the pinned file. */
export function matchesUnpacked(bytes: Uint8Array, pin: PinnedFile): boolean {
  return bytes.byteLength === pin.decompressedSize && sha256(bytes) === pin.decompressedSha256
}

/**
 * Checks a compressed (zstd) file against its pin and unpacks it. Throws when
 * anything does not match; decompression is capped at the pinned size, so a
 * hostile file cannot blow up memory.
 */
export function unpackPinned(compressed: Uint8Array, pin: PinnedFile): Uint8Array {
  if (compressed.byteLength !== pin.size || sha256(compressed) !== pin.sha256) {
    throw new Error('Compressed file does not match its pinned hash')
  }
  const unpacked = new Uint8Array(
    zstdDecompressSync(compressed, { maxOutputLength: pin.decompressedSize })
  )
  if (!matchesUnpacked(unpacked, pin))
    throw new Error('Unpacked file does not match its pinned hash')
  return unpacked
}

/** Reads a response body, refusing more than `limit` bytes. */
async function readLimited(response: Response, limit: number): Promise<Uint8Array> {
  const declared = Number(response.headers.get('content-length') ?? '0')
  if (declared > limit) throw new Error(`Download too large (${String(declared)} bytes)`)
  const reader: ReadableStreamDefaultReader<Uint8Array> | undefined = response.body?.getReader()
  if (!reader) throw new Error('Download has no body')
  const chunks: Uint8Array[] = []
  let total = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    total += value.byteLength
    if (total > limit) {
      await reader.cancel()
      throw new Error('Download larger than expected')
    }
    chunks.push(value)
  }
  const bytes = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.byteLength
  }
  return bytes
}

export interface ModelStoreOptions {
  /** Profile folder for the unpacked models. */
  directory: string
  /** Cookieless services session fetch. */
  fetch: Fetch
  /** App version for the download user agent. */
  appVersion: string
  /** Tests: other pinned files. */
  catalog?: Record<TranslationPair, readonly ModelFile[]>
}

/**
 * Language models for on-device translation. Downloaded once from Mozilla's
 * CDN, checked against the pinned hashes, kept unpacked in the profile and
 * checked again on every load.
 */
export class ModelStore {
  private readonly pending = new Map<TranslationPair, Promise<ModelFiles>>()

  private readonly catalog: Record<TranslationPair, readonly ModelFile[]>

  constructor(private readonly options: ModelStoreOptions) {
    this.catalog = options.catalog ?? MODEL_FILES
  }

  private pathOf(pair: TranslationPair, fileType: ModelFileType): string {
    return join(this.options.directory, `${pair}.${fileType}.bin`)
  }

  /** The files of a language pair; downloads what is missing or broken. */
  files(pair: TranslationPair): Promise<ModelFiles> {
    const running = this.pending.get(pair)
    if (running) return running
    const job = this.load(pair).finally(() => this.pending.delete(pair))
    this.pending.set(pair, job)
    return job
  }

  /** True when every file of the pair is on disk (not checked; `files` checks). */
  async isDownloaded(pair: TranslationPair): Promise<boolean> {
    for (const file of this.catalog[pair]) {
      try {
        await access(this.pathOf(pair, file.fileType))
      } catch {
        return false
      }
    }
    return true
  }

  private async load(pair: TranslationPair): Promise<ModelFiles> {
    await mkdir(this.options.directory, { recursive: true })
    const files: Partial<ModelFiles> = {}
    for (const file of this.catalog[pair]) {
      const path = this.pathOf(pair, file.fileType)
      files[file.fileType] =
        (await this.readStored(path, file)) ?? (await this.download(path, file))
    }
    return files as ModelFiles
  }

  private async readStored(path: string, pin: PinnedFile): Promise<Uint8Array | null> {
    let bytes: Uint8Array
    try {
      bytes = new Uint8Array(await readFile(path))
    } catch {
      return null
    }
    if (matchesUnpacked(bytes, pin)) return bytes
    console.warn(`[translation] Stored model ${path} is damaged; downloading it again`)
    await rm(path, { force: true })
    return null
  }

  private async download(path: string, file: ModelFile): Promise<Uint8Array> {
    const response = await this.options.fetch(file.url, {
      headers: modelRequestHeaders(this.options.appVersion)
    })
    if (!response.ok) throw new Error(`Model download failed: HTTP ${String(response.status)}`)
    const unpacked = unpackPinned(await readLimited(response, file.size), file)
    const temporary = `${path}.part`
    await writeFile(temporary, unpacked)
    await rename(temporary, path)
    return unpacked
  }
}
