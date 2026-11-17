import { dialog, type BaseWindow } from 'electron'

/** The bookmarks HTML file to take bookmarks from (the user's choice); null: cancelled. */
export async function chooseBookmarksHtmlPath(parent: BaseWindow): Promise<string | null> {
  const result = await dialog.showOpenDialog(parent, {
    title: 'Yer imleri dosyası (HTML)',
    filters: [{ name: 'Yer imleri dosyası (HTML)', extensions: ['html', 'htm'] }],
    properties: ['openFile']
  })
  const path = result.filePaths[0]
  return result.canceled || path === undefined ? null : path
}
