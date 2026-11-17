import type { MenuItemConstructorOptions } from 'electron'
import type { BookmarkEntry } from '@shared/bookmarks'

/** Longest menu label (characters). */
const MAX_LABEL = 60

const labelOf = (text: string): string =>
  // "&" would be read as a keyboard accelerator marker on Windows.
  (text.length > MAX_LABEL ? `${text.slice(0, MAX_LABEL - 1)}…` : text).replace(/&/g, '&&')

const startsWith = (folder: readonly string[], path: readonly string[]): boolean =>
  path.every((name, index) => folder[index] === name)

/**
 * The menu of a bookmark bar folder: its bookmarks and, as submenus, its
 * folders, in the bookmarks' order (a folder where its first bookmark is).
 */
export function folderMenuTemplate(
  bookmarks: readonly BookmarkEntry[],
  path: readonly string[],
  open: (id: number) => void
): MenuItemConstructorOptions[] {
  const items: MenuItemConstructorOptions[] = []
  const folders = new Set<string>()
  for (const bookmark of bookmarks) {
    if (bookmark.folder.length < path.length || !startsWith(bookmark.folder, path)) continue
    if (bookmark.folder.length === path.length) {
      const name = bookmark.title === '' ? bookmark.url : bookmark.title
      items.push({
        label: labelOf(name),
        click: () => {
          open(bookmark.id)
        }
      })
      continue
    }
    const child = bookmark.folder[path.length] ?? ''
    if (folders.has(child)) continue
    folders.add(child)
    items.push({
      label: `📁 ${labelOf(child)}`,
      submenu: folderMenuTemplate(bookmarks, [...path, child], open)
    })
  }
  if (items.length === 0) items.push({ label: '(boş)', enabled: false })
  return items
}
