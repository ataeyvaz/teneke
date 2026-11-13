import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { zstdCompressSync } from 'node:zlib'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { TranslationPair } from '../../src/shared/translation'
import {
  ENGINE_FILE,
  MODEL_FILES,
  type ModelFile,
  type ModelFileType
} from '../../src/main/translation/model-catalog'
import { ModelStore, unpackPinned } from '../../src/main/translation/model-store'

const sha = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex')

/** A small pinned file made on the spot. */
function makeFile(fileType: ModelFileType, text: string): { pin: ModelFile; packed: Uint8Array } {
  const raw = new TextEncoder().encode(text)
  const packed = new Uint8Array(zstdCompressSync(raw))
  return {
    packed,
    pin: {
      fileType,
      url: `https://cdn.example/${fileType}.zst`,
      sha256: sha(packed),
      size: packed.byteLength,
      decompressedSha256: sha(raw),
      decompressedSize: raw.byteLength
    }
  }
}

const files = {
  model: makeFile('model', 'model bytes '.repeat(50)),
  lex: makeFile('lex', 'lex bytes'),
  vocab: makeFile('vocab', 'vocab bytes')
}
const catalog: Record<TranslationPair, readonly ModelFile[]> = {
  'en-tr': [files.model.pin, files.lex.pin, files.vocab.pin],
  'tr-en': []
}

let dir: string
let requests: string[]
let agents: string[]
let serve: (url: string) => Response

const fetchFake = (url: string, init: { headers: Record<string, string> }): Promise<Response> => {
  requests.push(url)
  agents.push(init.headers['User-Agent'] ?? '')
  return Promise.resolve(serve(url))
}
const byUrl = (url: string): Response => {
  const file = Object.values(files).find((f) => f.pin.url === url)
  return file ? new Response(file.packed) : new Response('missing', { status: 404 })
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'teneke-models-'))
  requests = []
  agents = []
  serve = byUrl
})
afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
})

describe('pinned files', () => {
  it('the bundled engine matches its pin (and unpacks)', () => {
    const packed = new Uint8Array(
      readFileSync(join('src', 'main', 'translation', 'vendor', 'bergamot-translator.wasm.zst'))
    )
    const wasm = unpackPinned(packed, ENGINE_FILE)
    expect(wasm.byteLength).toBe(ENGINE_FILE.decompressedSize)
    // WebAssembly magic number "\0asm".
    expect([...wasm.slice(0, 4)]).toEqual([0, 0x61, 0x73, 0x6d])
  })

  it('every language pair has a model, a shortlist and a vocabulary from Mozilla over https', () => {
    for (const pair of ['en-tr', 'tr-en'] as const) {
      expect(MODEL_FILES[pair].map((file) => file.fileType).toSorted()).toEqual([
        'lex',
        'model',
        'vocab'
      ])
      for (const file of MODEL_FILES[pair]) {
        expect(new URL(file.url).origin).toBe(
          'https://firefox-settings-attachments.cdn.mozilla.net'
        )
        expect(file.sha256).toMatch(/^[0-9a-f]{64}$/)
        expect(file.decompressedSha256).toMatch(/^[0-9a-f]{64}$/)
      }
    }
  })

  it('refuses a file that does not match its pin', () => {
    const { pin, packed } = files.lex
    expect(unpackPinned(packed, pin)).toEqual(new TextEncoder().encode('lex bytes'))
    const changed = packed.slice()
    changed[changed.length - 1] = (changed.at(-1) ?? 0) ^ 1
    expect(() => unpackPinned(changed, pin)).toThrow(/pinned hash/)
    // Right compressed bytes, wrong expectation for the content.
    expect(() => unpackPinned(packed, { ...pin, decompressedSha256: '0'.repeat(64) })).toThrow(
      /pinned hash/
    )
  })
})

describe('ModelStore', () => {
  it('downloads once, then loads from the profile folder', async () => {
    const store = new ModelStore({ directory: dir, fetch: fetchFake, catalog, appVersion: '1.2.3' })
    expect(await store.isDownloaded('en-tr')).toBe(false)
    const first = await store.files('en-tr')
    expect(new TextDecoder().decode(first.vocab)).toBe('vocab bytes')
    expect(requests).toHaveLength(3)
    // Mozilla's CDN refuses "Chrome" user agents with HTTP 406 (found 2026-11-13).
    expect(agents).toEqual(Array.from({ length: 3 }, () => 'Teneke/1.2.3 (translation models)'))
    expect(await store.isDownloaded('en-tr')).toBe(true)

    const again = await new ModelStore({
      directory: dir,
      fetch: fetchFake,
      catalog,
      appVersion: '1.2.3'
    }).files('en-tr')
    expect(again).toEqual(first)
    expect(requests).toHaveLength(3)
  })

  it('two requests at once share one download', async () => {
    const store = new ModelStore({ directory: dir, fetch: fetchFake, catalog, appVersion: '1.2.3' })
    await Promise.all([store.files('en-tr'), store.files('en-tr')])
    expect(requests).toHaveLength(3)
  })

  it('a damaged stored file is downloaded again', async () => {
    const store = new ModelStore({ directory: dir, fetch: fetchFake, catalog, appVersion: '1.2.3' })
    await store.files('en-tr')
    writeFileSync(join(dir, 'en-tr.lex.bin'), 'tampered')
    const files2 = await store.files('en-tr')
    expect(new TextDecoder().decode(files2.lex)).toBe('lex bytes')
    expect(requests).toHaveLength(4)
  })

  it('refuses server errors, wrong files and oversized downloads; nothing is stored', async () => {
    const store = new ModelStore({ directory: dir, fetch: fetchFake, catalog, appVersion: '1.2.3' })
    serve = () => new Response('nope', { status: 500 })
    await expect(store.files('en-tr')).rejects.toThrow(/HTTP 500/)

    serve = (url) => (url === files.lex.pin.url ? new Response(files.vocab.packed) : byUrl(url))
    // (Refused by size or by hash, whichever check sees it first.)
    await expect(store.files('en-tr')).rejects.toThrow(/pinned hash|larger than expected/)

    serve = () => new Response(new Uint8Array(files.model.pin.size + 10))
    await expect(store.files('en-tr')).rejects.toThrow(/larger than expected|too large/)
    expect(await store.isDownloaded('en-tr')).toBe(false)

    // It recovers when the server is right again.
    serve = byUrl
    await expect(store.files('en-tr')).resolves.toBeDefined()
  })
})
