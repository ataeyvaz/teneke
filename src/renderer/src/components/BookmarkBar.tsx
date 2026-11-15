import type { BookmarkEntry } from '@shared/bookmarks'
import { hostLabel } from '../lib/history'
import { run } from '../lib/ipc'

/**
 * The bookmark bar: one button per bookmark, in order; what does not fit is
 * on the bookmarks page (Ctrl+Shift+O). A click opens the page here, the
 * middle button or Ctrl+click in a new tab.
 */
export function BookmarkBar({ bookmarks }: { bookmarks: BookmarkEntry[] }): React.JSX.Element {
  return (
    <nav
      aria-label="Yer imi çubuğu"
      className="flex h-8 shrink-0 items-center gap-1 overflow-hidden border-b border-neutral-800 bg-neutral-900 px-2 text-sm"
    >
      {bookmarks.length === 0 ? (
        <span className="px-1 text-xs text-neutral-500">
          Yer imi eklemek için adres çubuğundaki yıldıza bas ya da Ctrl+D.
        </span>
      ) : (
        bookmarks.map((bookmark) => {
          const name = bookmark.title === '' ? hostLabel(bookmark.url) : bookmark.title
          return (
            <button
              key={bookmark.id}
              type="button"
              title={`${name}\n${bookmark.url}`}
              onClick={(event) => {
                run(
                  'bookmarksOpen',
                  window.teneke.bookmarksOpen(bookmark.id, event.ctrlKey ? 'new-tab' : 'current')
                )
              }}
              onAuxClick={(event) => {
                if (event.button === 1) {
                  run('bookmarksOpen', window.teneke.bookmarksOpen(bookmark.id, 'new-tab'))
                }
              }}
              className="max-w-40 shrink-0 truncate rounded-md px-2 py-0.5 text-neutral-200 hover:bg-neutral-800 focus-visible:outline-2 focus-visible:outline-sky-500"
            >
              {name}
            </button>
          )
        })
      )}
    </nav>
  )
}
