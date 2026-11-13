import { useState } from 'react'
import type { TabList, TabSummary } from '@shared/ipc'
import { tabInitial, tabLabel } from '../lib/display'
import { run } from '../lib/ipc'

interface TabStripProps {
  list: TabList
}

/**
 * Row of tabs above the toolbar. Click switches, middle click or ✕ closes,
 * "+" opens a new tab, dragging a tab reorders it. Only tabs dragged inside
 * this strip are accepted as drops (links or files dropped from elsewhere are
 * ignored).
 */
export function TabStrip({ list }: TabStripProps): React.JSX.Element {
  const [draggedId, setDraggedId] = useState<number | null>(null)

  return (
    <div className="flex h-9 shrink-0 items-end bg-neutral-950 px-2">
      <div
        role="tablist"
        aria-label="Sekmeler"
        className="tab-scroll flex min-w-0 items-end gap-0.5 overflow-x-auto"
      >
        {list.tabs.map((tab, index) => (
          <TabItem
            key={tab.id}
            tab={tab}
            active={tab.id === list.activeId}
            inSplit={
              list.split !== null && (list.split.leftId === tab.id || list.split.rightId === tab.id)
            }
            dragging={tab.id === draggedId}
            onDragStart={() => {
              setDraggedId(tab.id)
            }}
            onDragEnd={() => {
              setDraggedId(null)
            }}
            acceptsDrop={draggedId !== null && draggedId !== tab.id}
            onDrop={() => {
              if (draggedId !== null) run('moveTab', window.teneke.moveTab(draggedId, index))
              setDraggedId(null)
            }}
          />
        ))}
      </div>
      <button
        type="button"
        title="Yeni sekme (Ctrl+T)"
        aria-label="Yeni sekme"
        onClick={() => {
          run('newTab', window.teneke.newTab())
        }}
        className="mb-1 ml-1 flex size-7 shrink-0 items-center justify-center rounded-full text-neutral-300 hover:bg-neutral-800 focus-visible:outline-2 focus-visible:outline-sky-500"
      >
        <svg
          viewBox="0 0 24 24"
          className="size-4"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          aria-hidden="true"
        >
          <path d="M12 5v14M5 12h14" />
        </svg>
      </button>
    </div>
  )
}

interface TabItemProps {
  tab: TabSummary
  active: boolean
  /** Shown side by side with another tab (split view). */
  inSplit: boolean
  dragging: boolean
  acceptsDrop: boolean
  onDragStart: () => void
  onDragEnd: () => void
  onDrop: () => void
}

function TabItem({
  tab,
  active,
  inSplit,
  dragging,
  acceptsDrop,
  onDragStart,
  onDragEnd,
  onDrop
}: TabItemProps): React.JSX.Element {
  const label = tab.startPage ? 'Yeni sekme' : tabLabel(tab.title, tab.url)
  const activate = (): void => {
    run('activateTab', window.teneke.activateTab(tab.id))
  }
  const close = (): void => {
    run('closeTab', window.teneke.closeTab(tab.id))
  }

  return (
    <div
      role="tab"
      aria-selected={active}
      tabIndex={active ? 0 : -1}
      title={`${tab.url === '' ? label : `${label}\n${tab.url}`}${
        tab.asleep ? '\nUyuyor: bellek boşaltıldı, tıklayınca yeniden yüklenir' : ''
      }`}
      data-asleep={tab.asleep ? 'true' : undefined}
      draggable
      onClick={activate}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault()
          activate()
        }
      }}
      // Middle button: close (mousedown is cancelled so no autoscroll starts).
      onMouseDown={(event) => {
        if (event.button === 1) event.preventDefault()
      }}
      onAuxClick={(event) => {
        if (event.button === 1) close()
      }}
      // Right click: the browser's own tab menu (drawn natively by main).
      onContextMenu={(event) => {
        event.preventDefault()
        run('showTabMenu', window.teneke.showTabMenu(tab.id))
      }}
      onDragStart={(event) => {
        event.dataTransfer.effectAllowed = 'move'
        onDragStart()
      }}
      onDragEnd={onDragEnd}
      onDragOver={(event) => {
        if (!acceptsDrop) return
        event.preventDefault()
        event.dataTransfer.dropEffect = 'move'
      }}
      onDrop={(event) => {
        if (!acceptsDrop) return
        event.preventDefault()
        onDrop()
      }}
      className={`group flex h-8 w-56 min-w-12 shrink cursor-default items-center gap-2 rounded-t-lg pr-1 pl-2 text-xs focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-sky-500 ${
        active
          ? 'bg-neutral-900 text-neutral-100'
          : 'text-neutral-400 hover:bg-neutral-800 hover:text-neutral-200'
      } ${dragging || tab.asleep ? 'opacity-50' : ''} ${inSplit ? 'border-t-2 border-sky-500' : ''}`}
      data-split={inSplit ? 'true' : undefined}
    >
      <TabIcon tab={tab} />
      <span className="min-w-0 flex-1 truncate">{label}</span>
      <button
        type="button"
        tabIndex={-1}
        title="Sekmeyi kapat (Ctrl+W)"
        aria-label={`Sekmeyi kapat: ${label}`}
        onClick={(event) => {
          event.stopPropagation()
          close()
        }}
        className="flex size-5 shrink-0 items-center justify-center rounded text-neutral-400 hover:bg-neutral-700 hover:text-neutral-100"
      >
        <svg
          viewBox="0 0 24 24"
          className="size-3.5"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.5"
          strokeLinecap="round"
          aria-hidden="true"
        >
          <path d="M18 6 6 18M6 6l12 12" />
        </svg>
      </button>
    </div>
  )
}

/** Spinner while loading, red mark after a failed load, else the site's initial. */
function TabIcon({ tab }: { tab: TabSummary }): React.JSX.Element {
  if (tab.isLoading) {
    return (
      <svg
        viewBox="0 0 16 16"
        className="size-4 shrink-0 motion-safe:animate-spin"
        aria-hidden="true"
      >
        <circle cx="8" cy="8" r="6" fill="none" className="stroke-neutral-700" strokeWidth="2" />
        <path
          d="M8 2a6 6 0 0 1 6 6"
          fill="none"
          className="stroke-sky-400"
          strokeWidth="2"
          strokeLinecap="round"
        />
      </svg>
    )
  }
  if (tab.hasError) {
    return (
      <span
        aria-label="Yüklenemedi"
        className="flex size-4 shrink-0 items-center justify-center rounded-full bg-red-500 text-[10px] font-bold text-white"
      >
        !
      </span>
    )
  }
  return (
    <span
      aria-hidden="true"
      className="flex size-4 shrink-0 items-center justify-center rounded bg-neutral-700 text-[10px] font-semibold text-neutral-200"
    >
      {tabInitial(tab.url)}
    </span>
  )
}
