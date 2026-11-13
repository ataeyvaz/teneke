import type { TranslationEngine } from './engine'
import { processRequestSchema, type ProcessReply } from './protocol'

export interface ProcessState {
  engine(): TranslationEngine | null
  start(kind: 'bergamot' | 'fake', wasm: Uint8Array | null): Promise<void>
}

/** Handles one message in the translation process. Never throws. */
export async function handleRequest(data: unknown, state: ProcessState): Promise<ProcessReply> {
  const parsed = processRequestSchema.safeParse(data)
  if (!parsed.success) {
    const id =
      typeof data === 'object' && data !== null && 'id' in data && typeof data.id === 'number'
        ? data.id
        : -1
    return { id, ok: false, message: 'Invalid request' }
  }
  const request = parsed.data
  try {
    if (request.type === 'start') {
      await state.start(request.engine, request.wasm)
      return { id: request.id, ok: true }
    }
    const engine = state.engine()
    if (!engine) throw new Error('Engine not started')
    if (request.type === 'load') {
      engine.addPair(request.pair, request.files)
      return { id: request.id, ok: true }
    }
    const texts = engine.translate(request.pair, request.texts, request.html)
    return { id: request.id, ok: true, texts }
  } catch (error) {
    return {
      id: request.id,
      ok: false,
      message: error instanceof Error ? error.message : String(error)
    }
  }
}
