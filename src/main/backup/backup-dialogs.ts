import { readFile, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { app, dialog, type BaseWindow } from 'electron'

const FILTERS = [{ name: 'Teneke yedeği', extensions: ['teneke'] }]

/** Where to save the backup (the user's choice); null: cancelled. */
export async function chooseBackupSavePath(parent: BaseWindow, now: Date): Promise<string | null> {
  const day = now.toISOString().slice(0, 10)
  const result = await dialog.showSaveDialog(parent, {
    title: 'Teneke yedeğini kaydet',
    defaultPath: join(app.getPath('documents'), `Teneke-yedek-${day}.teneke`),
    filters: FILTERS
  })
  return result.canceled || result.filePath === '' ? null : result.filePath
}

/** Which backup to restore (the user's choice); null: cancelled. */
export async function chooseBackupOpenPath(parent: BaseWindow): Promise<string | null> {
  const result = await dialog.showOpenDialog(parent, {
    title: 'Teneke yedeğini aç',
    filters: FILTERS,
    properties: ['openFile']
  })
  const path = result.filePaths[0]
  return result.canceled || path === undefined ? null : path
}

export async function writeBackupFile(path: string, text: string): Promise<void> {
  await writeFile(path, text, 'utf8')
}

export async function readBackupFile(path: string, maxBytes: number): Promise<string> {
  const info = await stat(path)
  if (!info.isFile() || info.size > maxBytes) throw new Error('Not a backup file')
  return readFile(path, 'utf8')
}
