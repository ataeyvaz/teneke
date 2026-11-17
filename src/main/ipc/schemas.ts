import { FIRE_RANGES, FIRE_SUGGESTION_ANSWERS } from '@shared/fire'
import { z } from 'zod'
import {
  DOWNLOAD_ACTIONS,
  MAX_ADDRESS_INPUT_LENGTH,
  MAX_PLACE_QUERY_LENGTH,
  MAX_TAB_INDEX
} from '@shared/ipc'
import { MAX_SITE_KEY_LENGTH, PERMISSION_ANSWERS, SITE_PERMISSION_KINDS } from '@shared/permissions'
import type { SettingKey } from '@shared/settings'
import { MAX_FIND_TEXT_LENGTH, ZOOM_ACTIONS } from '@shared/page-tools'
import {
  MAX_BOOKMARKS,
  MAX_BOOKMARK_FOLDER_DEPTH,
  MAX_BOOKMARK_TITLE_LENGTH
} from '@shared/bookmarks'
import { MAX_HISTORY_QUERY_LENGTH, OPEN_DISPOSITIONS } from '@shared/history'
import { TRANSLATE_ACTIONS } from '@shared/translation'
import {
  CAPTURE_ACTIONS,
  MAX_PDF_BASKET_INDEX,
  PDF_LAYOUTS,
  MAX_CAPTURE_COORDINATE,
  MAX_RECORDING_CHUNK_BYTES,
  MAX_RECORDING_DURATION_MS
} from '@shared/capture'
import { SETTING_SCHEMAS } from '../settings/settings-schema'
import { loginOrigin } from '../passwords/login-origin'
import { LOOKALIKE_ANSWERS } from '@shared/lookalike'
import { MAX_BACKUP_PASSWORD_LENGTH } from '@shared/backup'
import {
  MAX_MASTER_PASSWORD_LENGTH,
  MAX_SITE_PASSWORD_LENGTH,
  MAX_USERNAME_LENGTH,
  RESET_CONFIRMATION,
  SAVE_ANSWERS
} from '@shared/passwords'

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

/** Question ids are positive integers handed out by SitePermissions. */
const promptId = z.number().int().positive().max(Number.MAX_SAFE_INTEGER)
export const permissionAnswerArgs = z.tuple([promptId, z.enum(PERMISSION_ANSWERS)])

/**
 * Forget one remembered answer. The site key is only ever compared with the
 * list kept by the main process (never opened, never stored).
 */
export const removeSitePermissionArgs = z.tuple([
  z.string().min(1).max(MAX_SITE_KEY_LENGTH),
  z.enum(SITE_PERMISSION_KINDS)
])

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

/** A screenshot selection, in DIP relative to the frozen picture's corner. */
const coordinate = z.number().min(0).max(MAX_CAPTURE_COORDINATE)
const size = z.number().positive().max(MAX_CAPTURE_COORDINATE)
const captureTarget = z.discriminatedUnion('kind', [
  z
    .object({
      kind: z.literal('area'),
      rect: z.object({ x: coordinate, y: coordinate, width: size, height: size }).strict()
    })
    .strict(),
  z.object({ kind: z.literal('all') }).strict(),
  z.object({ kind: z.literal('full-page') }).strict()
])
export const captureFinishArgs = z.tuple([z.enum(CAPTURE_ACTIONS), captureTarget])

/** One piece of a recording: bytes only (a Buffer arrives as a Uint8Array too). */
export const recordChunkArgs = z.tuple([
  z
    .instanceof(Uint8Array)
    .refine(
      (bytes) => bytes.byteLength > 0 && bytes.byteLength <= MAX_RECORDING_CHUNK_BYTES,
      'Chunk size out of range'
    )
])
export const recordStopArgs = z.tuple([z.number().min(0).max(MAX_RECORDING_DURATION_MS)])

/** PDF basket: pictures are named by the ids PdfBasket handed out. */
const pdfItemId = z.number().int().positive().max(Number.MAX_SAFE_INTEGER)
export const pdfItemArgs = z.tuple([pdfItemId])
export const pdfMoveArgs = z.tuple([pdfItemId, z.number().int().min(0).max(MAX_PDF_BASKET_INDEX)])
export const pdfSaveArgs = z.tuple([z.enum(PDF_LAYOUTS)])

