import { useEffect, useRef, useState } from 'react'
import type { ReadingEntry } from '@shared/reading-list'
import { hostLabel } from '../lib/history'
import { run } from '../lib/ipc'
import { addedLabel, splitReading } from '../lib/reading-list'

interface ReadingListPanelProps {
  entries: ReadingEntry[]
  /** The active tab shows a website that can be added (and is not on the list yet). */
  canAdd: boolean
  onClose: () => void
}

/**
 * The reading list ("read later"), drawn over the page area like the
 * bookmarks: add the current page, open (marks it read), mark read / unread,
 * remove. Entries are named by id; main keeps the list and pushes changes.
 */
export function ReadingListPanel({
  entries,
  canAdd,
  onClose
}: ReadingListPanelProps): React.JSX.Element {
  const panelRef = useRef<HTMLDivElement>(null)
  const [showRead, setShowRead] = useState(false)
  // "bugün / dün eklendi" is worked out against the moment the panel opened.
  const [openedAt] = useState(() => Date.now())

  useEffect(() => {
    panelRef.current?.focus()
  }, [])

  const { unread, read } = splitReading(entries)
  const shown = showRead ? read : unread

  return (
    <div
      ref={panelRef}
      role="dialog"
      aria-label="Okuma listesi"
      tabIndex={-1}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault()
          onClose()
        }
      }}
      className="min-h-0 flex-1 overflow-y-auto bg-neutral-900 px-6 py-6 text-neutral-200 outline-none select-text"
    >
      <div className="mx-auto max-w-3xl space-y-4">
        <header className="flex items-center justify-between gap-2">
          <h1 className="text-2xl font-semibold text-neutral-50">Okuma listesi</h1>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={!canAdd}
              title={
                canAdd
                  ? 'Açık sayfayı sonra okumak için kaydet'
                  : 'Bu sayfa eklenemez ya da zaten listede'
              }
              onClick={() => {
                run('readingAdd', window.teneke.readingAdd())
              }}
              className="rounded-lg bg-sky-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-sky-500 focus-visible:outline-2 focus-visible:outline-sky-300 disabled:bg-neutral-700 disabled:text-neutral-400"
            >
              + Bu sayfayı ekle
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Okuma listesini kapat"
              title="Kapat (Esc)"
              className="rounded-full px-3 py-1 text-neutral-300 hover:bg-neutral-800 focus-visible:outline-2 focus-visible:outline-sky-500"
            >
              ✕
            </button>
          </div>
        </header>

        <div role="tablist" aria-label="Okuma listesi görünümü" className="flex gap-2">
          {[
            { key: false, label: `Okunacaklar (${String(unread.length)})` },
            { key: true, label: `Okunanlar (${String(read.length)})` }
          ].map((choice) => (
            <button
              key={String(choice.key)}
              type="button"
              role="tab"
              aria-selected={showRead === choice.key}
              onClick={() => {
                setShowRead(choice.key)
              }}
              className={`rounded-full px-3 py-1 text-sm focus-visible:outline-2 focus-visible:outline-sky-500 ${
                showRead === choice.key
                  ? 'bg-sky-500/20 text-sky-200'
                  : 'bg-neutral-800 text-neutral-300 hover:bg-neutral-700'
              }`}
            >
              {choice.label}
            </button>
          ))}
          {showRead && read.length > 0 && (
            <button
              type="button"
              onClick={() => {
                run('readingClearRead', window.teneke.readingClearRead())
              }}
              className="ml-auto rounded-full px-3 py-1 text-sm text-neutral-400 hover:bg-neutral-800 focus-visible:outline-2 focus-visible:outline-sky-500"
            >
              Okunanları temizle
            </button>
          )}
        </div>

        {shown.length === 0 ? (
          <p className="text-sm text-neutral-400">
            {showRead
              ? 'Henüz okunan sayfa yok.'
              : 'Okunacak sayfa yok. Sonra okumak istediğin bir sayfadayken “Bu sayfayı ekle”ye bas.'}
          </p>
        ) : (
          <ol
            aria-label={showRead ? 'Okunan sayfalar' : 'Okunacak sayfalar'}
            className="divide-y divide-neutral-800 rounded-lg bg-neutral-800/50"
          >
            {shown.map((entry) => {
              const name = entry.title === '' ? hostLabel(entry.url) : entry.title
              return (
                <li key={entry.id} className="flex items-center gap-2 px-3 py-2 text-sm">
                  <button
                    type="button"
                    title={`${entry.url}\nTıkla: aç · Ctrl+tıkla ya da orta tuş: yeni sekmede aç`}
                    onClick={(event) => {
                      run(
                        'readingOpen',
                        window.teneke.readingOpen(entry.id, event.ctrlKey ? 'new-tab' : 'current')
                      )
                      if (!event.ctrlKey) onClose()
                    }}
                    onAuxClick={(event) => {
                      if (event.button === 1) {
                        run('readingOpen', window.teneke.readingOpen(entry.id, 'new-tab'))
                      }
                    }}
                    className="flex min-w-0 flex-1 flex-col items-start rounded text-left hover:underline focus-visible:outline-2 focus-visible:outline-sky-500"
                  >
                    <span className="max-w-full truncate text-neutral-100">{name}</span>
                    <span className="max-w-full truncate text-xs text-neutral-500">
                      {hostLabel(entry.url)} · {addedLabel(entry.addedAt, openedAt)}
                    </span>
                  </button>
                  <RowButton
                    label={entry.read ? `${name}: okunmadı yap` : `${name}: okundu işaretle`}
                    onClick={() => {
                      run('readingSetRead', window.teneke.readingSetRead(entry.id, !entry.read))
                    }}
                  >
                    {entry.read ? '↺' : '✓'}
                  </RowButton>
                  <RowButton
                    label={`${name}: listeden çıkar`}
                    onClick={() => {
                      run('readingRemove', window.teneke.readingRemove(entry.id))
                    }}
                  >
                    ✕
                  </RowButton>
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
  onClick,
  children
}: {
  label: string
  onClick: () => void
  children: React.ReactNode
}): React.JSX.Element {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      className="rounded-full px-2 py-0.5 text-neutral-400 hover:bg-neutral-700 hover:text-neutral-100 focus-visible:outline-2 focus-visible:outline-sky-500"
    >
      {children}
    </button>
  )
}
