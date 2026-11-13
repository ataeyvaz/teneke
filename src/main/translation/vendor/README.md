# Bergamot translation engine (vendored)

On-device page translation engine used by Firefox (Mozilla "Translations",
Project Bergamot / Marian NMT compiled to WebAssembly). License: MPL-2.0
(`LICENSE` in this folder). Added 2026-11-13 with the user's approval.

| File                              | Source                                                                                                                                         | sha256                                                                                                                    |
| --------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `bergamot-translator.js`          | `toolkit/components/translations/bergamot-translator/bergamot-translator.js` in github.com/mozilla-firefox/firefox (`main`, upstream v0.6.0, revision `eea6e5a80aa4ddd86d9cc35ce9a65b79aa3ab96d`) | upstream file `faff1ef6285b0d26f01787776fd49299dfb756ecb9688aa990c250e66797b47d`; two Teneke changes, both marked `// Teneke:` — `module.exports` appended; `this ?? globalThis` in `exportAsmFunctions` so the file also runs in strict mode (tests) |
| `bergamot-translator.wasm.zst`    | Firefox Remote Settings `translations-wasm-v2`, record `bergamot-translator` 4.0                                                                | compressed `327fcfc7…6255`, decompressed `f38ef807…e926` (full values in `../model-catalog.ts`, checked on every load)    |

The JS glue and the wasm must come from the same release (Firefox pins
`BERGAMOT_MAJOR_VERSION = 4`). The language models are **not** in the
repository: they are downloaded on first use from Mozilla's CDN and checked
against the sha256 values pinned in `../model-catalog.ts`.

Security notes: the glue makes no network or file access when `wasmBinary` is
given (we always give it), has no `eval`/`new Function`. It runs only inside the
translation utility process, never in a web page or the browser UI.

Updating: take both files from the same Firefox revision, update the hashes in
`../model-catalog.ts` and this table, run `npm test` and `npm run test:compat`.
