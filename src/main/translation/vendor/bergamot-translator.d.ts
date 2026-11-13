// Types for the parts of the vendored Bergamot module that Teneke uses.
// (The module itself is Emscripten output; see README.md.)

export interface WasmObject {
  delete(): void
}

export interface AlignedMemory extends WasmObject {
  size(): number
  getByteArrayView(): Uint8Array
}

export interface AlignedMemoryList extends WasmObject {
  push_back(memory: AlignedMemory): void
}

export interface VectorString extends WasmObject {
  push_back(text: string): void
  size(): number
}

export interface ResponseOptions {
  qualityScores: boolean
  alignment: boolean
  html: boolean
}

export interface VectorResponseOptions extends WasmObject {
  push_back(options: ResponseOptions): void
}

export interface Response {
  getTranslatedText(): string
}

export interface VectorResponse extends WasmObject {
  size(): number
  get(index: number): Response
}

export type TranslationModel = WasmObject

export interface BlockingService extends WasmObject {
  translate(
    model: TranslationModel,
    messages: VectorString,
    options: VectorResponseOptions
  ): VectorResponse
}

export interface BergamotModule {
  AlignedMemory: new (size: number, alignment: number) => AlignedMemory
  AlignedMemoryList: new () => AlignedMemoryList
  VectorString: new () => VectorString
  VectorResponseOptions: new () => VectorResponseOptions
  TranslationModel: new (
    from: string,
    to: string,
    config: string,
    model: AlignedMemory,
    shortlist: AlignedMemory | null,
    vocabs: AlignedMemoryList,
    qualityModel: null
  ) => TranslationModel
  BlockingService: new (options: { cacheSize: number }) => BlockingService
}

export interface LoadOptions {
  INITIAL_MEMORY: number
  wasmBinary: Uint8Array
  print: (message: string) => void
  printErr: (message: string) => void
  onAbort: (reason: unknown) => void
  onRuntimeInitialized: () => void
}

export function loadBergamot(options: LoadOptions): BergamotModule
