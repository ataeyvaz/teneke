import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { TranslationPair } from '../../src/shared/translation'
import { FakeEngine, type TranslationEngine } from '../../src/main/translation/engine'
import { handleRequest } from '../../src/main/translation/process-handler'
import type { ModelFiles } from '../../src/main/translation/model-store'
import { MAX_TEXTS_PER_REQUEST, type ProcessRequest } from '../../src/main/translation/protocol'
import { Translator, type TranslationProcess } from '../../src/main/translation/Translator'

/** The translation process, run in memory with the real message handler. */
class MemoryProcess implements TranslationProcess {
  engine: TranslationEngine | null = null
  received: ProcessRequest[] = []
  killed = false
  private replyListener: (data: unknown) => void = () => undefined
  private exitListener: (code: number) => void = () => undefined

  send(request: ProcessRequest): void {
    this.received.push(request)
    void handleRequest(request, {
      engine: () => this.engine,
      // Whatever engine is asked for, the tagging stand-in answers.
      start: () => {
        this.engine = new FakeEngine()
        return Promise.resolve()
      }
    }).then((reply) => {
      if (!this.killed) this.replyListener(reply)
    })
  }
  onReply(listener: (data: unknown) => void): void {
    this.replyListener = listener
  }
  onExit(listener: (code: number) => void): void {
    this.exitListener = listener
  }
  kill(): void {
    this.killed = true
    this.exitListener(0)
  }
  crash(): void {
    this.killed = true
    this.exitListener(1)
  }
}

const FILES: ModelFiles = {
  model: new Uint8Array(1),
  lex: new Uint8Array(1),
  vocab: new Uint8Array(1)
}

let processes: MemoryProcess[]
let modelFiles: ReturnType<typeof vi.fn<(pair: TranslationPair) => Promise<ModelFiles>>>

function makeTranslator(idleMs = 1000): Translator {
  return new Translator({
    spawn: () => {
      const process = new MemoryProcess()
      processes.push(process)
      return process
    },
    engineBytes: () => Promise.resolve(new Uint8Array()),
    modelFiles,
    isDownloaded: () => Promise.resolve(true),
    fake: false,
    idleMs
  })
}

beforeEach(() => {
  processes = []
  modelFiles = vi.fn(() => Promise.resolve(FILES))
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
})

describe('Translator', () => {
  it('starts the process on first use, loads a pair once, keeps order', async () => {
    const translator = makeTranslator()
    expect(translator.isRunning).toBe(false)
    expect(await translator.translate('en-tr', ['Hello', 'World'], false)).toEqual([
      '[en-tr] Hello',
      '[en-tr] World'
    ])
    expect(await translator.translate('en-tr', ['<b>Hi</b>'], true)).toEqual(['[en-tr] <b>Hi</b>'])
    expect(await translator.translate('tr-en', ['Merhaba'], false)).toEqual(['[tr-en] Merhaba'])
    expect(processes).toHaveLength(1)
    const types = processes[0]?.received.map((request) => request.type)
    expect(types).toEqual(['start', 'load', 'translate', 'translate', 'load', 'translate'])
    expect(modelFiles.mock.calls).toEqual([['en-tr'], ['tr-en']])
  })

  it('a failed model download fails the request and is tried again next time', async () => {
    const translator = makeTranslator()
    modelFiles.mockRejectedValueOnce(new Error('offline'))
    await expect(translator.translate('en-tr', ['a'], false)).rejects.toThrow('offline')
    expect(await translator.translate('en-tr', ['a'], false)).toEqual(['[en-tr] a'])
    expect(modelFiles).toHaveBeenCalledTimes(2)
  })

  it('ends the process after the idle time and starts again when needed', async () => {
    const translator = makeTranslator(1000)
    await translator.translate('en-tr', ['a'], false)
    await vi.advanceTimersByTimeAsync(999)
    expect(translator.isRunning).toBe(true)
    await vi.advanceTimersByTimeAsync(1)
    expect(translator.isRunning).toBe(false)
    expect(processes[0]?.killed).toBe(true)

    expect(await translator.translate('en-tr', ['b'], false)).toEqual(['[en-tr] b'])
    expect(processes).toHaveLength(2)
  })

  it('a crash fails the waiting request; the next request gets a new process', async () => {
    const translator = makeTranslator()
    await translator.translate('en-tr', ['a'], false)
    processes[0]?.crash()
    expect(translator.isRunning).toBe(false)
    await expect(translator.translate('en-tr', ['b'], false)).resolves.toEqual(['[en-tr] b'])
    expect(processes).toHaveLength(2)
  })

  it('refuses oversized requests before sending anything', async () => {
    const translator = makeTranslator()
    const many = Array.from({ length: MAX_TEXTS_PER_REQUEST + 1 }, () => 'x')
    await expect(translator.translate('en-tr', many, false)).rejects.toThrow(/Too many/)
    await expect(translator.translate('en-tr', ['x'.repeat(100_001)], false)).rejects.toThrow(
      /Too much/
    )
    expect(await translator.translate('en-tr', [], false)).toEqual([])
    expect(processes).toHaveLength(0)
  })

  it('dispose ends the process and fails what was waiting', async () => {
    const translator = makeTranslator()
    const waiting = translator.translate('en-tr', ['a'], false)
    translator.dispose()
    await expect(waiting).rejects.toThrow(/stopped|ended/)
    expect(translator.isRunning).toBe(false)
  })
})

describe('translation process messages', () => {
  const state = (engine: TranslationEngine | null) => ({
    engine: () => engine,
    start: () => Promise.resolve()
  })

  it('refuses malformed or oversized requests', async () => {
    const engine = new FakeEngine()
    engine.addPair('en-tr')
    expect(await handleRequest({ type: 'eval', id: 3 }, state(engine))).toEqual({
      id: 3,
      ok: false,
      message: 'Invalid request'
    })
    expect(await handleRequest('nope', state(engine))).toMatchObject({ id: -1, ok: false })
    expect(
      await handleRequest(
        { type: 'translate', id: 1, pair: 'de-tr', texts: ['x'], html: false },
        state(engine)
      )
    ).toMatchObject({ ok: false })
    expect(
      await handleRequest(
        { type: 'translate', id: 1, pair: 'en-tr', texts: ['x'.repeat(100_001)], html: false },
        state(engine)
      )
    ).toMatchObject({ ok: false })
  })

  it('reports engine errors instead of throwing', async () => {
    expect(
      await handleRequest(
        { type: 'translate', id: 7, pair: 'en-tr', texts: ['x'], html: false },
        state(null)
      )
    ).toEqual({ id: 7, ok: false, message: 'Engine not started' })
    const engine = new FakeEngine()
    expect(
      await handleRequest(
        { type: 'translate', id: 8, pair: 'tr-en', texts: ['x'], html: false },
        state(engine)
      )
    ).toEqual({ id: 8, ok: false, message: 'Language pair tr-en is not loaded' })
  })
})
