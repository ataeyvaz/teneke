import { useEffect, useRef, useState } from 'react'
import { MAX_BOOKMARK_TITLE_LENGTH, type BookmarkEntry } from '@shared/bookmarks'
import { hostLabel } from '../lib/history'
import { folderLabel, importMessage } from '../lib/bookmarks'
import { run } from '../lib/ipc'

interface BookmarksPanelProps {
  bookmarks: BookmarkEntry[]
  onClose: () => void
}

/**
 * The bookmarks page (Ctrl+Shift+O), drawn over the page area like the
 * settings: search, open, rename, reorder and delete, grouped by folder; and
 * taking bookmarks from Chrome or an HTML file. Bookmarks are named by id;
 * the main process keeps the list and pushes every change.
 */
export function BookmarksPanel({ bookmarks, onClose }: BookmarksPanelProps): React.JSX.Element {
  const panelRef = useRef<HTMLDivElement>(null)
  const [query, setQuery] = useState('')
  const [editing, setEditing] = useState<{ id: number; title: string } | null>(null)
  const [following, setFollowing] = useState(false)
  const [importing, setImporting] = useState(false)
  const [status, setStatus] = useState('')

  useEffect(() => {
    panelRef.current?.focus()
    void window.teneke
      .getSettings()
      .then((settings) => {
        setFollowing(settings.chromeBookmarksFollow)
      })
      .catch((error: unknown) => {
        console.error('[bookmarks] Settings could not be read:', error)
      })
  }, [])

  const follow = (on: boolean): void => {
    setFollowing(on)
    run('setSetting', window.teneke.setSetting('chromeBookmarksFollow', on))
  }

  const take = (from: 'chrome' | 'html'): void => {
    setImporting(true)
    setStatus('')
    const request =
      from === 'chrome'
        ? window.teneke.bookmarksImportChrome()
        : window.teneke.bookmarksImportHtml()
    void request
      .then((result) => {
        setStatus(importMessage(result))
        // Owner decision 2026-11-17: once taken from Chrome, keep following it.
        if (from === 'chrome' && result.ok && !following) follow(true)
      })
      .catch((error: unknown) => {
        console.error('[bookmarks] Import failed:', error)
        setStatus('Yer imleri alınamadı.')
      })
      .finally(() => {
        setImporting(false)
      })
  }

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

        <section
          aria-label="Başka tarayıcıdan al"
          className="space-y-2 rounded-lg bg-neutral-800/50 px-3 py-3 text-sm"
        >
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={importing}
              onClick={() => {
                take('chrome')
              }}
              className="rounded-md bg-sky-600 px-3 py-1 text-white hover:bg-sky-500 focus-visible:outline-2 focus-visible:outline-sky-400 disabled:opacity-50"
            >
              Chrome’dan al
            </button>
            <button
              type="button"
              disabled={importing}
              onClick={() => {
                take('html')
              }}
              className="rounded-md px-3 py-1 text-neutral-200 ring-1 ring-neutral-600 hover:bg-neutral-700 focus-visible:outline-2 focus-visible:outline-sky-500 disabled:opacity-50"
            >
              HTML dosyasından al…
            </button>
            <span role="status" className="text-neutral-300">
              {status}
            </span>
          </div>
          <label className="flex items-start gap-2 text-neutral-300">
            <input
              type="checkbox"
              checked={following}
              onChange={(event) => {
                follow(event.target.checked)
              }}
              className="mt-0.5"
            />
            <span>
              Teneke her açıldığında Chrome’a (ve Google hesabına) eklenen yeni yer imlerini de al.
              <span className="block text-xs text-neutral-500">
                Yalnızca okunur; Chrome’a bir şey yazılmaz. Burada sildiğin yer imi geri gelmez.
              </span>
            </span>
          </label>
        </section>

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
            {shown.map(({ bookmark, index }, row) => {
              const name = bookmark.title === '' ? hostLabel(bookmark.url) : bookmark.title
              const folder = folderLabel(bookmark.folder)
              const previous = shown[row - 1]
              const newFolder =
                previous === undefined
                  ? folder !== ''
                  : folderLabel(previous.bookmark.folder) !== folder
              return (
                <li key={bookmark.id} className="text-sm">
                  {newFolder && (
                    <div className="bg-neutral-800 px-3 py-1 text-xs font-semibold text-neutral-400">
                      {folder === '' ? 'Yer imi çubuğu' : `📁 ${folder}`}
                    </div>
                  )}
                  <div className="flex items-center gap-2 px-3 py-1.5">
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
                            run(
                              'bookmarksOpen',
                              window.teneke.bookmarksOpen(bookmark.id, 'new-tab')
                            )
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
                            run(
                              'bookmarksMove',
                              window.teneke.bookmarksMove(bookmark.id, index - 1)
                            )
                          }}
                        >
                          ↑
                        </RowButton>
                        <RowButton
                          label={`${name} aşağı taşı`}
                          disabled={index === bookmarks.length - 1 || text !== ''}
                          onClick={() => {
                            run(
                              'bookmarksMove',
                              window.teneke.bookmarksMove(bookmark.id, index + 1)
                            )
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
                  </div>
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
