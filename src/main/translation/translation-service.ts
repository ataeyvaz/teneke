/// <reference types="electron-vite/node" />
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { app, utilityProcess, type Session } from 'electron'
import { ENGINE_FILE } from './model-catalog'
import { ModelStore, unpackPinned } from './model-store'
import { Translator, type TranslationProcess } from './Translator'
import processPath from './translation.process?modulePath'
import engineAsset from './vendor/bergamot-translator.wasm.zst?asset'

/** e2e: "1" uses the tagging stand-in engine (ignored when packaged). */
export const FAKE_TRANSLATION_ENV = 'TENEKE_E2E_FAKE_TRANSLATION'

/** The process ends after 3 minutes without translating (frees ~100-300 MB). */
const IDLE_MS = 3 * 60_000

function spawnProcess(): TranslationProcess {
  const child = utilityProcess.fork(processPath, [], { serviceName: 'Teneke Translation' })
  return {
    send: (request) => {
      child.postMessage(request)
    },
    onReply: (listener) => child.on('message', listener),
    onExit: (listener) => child.once('exit', listener),
    kill: () => {
      child.kill()
    }
  }
}

export function createTranslator(servicesSession: Session): Translator {
  const models = new ModelStore({
    directory: join(app.getPath('userData'), 'Translation Models'),
    appVersion: app.getVersion(),
    fetch: (url, init) => servicesSession.fetch(url, init)
  })
  return new Translator({
    spawn: spawnProcess,
    engineBytes: async () => unpackPinned(new Uint8Array(await readFile(engineAsset)), ENGINE_FILE),
    modelFiles: (pair) => models.files(pair),
    isDownloaded: (pair) => models.isDownloaded(pair),
    fake: !app.isPackaged && process.env[FAKE_TRANSLATION_ENV] === '1',
    idleMs: IDLE_MS
  })
}
