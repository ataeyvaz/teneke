import { join } from 'node:path'
import { app, BaseWindow, dialog, type MessageBoxOptions } from 'electron'
import type { DangerousDownload } from './DownloadManager'

/** The OS dialogs DownloadManager uses (kept apart so it stays testable). */

const KEEP = 1

function parentWindow(): BaseWindow | undefined {
  return BaseWindow.getFocusedWindow() ?? BaseWindow.getAllWindows()[0]
}

/**
 * "Keep / Delete" question for a program file; true only for "Keep". It
 * informs (the type, not a scan); the decision is the user's.
 */
export async function confirmKeepDangerous(download: DangerousDownload): Promise<boolean> {
  const options: MessageBoxOptions = {
    type: 'warning',
    buttons: ['Sil', 'Tut'],
    defaultId: 0, // Enter deletes
    cancelId: 0, // Esc / closing the question deletes
    noLink: true,
    title: 'Program dosyası',
    message: `"${download.fileName}" bir program dosyası.`,
    detail:
      `Kaynak: ${download.source}\n\n` +
      'Açıldığında bilgisayarında program olarak çalışır. Teneke dosyanın içeriğini ' +
      'taramaz, yalnızca türüne bakarak soruyor. Dosyayı ve geldiği siteyi tanıyorsan ' +
      'tut, tanımıyorsan sil.'
  }
  const parent = parentWindow()
  const result = parent
    ? await dialog.showMessageBox(parent, options)
    : await dialog.showMessageBox(options)
  return result.response === KEEP
}

/** Save dialog for a kept file when no download folder is set. */
export async function chooseSavePath(fileName: string): Promise<string | null> {
  const options = { title: 'Dosyayı kaydet', defaultPath: join(app.getPath('downloads'), fileName) }
  const parent = parentWindow()
  const result = parent
    ? await dialog.showSaveDialog(parent, options)
    : await dialog.showSaveDialog(options)
  return result.canceled || result.filePath === '' ? null : result.filePath
}
