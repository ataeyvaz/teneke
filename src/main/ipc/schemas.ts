import { z } from 'zod'
import { MAX_ADDRESS_INPUT_LENGTH, MAX_TAB_INDEX } from '@shared/ipc'

/**
 * Argument schemas for every IPC channel. Each schema validates the full
 * argument list, so extra or missing arguments are rejected too.
 */

const addressInput = z
  .string()
  .max(MAX_ADDRESS_INPUT_LENGTH)
  // No control characters (newlines, NUL, ...) in an address.
  .refine((value) => !/\p{Cc}/u.test(value), 'Control characters are not allowed')
  .refine((value) => value.trim().length > 0, 'Address must not be empty')

/** Tab ids are positive integers handed out by TabManager. */
const tabId = z.number().int().positive().max(Number.MAX_SAFE_INTEGER)
const tabIndex = z.number().int().min(0).max(MAX_TAB_INDEX)

export const navigateArgs = z.tuple([addressInput])
export const noArgs = z.tuple([])
export const tabIdArgs = z.tuple([tabId])
export const moveTabArgs = z.tuple([tabId, tabIndex])
export const booleanArgs = z.tuple([z.boolean()])
