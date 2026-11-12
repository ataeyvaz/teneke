import { useEffect, useRef, useState } from 'react'
import type { DownloadAction, DownloadEntry } from '@shared/ipc'
import { isRunning, progressOf, statusText } from '../lib/downloads'
import { run } from '../lib/ipc'

interface DownloadsPanelProps {
  downloads: DownloadEntry[]
  onClose: () => void
}

/**
 * Downloads of this session, drawn by the UI over the page area (the page is
 * hidden meanwhile, like the settings panel). Buttons send only the download's
 * id; the main process decides whether the action fits and finds the file.
 */
export function DownloadsPanel({ downloads, onClose }: DownloadsPanelProps): React.JSX.Element {
  const panelRef = useRef<HTMLDivElement>(null)
  const [now, setNow] = useState(() => Date.now())
  const [problem, setProblem] = useState<{ id: number; text: string } | null>(null)
  const anyRunning = downloads.some(isRunning)

  useEffect(() => {
    panelRef.current?.focus()
  }, [])
  // "Elapsed" keeps counting while something downloads.
  useEffect(() => {
    if (!anyRunning) return
    const timer = setInterval(() => {
      setNow(Date.now())
    }, 1000)
    return () => {
      clearInterval(timer)
    }
  }, [anyRunning])

  // A removed row takes its focused button with it: focus returns to the
  // panel so Esc still closes it.
  const refocus = (): void => {
    panelRef.current?.focus()
  }

  const act = (action: DownloadAction, entry: DownloadEntry): void => {
    setProblem(null)
    if (action === 'remove') refocus()
    run(
      action,
      window.teneke.downloadAction(action, entry.id).then((done) => {
        if (!done && (action === 'open' || action === 'show')) {
          setProblem({ id: entry.id, text: 'Dosya bulunamadı: taşınmış ya da silinmiş olabilir.' })
        }
      })
    )
  }

  return (
    <div
      ref={panelRef}
      role="dialog"
      aria-label="İndirmeler"
      tabIndex={-1}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault()
          onClose()
        }
      }}
      className="min-h-0 flex-1 overflow-y-auto bg-neutral-900 px-6 py-6 text-neutral-200 outline-none select-text"
    >
      <div className="mx-auto max-w-2xl space-y-4">
        <header className="flex items-center justify-between gap-2">
          <h1 className="text-2xl font-semibold text-neutral-50">İndirmeler</h1>
          <div className="flex items-center gap-1">
            {downloads.some((d) => !isRunning(d) && d.status !== 'awaiting') && (
              <button
                type="button"
                onClick={() => {
                  refocus()
                  run('clearDownloads', window.teneke.clearDownloads())
                }}
                title="Biten indirmeleri listeden kaldırır; dosyalar silinmez"
                className="rounded-lg px-3 py-1 text-sm text-neutral-300 hover:bg-neutral-800 focus-visible:outline-2 focus-visible:outline-sky-500"
              >
                Listeyi temizle
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="İndirmeleri kapat"
              title="Kapat (Esc)"
              className="rounded-full px-3 py-1 text-neutral-300 hover:bg-neutral-800 focus-visible:outline-2 focus-visible:outline-sky-500"
            >
              ✕
            </button>
          </div>
        </header>

        {downloads.length === 0 ? (
          <p className="rounded-xl bg-neutral-800/50 p-5 text-neutral-400">
            Bu oturumda henüz bir şey indirilmedi.
          </p>
        ) : (
          <ul className="space-y-3">
            {downloads.map((entry) => (
              <DownloadRow
                key={entry.id}
                entry={entry}
                now={now}
                problem={problem?.id === entry.id ? problem.text : null}
                onAction={(action) => {
                  act(action, entry)
                }}
              />
            ))}
          </ul>
        )}
      </div>
    </div>
  )
}

function DownloadRow({
  entry,
  now,
  problem,
  onAction
}: {
  entry: DownloadEntry
  now: number
  problem: string | null
  onAction: (action: DownloadAction) => void
}): React.JSX.Element {
  const progress = progressOf(entry)
  const faded = entry.status === 'cancelled' || entry.status === 'deleted'
  return (
    <li
      aria-label={entry.fileName}
      className={`rounded-xl bg-neutral-800/50 p-4 ${faded ? 'opacity-60' : ''}`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate font-medium text-neutral-50" title={entry.fileName}>
            {entry.fileName}
          </p>
          <p className="text-xs text-neutral-400">
            {entry.source}
            {entry.isProgram && (
              <span
                className="ml-2 rounded bg-amber-500/20 px-1.5 py-0.5 text-amber-300"
                title="Açıldığında program olarak çalışır. Teneke içeriği taramaz; yalnızca türüne bakar."
              >
                Program dosyası
              </span>
            )}
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap justify-end gap-1">
          {entry.status === 'progressing' && (
            <RowButton
              onClick={() => {
                onAction('pause')
              }}
            >
              Duraklat
            </RowButton>
          )}
          {(entry.status === 'paused' || (entry.status === 'interrupted' && entry.canResume)) && (
            <RowButton
              onClick={() => {
                onAction('resume')
              }}
            >
              Devam
            </RowButton>
          )}
          {isRunning(entry) && (
            <RowButton
              onClick={() => {
                onAction('cancel')
              }}
            >
              İptal
            </RowButton>
          )}
          {entry.status === 'completed' && (
            <>
              <RowButton
                primary
                onClick={() => {
                  onAction('open')
                }}
              >
                Aç
              </RowButton>
              <RowButton
                onClick={() => {
                  onAction('show')
                }}
              >
                Klasörde göster
              </RowButton>
            </>
          )}
          {!isRunning(entry) && entry.status !== 'awaiting' && (
            <RowButton
              label={`${entry.fileName} listeden kaldır`}
              onClick={() => {
                onAction('remove')
              }}
            >
              ✕
            </RowButton>
          )}
        </div>
      </div>
      {isRunning(entry) && (
        <div
          role="progressbar"
          aria-label={`${entry.fileName} indiriliyor`}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={progress === null ? undefined : Math.round(progress * 100)}
          className="mt-3 h-1.5 overflow-hidden rounded-full bg-neutral-700"
        >
          <div
            className={`h-full rounded-full ${entry.status === 'paused' ? 'bg-neutral-400' : 'bg-sky-500'} ${progress === null ? 'loading-bar w-1/3' : ''}`}
            style={progress === null ? undefined : { width: `${String(progress * 100)}%` }}
          />
        </div>
      )}
      <p className="mt-2 text-sm text-neutral-300" data-testid="download-status">
        {progress !== null && isRunning(entry) ? `%${String(Math.floor(progress * 100))} · ` : ''}
        {statusText(entry, now)}
      </p>
      {problem !== null && <p className="mt-1 text-sm text-red-400">{problem}</p>}
    </li>
  )
}

function RowButton({
  onClick,
  children,
  label,
  primary = false
}: {
  onClick: () => void
  children: React.ReactNode
  label?: string
  primary?: boolean
}): React.JSX.Element {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      className={`rounded-lg px-2.5 py-1 text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-400 ${
        primary
          ? 'bg-sky-600 text-white hover:bg-sky-500'
          : 'bg-neutral-700 text-neutral-100 hover:bg-neutral-600'
      }`}
    >
      {children}
    </button>
  )
}
