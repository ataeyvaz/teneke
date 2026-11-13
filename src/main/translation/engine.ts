import type { TranslationPair } from '@shared/translation'
import type { ModelFiles } from './model-store'
import { loadBergamot } from './vendor/bergamot-translator.js'
import type {
  AlignedMemory,
  BergamotModule,
  BlockingService,
  TranslationModel
} from './vendor/bergamot-translator'

/** What the translation process needs from an engine (real or the e2e fake). */
export interface TranslationEngine {
  hasPair(pair: TranslationPair): boolean
  addPair(pair: TranslationPair, files: ModelFiles): void
  translate(pair: TranslationPair, texts: readonly string[], html: boolean): string[]
}

/** Memory alignments the engine expects (from Firefox's translations-engine.worker.js). */
const ALIGNMENT = { model: 256, lex: 64, vocab: 64 } as const

/** Marian decoder settings, as Firefox uses them for these models. */
const CONFIG: Record<string, string> = {
  'beam-size': '1',
  normalize: '1.0',
  'word-penalty': '0',
  'max-length-break': '128',
  'mini-batch-words': '1024',
  workspace: '128',
  'max-length-factor': '2.0',
  'skip-cost': 'true',
  'cpu-threads': '0',
  quiet: 'true',
  'quiet-translation': 'true',
  'gemm-precision': 'int8shiftAlphaAll',
  alignment: 'soft'
}

/** The engine reads this YAML-like text; it needs this exact indentation. */
function configText(): string {
  const indent = '            '
  return `\n${Object.entries(CONFIG)
    .map(([key, value]) => `${indent}${key}: ${value}\n`)
    .join('')}${indent}`
}

/** Starts the WebAssembly engine from its (already checked) bytes. */
function startModule(
  wasmBinary: Uint8Array,
  log: (message: string) => void
): Promise<BergamotModule> {
  return new Promise((resolve, reject) => {
    // `module` is filled in by the time onRuntimeInitialized runs.
    const module: BergamotModule = loadBergamot({
      // 40 MiB to start (Firefox's value); the memory grows when models load.
      INITIAL_MEMORY: 41_943_040,
      wasmBinary,
      print: log,
      printErr: log,
      onAbort: (reason) => {
        reject(new Error(`Translation engine aborted: ${String(reason)}`))
      },
      onRuntimeInitialized: () => {
        // One microtask so the returned module object is fully assigned.
        void Promise.resolve().then(() => {
          resolve(module)
        })
      }
    })
  })
}

/** Mozilla Bergamot (Marian NMT in WebAssembly). Synchronous once started. */
export class BergamotEngine implements TranslationEngine {
  private readonly models = new Map<TranslationPair, TranslationModel>()
  private readonly service: BlockingService

  private constructor(private readonly bergamot: BergamotModule) {
    this.service = new bergamot.BlockingService({ cacheSize: 0 })
  }

  static async start(
    wasmBinary: Uint8Array,
    log: (message: string) => void
  ): Promise<BergamotEngine> {
    return new BergamotEngine(await startModule(wasmBinary, log))
  }

  hasPair(pair: TranslationPair): boolean {
    return this.models.has(pair)
  }

  addPair(pair: TranslationPair, files: ModelFiles): void {
    if (this.models.has(pair)) return
    const { bergamot } = this
    const aligned = (bytes: Uint8Array, alignment: number): AlignedMemory => {
      const memory = new bergamot.AlignedMemory(bytes.byteLength, alignment)
      memory.getByteArrayView().set(bytes)
      return memory
    }
    const vocabs = new bergamot.AlignedMemoryList()
    vocabs.push_back(aligned(files.vocab, ALIGNMENT.vocab))
    const [from = '', to = ''] = pair.split('-')
    this.models.set(
      pair,
      new bergamot.TranslationModel(
        from,
        to,
        configText(),
        aligned(files.model, ALIGNMENT.model),
        aligned(files.lex, ALIGNMENT.lex),
        vocabs,
        null
      )
    )
  }

  translate(pair: TranslationPair, texts: readonly string[], html: boolean): string[] {
    const model = this.models.get(pair)
    if (!model) throw new Error(`Language pair ${pair} is not loaded`)
    if (texts.length === 0) return []
    const { bergamot } = this
    const messages = new bergamot.VectorString()
    const options = new bergamot.VectorResponseOptions()
    try {
      for (const text of texts) {
        messages.push_back(text)
        options.push_back({ qualityScores: false, alignment: true, html })
      }
      const responses = this.service.translate(model, messages, options)
      try {
        const results: string[] = []
        for (let index = 0; index < responses.size(); index++) {
          results.push(responses.get(index).getTranslatedText())
        }
        return results
      } finally {
        responses.delete()
      }
    } finally {
      messages.delete()
      options.delete()
    }
  }
}

/**
 * e2e stand-in (never used when packaged): "translates" by tagging the text,
 * so tests run offline without the 30 MB models.
 */
export class FakeEngine implements TranslationEngine {
  private readonly pairs = new Set<TranslationPair>()

  hasPair(pair: TranslationPair): boolean {
    return this.pairs.has(pair)
  }

  addPair(pair: TranslationPair): void {
    this.pairs.add(pair)
  }

  translate(pair: TranslationPair, texts: readonly string[]): string[] {
    if (!this.pairs.has(pair)) throw new Error(`Language pair ${pair} is not loaded`)
    return texts.map((text) => (text.trim() === '' ? text : `[${pair}] ${text}`))
  }
}
