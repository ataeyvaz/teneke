import type { BookmarkEntry } from '@shared/bookmarks'
import { hostLabel } from '../lib/history'
import { barItems } from '../lib/bookmarks'
import { run } from '../lib/ipc'

const BUTTON =
  'max-w-40 shrink-0 truncate rounded-md px-2 py-0.5 text-neutral-200 hover:bg-neutral-800 focus-visible:outline-2 focus-visible:outline-sky-500'

/**
 * The bookmark bar: one button per top-level bookmark and per folder, in
 * order; a folder opens a menu of its bookmarks and folders. What does not
 * fit is in the "»" menu at the end (and on the bookmarks page, Ctrl+Shift+O).
 * A click opens the page here, the middle button or Ctrl+click in a new tab.
 */
export function BookmarkBar({ bookmarks }: { bookmarks: BookmarkEntry[] }): React.JSX.Element {
  return (
    <nav
      aria-label="Yer imi çubuğu"
      className="flex h-8 shrink-0 items-center gap-1 border-b border-neutral-800 bg-neutral-900 px-2 text-sm"
    >
      <div className="flex min-w-0 flex-1 items-center gap-1 overflow-hidden">
        {bookmarks.length === 0 ? (
          <span className="px-1 text-xs text-neutral-500">
            Yer imi eklemek için adres çubuğundaki yıldıza bas ya da Ctrl+D.
          </span>
        ) : (
          barItems(bookmarks).map((item) => {
            if (item.kind === 'folder') {
              return (
                <button
                  key={`folder:${item.name}`}
                  type="button"
                  title={`${item.name} klasörü`}
                  aria-haspopup="menu"
                  onClick={() => {
                    run('bookmarksFolderMenu', window.teneke.bookmarksFolderMenu([item.name]))
                  }}
                  className={BUTTON}
                >
                  📁 {item.name}
                </button>
              )
            }
            const { bookmark } = item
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
                className={BUTTON}
              >
                {name}
              </button>
            )
          })
        )}
      </div>
      {bookmarks.length > 0 && (
        <button
          type="button"
          title="Tüm yer imleri"
          aria-label="Tüm yer imleri"
          aria-haspopup="menu"
          onClick={() => {
            run('bookmarksFolderMenu', window.teneke.bookmarksFolderMenu([]))
          }}
          className="shrink-0 rounded-md px-2 py-0.5 text-neutral-300 hover:bg-neutral-800 focus-visible:outline-2 focus-visible:outline-sky-500"
        >
          »
        </button>
      )}
    </nav>
  )
}
