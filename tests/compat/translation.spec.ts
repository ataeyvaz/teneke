// Real on-device translation (needs internet the first time: downloads the
// ~28 MB English<->Turkish models from Mozilla into test-results/).
// Run with: npm run test:compat
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { BergamotEngine } from '../../src/main/translation/engine'
import { ENGINE_FILE } from '../../src/main/translation/model-catalog'
import { ModelStore, unpackPinned } from '../../src/main/translation/model-store'

test('English <-> Turkish models download, pass their pins and translate', async () => {
  test.setTimeout(180_000)
  const store = new ModelStore({
    directory: join('test-results', 'translation-models'),
    appVersion: '0.0.0',
    fetch: (url, init) => fetch(url, init)
  })
  const wasm = unpackPinned(
    new Uint8Array(
      readFileSync(join('src', 'main', 'translation', 'vendor', 'bergamot-translator.wasm.zst'))
    ),
    ENGINE_FILE
  )
  const engine = await BergamotEngine.start(wasm, () => undefined)
  engine.addPair('en-tr', await store.files('en-tr'))
  engine.addPair('tr-en', await store.files('tr-en'))

  const [plain, html] = [
    engine.translate('en-tr', ['Click the button below to download the file.'], false),
    engine.translate('en-tr', ['<p>Read the <a href="#">privacy policy</a>.</p>'], true)
  ]
  expect(plain[0]).toMatch(/düğme/i)
  expect(html[0]).toMatch(/^<p>.*<a href="#">.*<\/a>.*<\/p>$/)
  expect(engine.translate('tr-en', ['Devam etmek için giriş yapın.'], false)[0]).toMatch(
    /continue/i
  )
})
