/// <reference types="electron-vite/node" />
import createListParser from './list-parser.worker?nodeWorker'

/** Parses filter lists in a short-lived worker thread; resolves with the serialized engine. */
export function parseListsInWorker(text: string): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    const worker = createListParser({})
    const finish = (): void => {
      void worker.terminate()
    }
    worker.once('message', (message: { bytes?: Uint8Array; error?: string }) => {
      finish()
      if (message.bytes instanceof Uint8Array) resolve(message.bytes)
      else reject(new Error(message.error ?? 'Filter list worker gave no result'))
    })
    worker.once('error', (error: unknown) => {
      finish()
      reject(error instanceof Error ? error : new Error(String(error)))
    })
    worker.postMessage(text)
  })
}
