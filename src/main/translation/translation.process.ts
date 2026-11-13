/**
 * Translation utility process (Electron `utilityProcess`). It only computes:
 * no files, no network, no windows. The main process gives it the checked
 * engine and model bytes and the texts; it answers with the translations.
 * Running apart means a crash or a memory spike cannot take the browser down,
 * and ending the process gives all its memory back.
 */
import { BergamotEngine, FakeEngine, type TranslationEngine } from './engine'
import { handleRequest } from './process-handler'
import type { ProcessReply } from './protocol'

const port = process.parentPort
let engine: TranslationEngine | null = null

const state = {
  engine: (): TranslationEngine | null => engine,
  start: async (kind: 'bergamot' | 'fake', wasm: Uint8Array | null): Promise<void> => {
    if (kind === 'fake') engine = new FakeEngine()
    else if (wasm) engine = await BergamotEngine.start(wasm, () => undefined)
    else throw new Error('No engine bytes')
  }
}

// One message at a time: translation is synchronous CPU work anyway.
let queue = Promise.resolve()
port.on('message', (event: { data: unknown }) => {
  queue = queue.then(async () => {
    const reply: ProcessReply = await handleRequest(event.data, state)
    port.postMessage(reply)
  })
})
