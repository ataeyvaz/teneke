import type { TranslationPair } from '@shared/translation'
import type { ModelFiles } from './model-store'
import {
  MAX_CHARS_PER_REQUEST,
  MAX_TEXTS_PER_REQUEST,
  processReplySchema,
  type ProcessReply,
  type ProcessRequest
} from './protocol'

/** The running translation process, as the Translator sees it. */
export interface TranslationProcess {
  send(request: ProcessRequest): void
  onReply(listener: (data: unknown) => void): void
  onExit(listener: (code: number) => void): void
  kill(): void
}

export interface TranslatorOptions {
  spawn: () => TranslationProcess
  /** The checked, unpacked engine (WebAssembly) bytes. */
  engineBytes: () => Promise<Uint8Array>
  /** The checked language model files (downloads them the first time). */
  modelFiles: (pair: TranslationPair) => Promise<ModelFiles>
  /** Whether the pair's models are already on disk. */
  isDownloaded: (pair: TranslationPair) => Promise<boolean>
  /** e2e only: tagging stand-in instead of Bergamot (no models needed). */
  fake: boolean
  /** The process ends after this long without work, giving its memory back. */
  idleMs: number
}

interface Running {
  process: TranslationProcess
  ready: Promise<void>
  pairs: Map<TranslationPair, Promise<void>>
  pending: Map<number, { resolve: (reply: ProcessReply) => void; reject: (error: Error) => void }>
}

const EMPTY_FILES: ModelFiles = {
  model: new Uint8Array(),
  lex: new Uint8Array(),
  vocab: new Uint8Array()
}

/**
 * On-device translation for the main process. Starts the translation process
 * on first use, loads a language pair when it is first needed, and ends the
 * process after a while without work.
 */
export class Translator {
  private running: Running | null = null
  private nextId = 1
  private idleTimer: ReturnType<typeof setTimeout> | null = null
  /** translate() calls in progress (including model downloads). */
  private active = 0

  constructor(private readonly options: TranslatorOptions) {}

  /** Translates texts (plain or HTML fragments) in one batch, in order. */
  async translate(
    pair: TranslationPair,
    texts: readonly string[],
    html: boolean
  ): Promise<string[]> {
    if (texts.length > MAX_TEXTS_PER_REQUEST) throw new Error('Too many texts in one request')
    if (texts.reduce((sum, text) => sum + text.length, 0) > MAX_CHARS_PER_REQUEST) {
      throw new Error('Too much text in one request')
    }
    if (texts.length === 0) return []
    this.cancelIdle()
    this.active++
    try {
      const running = this.ensureRunning()
      await running.ready
      await this.ensurePair(running, pair)
      const reply = await this.call(running, {
        type: 'translate',
        id: 0,
        pair,
        texts: [...texts],
        html
      })
      if (!reply.ok) throw new Error(reply.message)
      const translated = reply.texts ?? []
      if (translated.length !== texts.length) throw new Error('Translation count mismatch')
      return translated
    } finally {
      this.active--
      this.scheduleIdle()
    }
  }

  /** True when translating this pair first has to download its models. */
  async needsDownload(pair: TranslationPair): Promise<boolean> {
    return !this.options.fake && !(await this.options.isDownloaded(pair))
  }

  /** Ends the process now (app quit). */
  dispose(): void {
    this.cancelIdle()
    this.stop()
  }

  /** For tests and diagnostics: is the process running? */
  get isRunning(): boolean {
    return this.running !== null
  }

  private ensureRunning(): Running {
    if (this.running) return this.running
    const process = this.options.spawn()
    const running: Running = {
      process,
      ready: Promise.resolve(),
      pairs: new Map(),
      pending: new Map()
    }
    process.onReply((data) => {
      const parsed = processReplySchema.safeParse(data)
      if (!parsed.success) {
        console.warn('[translation] Ignored an invalid reply from the translation process')
        return
      }
      const waiting = running.pending.get(parsed.data.id)
      if (!waiting) return
      running.pending.delete(parsed.data.id)
      waiting.resolve(parsed.data)
    })
    process.onExit((code) => {
      if (code !== 0) console.warn(`[translation] Translation process ended (code ${String(code)})`)
      for (const waiting of running.pending.values()) {
        waiting.reject(new Error('The translation process ended'))
      }
      running.pending.clear()
      if (this.running === running) this.running = null
    })
    this.running = running
    running.ready = (async () => {
      const wasm = this.options.fake ? null : await this.options.engineBytes()
      const reply = await this.call(running, {
        type: 'start',
        id: 0,
        engine: this.options.fake ? 'fake' : 'bergamot',
        wasm
      })
      if (!reply.ok) throw new Error(reply.message)
    })()
    // A failed start must not leave a broken process behind for the next call.
    running.ready.catch((error: unknown) => {
      console.error('[translation] Could not start the engine:', error)
      if (this.running === running) this.stop()
    })
    return running
  }

  private ensurePair(running: Running, pair: TranslationPair): Promise<void> {
    const loading = running.pairs.get(pair)
    if (loading) return loading
    const job = (async () => {
      const files = this.options.fake ? EMPTY_FILES : await this.options.modelFiles(pair)
      const reply = await this.call(running, { type: 'load', id: 0, pair, files })
      if (!reply.ok) throw new Error(reply.message)
    })()
    running.pairs.set(pair, job)
    // Failed loads (e.g. offline) are retried on the next request.
    job.catch(() => running.pairs.delete(pair))
    return job
  }

  private call(running: Running, request: ProcessRequest): Promise<ProcessReply> {
    const id = this.nextId++
    return new Promise((resolve, reject) => {
      // The process was stopped or ended while this call was being prepared.
      if (this.running !== running) {
        reject(new Error('The translation process was stopped'))
        return
      }
      running.pending.set(id, { resolve, reject })
      try {
        running.process.send({ ...request, id })
      } catch (error) {
        running.pending.delete(id)
        reject(error instanceof Error ? error : new Error(String(error)))
      }
    })
  }

  private stop(): void {
    const running = this.running
    if (!running) return
    this.running = null
    for (const waiting of running.pending.values()) {
      waiting.reject(new Error('The translation process was stopped'))
    }
    running.pending.clear()
    running.process.kill()
  }

  private cancelIdle(): void {
    if (this.idleTimer !== null) clearTimeout(this.idleTimer)
    this.idleTimer = null
  }

  private scheduleIdle(): void {
    this.cancelIdle()
    if (!this.running || this.active > 0) return
    this.idleTimer = setTimeout(() => {
      this.idleTimer = null
      if (this.active === 0) this.stop()
    }, this.options.idleMs)
  }
}