/** History: visits are named by the ids HistoryStore handed out. */
const historyId = z.number().int().positive().max(Number.MAX_SAFE_INTEGER)
export const historyIdArgs = z.tuple([historyId])
export const fireRangeArgs = z.tuple([z.enum(FIRE_RANGES)])
export const fireSuggestionArgs = z.tuple([z.enum(FIRE_SUGGESTION_ANSWERS)])
export const historyOpenArgs = z.tuple([historyId, z.enum(OPEN_DISPOSITIONS)])
export const historyListArgs = z.tuple([
  z
    .string()
    .max(MAX_HISTORY_QUERY_LENGTH)
    .refine((value) => !/\p{Cc}/u.test(value), 'Control characters are not allowed'),
  z
    .object({
      visitedAt: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
      id: historyId
    })
    .strict()
    .nullable()
])

/** Text typed in the address bar, for suggestions (may be empty). */
export const suggestArgs = z.tuple([
  z
    .string()
    .max(MAX_ADDRESS_INPUT_LENGTH)
    .refine((value) => !/\p{Cc}/u.test(value), 'Control characters are not allowed')
])

/** Bookmarks: named by the ids BookmarkStore handed out. */
const bookmarkId = z.number().int().positive().max(Number.MAX_SAFE_INTEGER)
export const bookmarkIdArgs = z.tuple([bookmarkId])
const readingId = z.number().int().positive().max(Number.MAX_SAFE_INTEGER)
export const readingIdArgs = z.tuple([readingId])
export const readingOpenArgs = z.tuple([readingId, z.enum(OPEN_DISPOSITIONS)])
export const readingSetReadArgs = z.tuple([readingId, z.boolean()])
export const bookmarkOpenArgs = z.tuple([bookmarkId, z.enum(OPEN_DISPOSITIONS)])
/** A folder path of the bookmark bar (names as BookmarkStore handed them out); [] = everything ("»"). */
export const bookmarkFolderArgs = z.tuple([
  z
    .array(
      z
        .string()
        .min(1)
        .max(MAX_BOOKMARK_TITLE_LENGTH)
        .refine((value) => !/\p{Cc}/u.test(value), 'Control characters are not allowed')
    )
    .max(MAX_BOOKMARK_FOLDER_DEPTH)
])
export const bookmarkMoveArgs = z.tuple([bookmarkId, z.number().int().min(0).max(MAX_BOOKMARKS)])
export const bookmarkRenameArgs = z.tuple([
  bookmarkId,
  z
    .string()
    .min(1)
    .max(MAX_BOOKMARK_TITLE_LENGTH)
    .refine((value) => !/\p{Cc}/u.test(value), 'Control characters are not allowed')
])

/** Find in page: the text, the direction and whether it continues a search. */
export const findArgs = z.tuple([
  z
    .string()
    .max(MAX_FIND_TEXT_LENGTH)
    .refine((value) => !/\p{Cc}/u.test(value), 'Control characters are not allowed'),
  z.boolean(),
  z.boolean()
])
export const zoomArgs = z.tuple([z.enum(ZOOM_ACTIONS)])

// Password manager. Passwords are length-limited strings; ids are positive
// integers looked up in the main process' own vault; origins are checked
// with the same rule that saved them.
const masterPassword = z.string().min(1).max(MAX_MASTER_PASSWORD_LENGTH)
const credentialId = z.number().int().positive().max(Number.MAX_SAFE_INTEGER)
export const passwordSaveArgs = z.tuple([z.enum(SAVE_ANSWERS)])
export const masterPasswordArgs = z.tuple([masterPassword])
export const credentialIdArgs = z.tuple([credentialId])
export const changePasswordArgs = z.tuple([masterPassword, masterPassword])
export const recoverArgs = z.tuple([z.string().min(1).max(100), masterPassword])
export const vaultResetArgs = z.tuple([z.literal(RESET_CONFIRMATION)])
export const passwordUpdateArgs = z.tuple([
  credentialId,
  z.string().max(MAX_USERNAME_LENGTH),
  z.string().min(1).max(MAX_SITE_PASSWORD_LENGTH)
])
export const neverOriginArgs = z.tuple([
  z
    .string()
    .max(300)
    .refine((origin) => loginOrigin(origin) === origin, 'Must be a login origin')
])

export const lookalikeAnswerArgs = z.tuple([z.enum(LOOKALIKE_ANSWERS)])

export const historySearchTextArgs = z.tuple([
  z
    .string()
    .max(MAX_HISTORY_QUERY_LENGTH)
    .refine((value) => !/\p{Cc}/u.test(value), 'Control characters are not allowed')
])

const backupPassword = z.string().min(1).max(MAX_BACKUP_PASSWORD_LENGTH)
export const backupCreateArgs = z.tuple([backupPassword, masterPassword.nullable()])
export const backupRestoreArgs = z.tuple([backupPassword])
