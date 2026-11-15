import { useEffect, useRef } from 'react'
import type { HiddenTabSummary } from '@shared/ipc'
import { hostLabel } from '../lib/history'
import { run } from '../lib/ipc'

interface HiddenTabsPanelProps {
  tabs: HiddenTabSummary[]
  onClose: () => void
}

/**
 * The hidden tabs (Ctrl+Shift+H, or the tab menu): bring one or all back,
 * or close them. Drawn over the page area like the settings.
 */
export function HiddenTabsPanel({ tabs, onClose }: HiddenTabsPanelProps): React.JSX.Element {
  const panelRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    panelRef.current?.focus()
  }, [])

  return (
    <div
      ref={panelRef}
      role="dialog"
      aria-label="Gizli sekmeler"
      tabIndex={-1}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault()
          onClose()
        }
      }}
      className="min-h-0 flex-1 overflow-y-auto bg-neutral-900 px-6 py-6 text-neutral-200 outline-none"
    >
      <div className="mx-auto max-w-2xl space-y-4">
        <header className="flex items-center justify-between gap-2">
          <h1 className="text-2xl font-semibold text-neutral-50">Gizli sekmeler</h1>
          <div className="flex items-center gap-1">
            {tabs.length > 1 && (
              <button
                type="button"
                onClick={() => {
                  run('showAllHiddenTabs', window.teneke.showAllHiddenTabs())
                  onClose()
                }}
                className="rounded-lg bg-sky-600 px-3 py-1 text-sm text-white hover:bg-sky-500 focus-visible:outline-2 focus-visible:outline-sky-400"
              >
                Hepsini göster
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Gizli sekmeleri kapat"
              title="Kapat (Esc)"
              className="rounded-full px-3 py-1 text-neutral-300 hover:bg-neutral-800 focus-visible:outline-2 focus-visible:outline-sky-500"
            >
              ✕
            </button>
          </div>
        </header>

        {tabs.length === 0 ? (
          <p className="text-sm text-neutral-400">
            Gizli sekme yok. Bir sekmeyi gizlemek için sekmeye sağ tıkla ve “Sekmeyi gizle”yi seç.
          </p>
        ) : (
          <ul
            aria-label="Gizli sekmeler listesi"
            className="divide-y divide-neutral-800 rounded-lg bg-neutral-800/50"
          >
            {tabs.map((tab) => {
              const name = tab.startPage
                ? 'Yeni sekme'
                : tab.title === ''
                  ? hostLabel(tab.url)
                  : tab.title
              return (
                <li key={tab.id} className="flex items-center gap-2 px-3 py-2 text-sm">
                  <span className="flex min-w-0 flex-1 items-baseline gap-2">
                    {tab.audible && (
                      <span role="img" aria-label="Ses çalıyor" title="Bu sekmede ses çalıyor">
                        🔊
                      </span>
                    )}
                    <span className="truncate text-neutral-100">{name}</span>
                    {!tab.startPage && (
                      <span className="shrink-0 truncate text-xs text-neutral-500">
                        {hostLabel(tab.url)}
                      </span>
                    )}
                  </span>
                  <button
                    type="button"
                    aria-label={`${name} göster`}
                    onClick={() => {
                      run('showHiddenTab', window.teneke.showHiddenTab(tab.id))
                      onClose()
                    }}
                    className="rounded-md bg-neutral-700 px-2.5 py-0.5 text-neutral-100 hover:bg-neutral-600 focus-visible:outline-2 focus-visible:outline-sky-500"
                  >
                    Göster
                  </button>
                  <button
                    type="button"
                    aria-label={`${name} kapat`}
                    title="Sekmeyi kapat"
                    onClick={() => {
                      run('closeTab', window.teneke.closeTab(tab.id))
                    }}
                    className="rounded-full px-2 text-neutral-400 hover:bg-neutral-700 hover:text-neutral-100 focus-visible:outline-2 focus-visible:outline-sky-500"
                  >
                    ✕
                  </button>
                </li>
              )
            })}
          </ul>
        )}
      </div>
    </div>
  )
}
