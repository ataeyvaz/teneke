import { z } from 'zod'
import {
  DOWNLOAD_ACTIONS,
  MAX_ADDRESS_INPUT_LENGTH,
  MAX_PLACE_QUERY_LENGTH,
  MAX_TAB_INDEX
} from '@shared/ipc'
import type { SettingKey } from '@shared/settings'
import { TRANSLATE_ACTIONS } from '@shared/translation'
import { SETTING_SCHEMAS } from '../settings/settings-schema'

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
export const translateArgs = z.tuple([z.enum(TRANSLATE_ACTIONS)])
export const booleanArgs = z.tuple([z.boolean()])

/** Download ids are positive integers handed out by DownloadManager. */
const downloadId = z.number().int().positive().max(Number.MAX_SAFE_INTEGER)
export const downloadActionArgs = z.tuple([z.enum(DOWNLOAD_ACTIONS), downloadId])

/** Any known setting key; the value itself is checked by the setting's own rule. */
export const setSettingArgs = z.tuple([
  z.enum(Object.keys(SETTING_SCHEMAS) as [SettingKey, ...SettingKey[]]),
  z.unknown()
])

export const placeQueryArgs = z.tuple([
  z
    .string()
    .max(MAX_PLACE_QUERY_LENGTH)
    .refine((value) => !/\p{Cc}/u.test(value), 'Control characters are not allowed')
])
