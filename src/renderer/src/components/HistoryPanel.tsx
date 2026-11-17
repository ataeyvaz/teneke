import { useEffect, useRef, useState } from 'react'
import type { HistoryTextMatch } from '@shared/history'
import {
  MAX_HISTORY_QUERY_LENGTH,
  type HistoryCursor,
  type HistoryEntry,
  type OpenDisposition
} from '@shared/history'
import { groupByDay, hostLabel, timeLabel } from '../lib/history'
import { run } from '../lib/ipc'

interface HistoryPanelProps {
  onClose: () => void
}

/** Search waits this long after the last key press. */
const SEARCH_DELAY_MS = 200

/**
 * The history page (Ctrl+H), drawn over the page area like the settings.
 * Visits are listed newest first, by day; a click opens the page (main looks
 * up the address by the visit's id), ✕ deletes one visit.
 */
export function HistoryPanel({ onClose }: HistoryPanelProps): React.JSX.Element {
  const panelRef = useRef<HTMLDivElement>(null)
  const [query, setQuery] = useState('')
  const [entries, setEntries] = useState<HistoryEntry[] | null>(null)
  const [next, setNext] = useState<HistoryCursor | null>(null)
  const [confirmClear, setConfirmClear] = useState(false)
  // Pages whose text has the searched words (kept on this computer).
  const [textMatches, setTextMatches] = useState<HistoryTextMatch[]>([])
  // "Bugün" / "Dün" are counted from when the panel opened.
  const [now] = useState(() => Date.now())

  useEffect(() => {
    panelRef.current?.focus()
  }, [])

  // The list follows the search box (and starts over with every change).
  useEffect(() => {
    let current = true
    const timer = setTimeout(() => {
      run(
        'historyList',
        window.teneke.historyList(query, null).then((page) => {
          if (!current) return
          setEntries(page.entries)
          setNext(page.next)
        })
      )
      if (query.trim() === '') setTextMatches([])
      else
        run(
          'historySearchText',
          window.teneke.historySearchText(query).then((found) => {
            if (current) setTextMatches(found)
          })
        )
    }, SEARCH_DELAY_MS)
    return () => {
      current = false
      clearTimeout(timer)
    }
  }, [query])

  const loadMore = (): void => {
    if (!next) return
    run(
      'historyList',
      window.teneke.historyList(query, next).then((page) => {
        setEntries((shown) => [...(shown ?? []), ...page.entries])
        setNext(page.next)
      })
    )
  }

  const open = (entry: HistoryEntry, disposition: OpenDisposition): void => {
    run('historyOpen', window.teneke.historyOpen(entry.id, disposition))
    if (disposition === 'current') onClose()
  }

  const remove = (entry: HistoryEntry): void => {
    setEntries((shown) => (shown ?? []).filter((item) => item.id !== entry.id))
    run('historyRemove', window.teneke.historyRemove(entry.id))
  }

  return (
    <div
      ref={panelRef}
      role="dialog"
      aria-label="Geçmiş"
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
        <header className="flex items-center justify-between gap-3">
          <h1 className="text-2xl font-semibold text-neutral-50">Geçmiş</h1>
          <div className="flex items-center gap-1">
            {confirmClear ? (
              <>
                <span className="text-sm text-neutral-300">Tüm geçmiş silinsin mi?</span>
                <button
                  type="button"
                  onClick={() => {
                    setConfirmClear(false)
                    setEntries([])
                    setNext(null)
                    run('historyClear', window.teneke.historyClear())
                  }}
                  className="rounded-lg bg-red-600 px-3 py-1 text-sm text-white hover:bg-red-500 focus-visible:outline-2 focus-visible:outline-sky-500"
                >
                  Evet, sil
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setConfirmClear(false)
                  }}
                  className="rounded-lg px-3 py-1 text-sm text-neutral-300 hover:bg-neutral-800 focus-visible:outline-2 focus-visible:outline-sky-500"
                >
                  Vazgeç
                </button>
              </>
            ) : (
              <button
                type="button"
                disabled={entries?.length === 0 && query === ''}
                onClick={() => {
                  setConfirmClear(true)
                }}
                className="rounded-lg px-3 py-1 text-sm text-neutral-300 hover:bg-neutral-800 focus-visible:outline-2 focus-visible:outline-sky-500 disabled:opacity-50"
              >
                Tüm geçmişi sil
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Geçmişi kapat"
              title="Kapat (Esc)"
              className="rounded-full px-3 py-1 text-neutral-300 hover:bg-neutral-800 focus-visible:outline-2 focus-visible:outline-sky-500"
            >
              ✕
            </button>
          </div>
        </header>

        <input
          type="search"
          value={query}
          maxLength={MAX_HISTORY_QUERY_LENGTH}
          placeholder="Geçmişte ara (adres ya da başlık)"
          aria-label="Geçmişte ara"
          onChange={(event) => {
            setQuery(event.target.value)
          }}
          className="w-full rounded-lg bg-neutral-800 px-3 py-2 text-sm text-neutral-100 outline-none placeholder:text-neutral-500 focus-visible:outline-2 focus-visible:outline-sky-500"
        />

        {textMatches.length > 0 && (
          <section aria-label="Sayfa yazısında bulunanlar">
            <h2 className="mb-1 text-sm font-semibold text-neutral-400">
              Sayfa yazısında bulunanlar
            </h2>
            <ul className="divide-y divide-neutral-800 rounded-lg bg-neutral-800/50">
              {textMatches.map((match) => (
                <li key={match.url} className="px-3 py-2 text-sm">
                  <button
                    type="button"
                    title={`${match.url}\nTıkla: aç · Ctrl+tıkla ya da orta tuş: yeni sekmede aç`}
                    onClick={(event) => {
                      run(
                        'historyOpen',
                        window.teneke.historyOpen(match.id, event.ctrlKey ? 'new-tab' : 'current')
                      )
                      if (!event.ctrlKey) onClose()
                    }}
                    onAuxClick={(event) => {
                      if (event.button === 1) {
                        run('historyOpen', window.teneke.historyOpen(match.id, 'new-tab'))
                      }
                    }}
                    className="block w-full rounded text-left hover:underline focus-visible:outline-2 focus-visible:outline-sky-500"
                  >
                    <span className="block truncate text-neutral-100">
                      {match.title === '' ? hostLabel(match.url) : match.title}
                      <span className="ml-2 text-xs text-neutral-500">{hostLabel(match.url)}</span>
                    </span>
                    <span className="mt-0.5 block text-xs text-neutral-400">{match.snippet}</span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}
        {entries === null ? (
          <p className="text-sm text-neutral-400">Yükleniyor…</p>
        ) : entries.length === 0 ? (
          <p className="text-sm text-neutral-400">
            {query === '' ? 'Geçmiş boş.' : `“${query}” için bir şey bulunamadı.`}
          </p>
        ) : (
          groupByDay(entries, now).map((day) => (
            <section key={day.label} aria-label={day.label}>
              <h2 className="mb-1 text-sm font-semibold text-neutral-400">{day.label}</h2>
              <ul className="divide-y divide-neutral-800 rounded-lg bg-neutral-800/50">
                {day.entries.map((entry) => (
                  <li key={entry.id} className="group flex items-center gap-3 px-3 py-1.5 text-sm">
                    <span className="w-11 shrink-0 text-neutral-500 tabular-nums">
                      {timeLabel(entry.visitedAt)}
                    </span>
                    <button
                      type="button"
                      title={`${entry.url}\nTıkla: aç · Ctrl+tıkla ya da orta tuş: yeni sekmede aç`}
                      onClick={(event) => {
                        open(entry, event.ctrlKey ? 'new-tab' : 'current')
                      }}
                      onAuxClick={(event) => {
                        if (event.button === 1) open(entry, 'new-tab')
                      }}
                      className="flex min-w-0 flex-1 items-baseline gap-2 rounded text-left hover:underline focus-visible:outline-2 focus-visible:outline-sky-500"
                    >
                      <span className="truncate text-neutral-100">
                        {entry.title === '' ? hostLabel(entry.url) : entry.title}
                      </span>
                      <span className="shrink-0 truncate text-xs text-neutral-500">
                        {hostLabel(entry.url)}
                      </span>
                    </button>
                    <button
                      type="button"
                      aria-label={`${entry.title === '' ? hostLabel(entry.url) : entry.title} geçmişten sil`}
                      title="Geçmişten sil"
                      onClick={() => {
                        remove(entry)
                      }}
                      className="rounded-full px-2 text-neutral-500 opacity-0 group-hover:opacity-100 hover:bg-neutral-700 hover:text-neutral-100 focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-sky-500"
                    >
                      ✕
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ))
        )}
        {next && (
          <button
            type="button"
            onClick={loadMore}
            className="rounded-lg px-3 py-1.5 text-sm text-sky-300 hover:bg-neutral-800 focus-visible:outline-2 focus-visible:outline-sky-500"
          >
            Daha eskileri göster
          </button>
        )}
      </div>
    </div>
  )
}
