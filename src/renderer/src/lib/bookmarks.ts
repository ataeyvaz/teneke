import type { BookmarkEntry, BookmarkImportResult } from '@shared/bookmarks'

export type BarItem =
  { kind: 'bookmark'; bookmark: BookmarkEntry } | { kind: 'folder'; name: string }

/** Top-level bookmarks and top-level folders, in order (a folder where its first bookmark is). */
export function barItems(bookmarks: readonly BookmarkEntry[]): BarItem[] {
  const items: BarItem[] = []
  const folders = new Set<string>()
  for (const bookmark of bookmarks) {
    const name = bookmark.folder[0]
    if (name === undefined) {
      items.push({ kind: 'bookmark', bookmark })
    } else if (!folders.has(name)) {
      folders.add(name)
      items.push({ kind: 'folder', name })
    }
  }
  return items
}

/** "Haberler › Spor"; '' for the top level. */
export const folderLabel = (folder: readonly string[]): string => folder.join(' › ')

/** What an import did, for the status line. */
export function importMessage(result: BookmarkImportResult): string {
  if (result.ok) {
    if (result.added === 0) return 'Yeni yer imi yok; hepsi zaten burada.'
    return `${String(result.added)} yer imi eklendi.`
  }
  if (result.reason === 'not-found') return 'Bu bilgisayarda Chrome yer imleri bulunamadı.'
  if (result.reason === 'unreadable') return 'Yer imleri dosyası okunamadı.'
  return ''
}
