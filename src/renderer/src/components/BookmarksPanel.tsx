import { useEffect, useRef, useState } from 'react'
import { MAX_BOOKMARK_TITLE_LENGTH, type BookmarkEntry } from '@shared/bookmarks'
import { hostLabel } from '../lib/history'
import { run } from '../lib/ipc'

interface BookmarksPanelProps {
  bookmarks: BookmarkEntry[]
  onClose: () => void
}

/**
 * The bookmarks page (Ctrl+Shift+O), drawn over the page area like the
 * settings: search, open, rename, reorder and delete. Bookmarks are named by
 * id; the main process keeps the list and pushes every change.
 */
export function BookmarksPanel({ bookmarks, onClose }: BookmarksPanelProps): React.JSX.Element {
  const panelRef = useRef<HTMLDivElement>(null)
  const [query, setQuery] = useState('')
  const [editing, setEditing] = useState<{ id: number; title: string } | null>(null)

  useEffect(() => {
    panelRef.current?.focus()
  }, [])

  const text = query.trim().toLocaleLowerCase('tr')
  const shown = bookmarks
    .map((bookmark, index) => ({ bookmark, index }))
    .filter(
      ({ bookmark }) =>
        text === '' ||
        bookmark.title.toLocaleLowerCase('tr').includes(text) ||
        bookmark.url.toLowerCase().includes(text)
    )

  const saveName = (): void => {
    if (!editing) return
    run('bookmarksRename', window.teneke.bookmarksRename(editing.id, editing.title))
    setEditing(null)
  }

  return (
    <div
      ref={panelRef}
      role="dialog"
      aria-label="Yer imleri"
      tabIndex={-1}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && editing === null) {
          event.preventDefault()
          onClose()
        }
      }}
      className="min-h-0 flex-1 overflow-y-auto bg-neutral-900 px-6 py-6 text-neutral-200 outline-none select-text"
    >
      <div className="mx-auto max-w-3xl space-y-4">
        <header className="flex items-center justify-between">
          <h1 className="text-2xl font-semibold text-neutral-50">Yer imleri</h1>
          <button
            type="button"
            onClick={onClose}
            aria-label="Yer imlerini kapat"
            title="Kapat (Esc)"
            className="rounded-full px-3 py-1 text-neutral-300 hover:bg-neutral-800 focus-visible:outline-2 focus-visible:outline-sky-500"
          >
            ✕
          </button>
        </header>

        <input
          type="search"
          value={query}
          maxLength={200}
          placeholder="Yer imlerinde ara"
          aria-label="Yer imlerinde ara"
          onChange={(event) => {
            setQuery(event.target.value)
          }}
          className="w-full rounded-lg bg-neutral-800 px-3 py-2 text-sm text-neutral-100 outline-none placeholder:text-neutral-500 focus-visible:outline-2 focus-visible:outline-sky-500"
        />

        {bookmarks.length === 0 ? (
          <p className="text-sm text-neutral-400">
            Henüz yer imi yok. Bir sayfadayken adres çubuğundaki yıldıza bas ya da Ctrl+D.
          </p>
        ) : shown.length === 0 ? (
          <p className="text-sm text-neutral-400">“{query}” için bir şey bulunamadı.</p>
        ) : (
          <ol
            aria-label="Yer imleri listesi"
            className="divide-y divide-neutral-800 rounded-lg bg-neutral-800/50"
          >
            {shown.map(({ bookmark, index }) => {
              const name = bookmark.title === '' ? hostLabel(bookmark.url) : bookmark.title
              return (
                <li key={bookmark.id} className="flex items-center gap-2 px-3 py-1.5 text-sm">
                  {editing?.id === bookmark.id ? (
                    <form
                      className="flex min-w-0 flex-1 gap-2"
                      onSubmit={(event) => {
                        event.preventDefault()
                        saveName()
                      }}
                    >
                      <input
                        autoFocus
                        value={editing.title}
                        maxLength={MAX_BOOKMARK_TITLE_LENGTH}
                        aria-label="Yer iminin yeni adı"
                        onChange={(event) => {
                          setEditing({ id: bookmark.id, title: event.target.value })
                        }}
                        onKeyDown={(event) => {
                          if (event.key === 'Escape') {
                            event.preventDefault()
                            setEditing(null)
                          }
                        }}
                        className="min-w-0 flex-1 rounded bg-neutral-900 px-2 py-0.5 text-neutral-100 outline-none focus-visible:outline-2 focus-visible:outline-sky-500"
                      />
                      <button
                        type="submit"
                        className="rounded bg-sky-600 px-2 text-white hover:bg-sky-500 focus-visible:outline-2 focus-visible:outline-sky-400"
                      >
                        Kaydet
                      </button>
                    </form>
                  ) : (
                    <button
                      type="button"
                      title={`${bookmark.url}\nTıkla: aç · Ctrl+tıkla ya da orta tuş: yeni sekmede aç`}
                      onClick={(event) => {
                        run(
                          'bookmarksOpen',
                          window.teneke.bookmarksOpen(
                            bookmark.id,
                            event.ctrlKey ? 'new-tab' : 'current'
                          )
                        )
                        if (!event.ctrlKey) onClose()
                      }}
                      onAuxClick={(event) => {
                        if (event.button === 1) {
                          run('bookmarksOpen', window.teneke.bookmarksOpen(bookmark.id, 'new-tab'))
                        }
                      }}
                      className="flex min-w-0 flex-1 items-baseline gap-2 rounded text-left hover:underline focus-visible:outline-2 focus-visible:outline-sky-500"
                    >
                      <span className="truncate text-neutral-100">{name}</span>
                      <span className="shrink-0 truncate text-xs text-neutral-500">
                        {hostLabel(bookmark.url)}
                      </span>
                    </button>
                  )}
                  {editing?.id !== bookmark.id && (
                    <>
                      <RowButton
                        label={`${name} adını değiştir`}
                        onClick={() => {
                          setEditing({ id: bookmark.id, title: bookmark.title })
                        }}
                      >
                        ✎
                      </RowButton>
                      <RowButton
                        label={`${name} yukarı taşı`}
                        disabled={index === 0 || text !== ''}
                        onClick={() => {
                          run('bookmarksMove', window.teneke.bookmarksMove(bookmark.id, index - 1))
                        }}
                      >
                        ↑
                      </RowButton>
                      <RowButton
                        label={`${name} aşağı taşı`}
                        disabled={index === bookmarks.length - 1 || text !== ''}
                        onClick={() => {
                          run('bookmarksMove', window.teneke.bookmarksMove(bookmark.id, index + 1))
                        }}
                      >
                        ↓
                      </RowButton>
                      <RowButton
                        label={`${name} yer imini sil`}
                        onClick={() => {
                          run('bookmarksRemove', window.teneke.bookmarksRemove(bookmark.id))
                        }}
                      >
                        ✕
                      </RowButton>
                    </>
                  )}
                </li>
              )
            })}
          </ol>
        )}
      </div>
    </div>
  )
}

function RowButton({
  label,
  disabled = false,
  onClick,
  children
}: {
  label: string
  disabled?: boolean
  onClick: () => void
  children: React.ReactNode
}): React.JSX.Element {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
      className="rounded-full px-2 py-0.5 text-neutral-400 hover:bg-neutral-700 hover:text-neutral-100 focus-visible:outline-2 focus-visible:outline-sky-500 disabled:text-neutral-700 disabled:hover:bg-transparent"
    >
      {children}
    </button>
  )
}
