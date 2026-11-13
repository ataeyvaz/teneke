import type { TranslationPair } from '@shared/translation'

/**
 * Pinned files of the translation engine and its language models (Firefox
 * Remote Settings, collections `translations-wasm-v2` / `translations-models-v2`,
 * read 2026-11-13). Every file is checked against these hashes: a file that
 * does not match (corrupted, tampered with, or changed on the server) is
 * never loaded. To update: see vendor/README.md.
 */
export interface PinnedFile {
  /** sha256 of the zstd-compressed file (as downloaded / bundled). */
  sha256: string
  size: number
  /** sha256 and size after decompression (what the engine gets). */
  decompressedSha256: string
  decompressedSize: number
}

export interface ModelFile extends PinnedFile {
  fileType: ModelFileType
  url: string
}

export type ModelFileType = 'model' | 'lex' | 'vocab'
export const MODEL_FILE_TYPES: readonly ModelFileType[] = ['model', 'lex', 'vocab']

const CDN = 'https://firefox-settings-attachments.cdn.mozilla.net/main-workspace/'

/** vendor/bergamot-translator.wasm.zst (engine 4.0, matches the vendored JS). */
export const ENGINE_FILE: PinnedFile = {
  sha256: '327fcfc7b7e9d95f6fa0844ebf899cfc05469872ef02d3aef5783182839a6255',
  size: 1_211_955,
  decompressedSha256: 'f38ef807636a7c994afedaab7ff8ffe0d590d21897f05139f747b80fd7bbe926',
  decompressedSize: 4_960_506
}

/** Language models (version 3.0, "tiny" architecture). */
export const MODEL_FILES: Record<TranslationPair, readonly ModelFile[]> = {
  'en-tr': [
    {
      fileType: 'model',
      url: `${CDN}translations-models-v2/b62e0867-6109-42e0-8712-d776a41a8773.zst`,
      sha256: 'c76db256457a62adfcc138e0e506901ad5e2c7000fd3c7e2cfa6a19f022eb1af',
      size: 13_065_518,
      decompressedSha256: 'ea3cd4ee09de190df265c78d84260e277a9a8a3ddff05eb55d72afe7fc0fdbf4',
      decompressedSize: 17_141_051
    },
    {
      fileType: 'lex',
      url: `${CDN}translations-models-v2/4eeb0e3d-4c49-443c-9c14-910e73c8327c.zst`,
      sha256: '788b3ef3a65fc604354942cccd9492ffb80472d0680bb9f2a47fd707a02e5801',
      size: 1_142_021,
      decompressedSha256: '3aba0be842bd4c192659c781e6fdce8eb9b2b1fff29a40d22f75da369d59f46f',
      decompressedSize: 3_261_300
    },
    {
      fileType: 'vocab',
      url: `${CDN}translations-models-v2/a7764c47-aaa1-4642-a9b9-c7f9dadb1bde.zst`,
      sha256: '263c27a85922e52099a0c6e12ff3599d72ce870d2255b0af1a693a1213802497',
      size: 335_980,
      decompressedSha256: 'a220363d60391f7ce3df8ec9785424dbc00c24d5786d1a4308cf8ca3ed3385c2',
      decompressedSize: 798_793
    }
  ],
  'tr-en': [
    {
      fileType: 'model',
      url: `${CDN}translations-models-v2/89d75d11-df6a-4974-ae4a-0e3fb549ff80.zst`,
      sha256: '7797f95b4b44a62de8ff4233530e7b752e62d90aa17622a63631e7e706891be1',
      size: 11_959_737,
      decompressedSha256: 'bd18594ac5a7f1d9997e7ea5bd80272082219cf8b1ce604766e4f207eb86abbf',
      decompressedSize: 17_140_836
    },
    {
      fileType: 'lex',
      url: `${CDN}translations-models-v2/f3f6dfe9-476d-4d7b-a66e-37180d0164c1.zst`,
      sha256: 'e86a893872b19a02286b260b189c1c98c602b09eea2e05e8eb0af8d389bb7844',
      size: 1_817_316,
      decompressedSha256: 'd3374ab5267a73ee1aa1d926a298bd349426835f40856991ee959bc5cd4f9fce',
      decompressedSize: 4_662_492
    },
    {
      fileType: 'vocab',
      url: `${CDN}translations-models-v2/7179995b-36d8-4a3d-bf3c-4cf8afb554cc.zst`,
      sha256: 'e3b7133eb69572fc04634c0d0ec5926657fa5eb36d31d715781fe3413abed368',
      size: 349_554,
      decompressedSha256: 'ed328e589a3ccd70fd3ce7773fc3c01d8b7b18c687464cacf17fd40a8c0daadd',
      decompressedSize: 811_353
    }
  ]
}
