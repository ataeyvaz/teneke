import { parentPort } from 'node:worker_threads'
import { FiltersEngine } from '@ghostery/adblocker'

/**
 * Worker thread: turns filter list text into a serialized engine. Parsing
 * the lists takes 1-2 seconds of CPU (measured 2026-11-13); in the main
 * process that would freeze the whole browser, here it does not.
 */
parentPort?.on('message', (text: unknown) => {
  if (typeof text !== 'string') {
    parentPort?.postMessage({ error: 'Expected filter list text' })
    return
  }
  try {
    const bytes = FiltersEngine.parse(text).serialize()
    parentPort?.postMessage({ bytes }, [bytes.buffer as ArrayBuffer])
  } catch (error) {
    parentPort?.postMessage({ error: String(error) })
  }
})
