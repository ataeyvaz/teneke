import { useState } from 'react'
import type { TabList, TabSummary } from '@shared/ipc'
import { isIconDataUrl, tabInitial, tabLabel } from '../lib/display'
import { run } from '../lib/ipc'

interface TabStripProps {
  list: TabList
  /** Row above the toolbar, or a list on the left (layout setting). */
  vertical?: boolean
  /** Left list narrowed to icons only. */
  collapsed?: boolean
  /** Left list: the "narrow / widen" button was pressed. */
  onToggleCollapsed?: () => void
}

/**
 * The tabs: a row above the toolbar, or a list on the left of the page.
 * Click switches, middle click or ✕ closes, "+" opens a new tab, dragging a
 * tab reorders it. Only tabs dragged inside this strip are accepted as drops
 * (links or files dropped from elsewhere are ignored).
 */
export function TabStrip({
  list,
  vertical = false,
  collapsed = false,
  onToggleCollapsed
}: TabStripProps): React.JSX.Element {
  const [draggedId, setDraggedId] = useState<number | null>(null)
  const iconsOnly = vertical && collapsed

  return (
    <div
      className={
        vertical
          ? `flex h-full shrink-0 flex-col gap-1 bg-neutral-950 py-2 ${iconsOnly ? 'w-12 items-center px-1' : 'w-60 px-2'}`
          : 'flex h-9 shrink-0 items-end bg-neutral-950 px-2'
      }
    >
      {vertical && (
        <button
          type="button"
          aria-label={collapsed ? 'Sekme listesini genişlet' : 'Sekme listesini daralt'}
          title={collapsed ? 'Sekme listesini genişlet' : 'Sekme listesini daralt'}
          aria-pressed={collapsed}
          onClick={onToggleCollapsed}
          className="flex size-8 shrink-0 items-center justify-center self-start rounded-lg text-neutral-300 hover:bg-neutral-800 focus-visible:outline-2 focus-visible:outline-sky-500"
        >
          <svg
            viewBox="0 0 24 24"
            className="size-4"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <rect x="3" y="4" width="18" height="16" rx="2" />
            <path d="M9 4v16" />
            <path d={collapsed ? 'm13 10 2 2-2 2' : 'm16 10-2 2 2 2'} />
          </svg>
        </button>
      )}
      <div
        role="tablist"
        aria-label="Sekmeler"
        aria-orientation={vertical ? 'vertical' : 'horizontal'}
        className={
          vertical
            ? 'tab-scroll flex min-h-0 w-full flex-col gap-0.5 overflow-y-auto'
            : 'tab-scroll flex min-w-0 items-end gap-0.5 overflow-x-auto'
        }
      >
        {list.tabs.map((tab, index) => (
          <TabItem
            key={tab.id}
            tab={tab}
            vertical={vertical}
            iconsOnly={iconsOnly}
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
        className={`flex size-7 shrink-0 items-center justify-center rounded-full text-neutral-300 hover:bg-neutral-800 focus-visible:outline-2 focus-visible:outline-sky-500 ${vertical ? (iconsOnly ? '' : 'ml-1') : 'mb-1 ml-1'}`}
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
  vertical: boolean
  /** Narrow left list: icon only (the name shows as a tooltip). */
  iconsOnly: boolean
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
  vertical,
  iconsOnly,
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
      className={`group flex cursor-default items-center gap-2 text-xs focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-sky-500 ${
        vertical
          ? `h-9 shrink-0 rounded-lg ${iconsOnly ? 'w-10 justify-center' : 'w-full pr-1 pl-2'}`
          : 'h-8 w-56 min-w-12 shrink rounded-t-lg pr-1 pl-2'
      } ${
        active
          ? vertical
            ? 'bg-neutral-800 text-neutral-100'
            : 'bg-neutral-900 text-neutral-100'
          : 'text-neutral-400 hover:bg-neutral-800 hover:text-neutral-200'
      } ${dragging || tab.asleep ? 'opacity-50' : ''} ${
        inSplit ? (vertical ? 'border-l-2 border-sky-500' : 'border-t-2 border-sky-500') : ''
      }`}
      data-split={inSplit ? 'true' : undefined}
    >
      <TabIcon tab={tab} />
      {!iconsOnly && <span className="min-w-0 flex-1 truncate">{label}</span>}
      {/* Icons only: no ✕ (middle click and the tab menu still close it). */}
      {!iconsOnly && (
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
      )}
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
  // Only main's own small PNG (never an address the page chose).
  if (tab.favicon !== null && !tab.startPage && isIconDataUrl(tab.favicon)) {
    return (
      <img
        src={tab.favicon}
        alt=""
        aria-hidden="true"
        data-testid="tab-favicon"
        draggable={false}
        className="size-4 shrink-0 rounded-sm"
      />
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
