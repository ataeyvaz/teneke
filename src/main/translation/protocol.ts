import { z } from 'zod'
import { TRANSLATION_PAIRS } from '@shared/translation'

/**
 * Messages between the main process and the translation utility process.
 * Both sides check what they receive.
 */

/** One translate call: limits keep a page from making the process hog memory. */
export const MAX_TEXTS_PER_REQUEST = 200
export const MAX_CHARS_PER_REQUEST = 100_000

const pair = z.enum(TRANSLATION_PAIRS)
const bytes = z.custom<Uint8Array>((value) => value instanceof Uint8Array)

export const processRequestSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('start'),
    id: z.number().int(),
    engine: z.enum(['bergamot', 'fake']),
    wasm: bytes.nullable()
  }),
  z.object({
    type: z.literal('load'),
    id: z.number().int(),
    pair,
    files: z.object({ model: bytes, lex: bytes, vocab: bytes })
  }),
  z.object({
    type: z.literal('translate'),
    id: z.number().int(),
    pair,
    texts: z
      .array(z.string())
      .max(MAX_TEXTS_PER_REQUEST)
      .refine(
        (texts) => texts.reduce((sum, text) => sum + text.length, 0) <= MAX_CHARS_PER_REQUEST
      ),
    html: z.boolean()
  })
])
export type ProcessRequest = z.infer<typeof processRequestSchema>

export const processReplySchema = z.discriminatedUnion('ok', [
  z.object({ id: z.number().int(), ok: z.literal(true), texts: z.array(z.string()).optional() }),
  z.object({ id: z.number().int(), ok: z.literal(false), message: z.string() })
])
export type ProcessReply = z.infer<typeof processReplySchema>
