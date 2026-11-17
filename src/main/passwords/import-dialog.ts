import { readFile, stat } from 'node:fs/promises'
import { dialog, type BaseWindow } from 'electron'
import { MAX_IMPORT_BYTES } from './csv-import'

/**
 * Asks for the passwords file exported from Google Password Manager / Chrome
 * and reads it. null: cancelled. Only a path the user chose in the OS dialog
 * is read; the UI never hands in a path.
 */
export async function readImportFile(parent: BaseWindow): Promise<string | null> {
  const result = await dialog.showOpenDialog(parent, {
    title: 'Google / Chrome şifre dosyası (CSV)',
    filters: [{ name: 'Şifre dosyası (CSV)', extensions: ['csv'] }],
    properties: ['openFile']
  })
  const path = result.filePaths[0]
  if (result.canceled || path === undefined) return null
  const info = await stat(path)
  if (!info.isFile() || info.size > MAX_IMPORT_BYTES) throw new Error('Not a passwords file')
  return readFile(path, 'utf8')
}
