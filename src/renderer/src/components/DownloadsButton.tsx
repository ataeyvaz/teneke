import type { DownloadEntry } from '@shared/ipc'
import { isRunning, overallProgress } from '../lib/downloads'
import { NavButton } from './NavButton'

interface DownloadsButtonProps {
  downloads: DownloadEntry[]
  open: boolean
  onClick: () => void
}

/**
 * Toolbar "İndirmeler" button. While files download, a ring around the icon
 * fills up and the percentage stands next to it, so progress is visible
 * without opening the panel (which would cover the page).
 */
export function DownloadsButton({
  downloads,
  open,
  onClick
}: DownloadsButtonProps): React.JSX.Element {
  const progress = overallProgress(downloads)
  const running = downloads.filter(isRunning).length
  const percent = typeof progress === 'number' ? `%${String(Math.floor(progress * 100))}` : null
  const title =
    progress === undefined
      ? 'İndirmeler'
      : `İndirmeler: ${String(running)} dosya iniyor${percent === null ? '' : ` (${percent})`}`
  return (
    <div className="flex shrink-0 items-center">
      <NavButton label="İndirmeler" title={title} pressed={open} onClick={onClick}>
        <path d="M12 6v9M8 11l4 4 4-4M7 18h10" />
        {progress !== undefined && (
          <>
            <circle cx="12" cy="12" r="10.5" strokeWidth="1.5" className="text-neutral-700" />
            <circle
              cx="12"
              cy="12"
              r="10.5"
              strokeWidth="1.5"
              pathLength={100}
              strokeDasharray={progress === null ? '25 75' : `${String(progress * 100)} 100`}
              transform="rotate(-90 12 12)"
              className={`text-sky-400 ${progress === null ? 'spin-ring' : ''}`}
            />
          </>
        )}
      </NavButton>
      {percent !== null && (
        <span aria-hidden="true" className="pr-1 text-xs text-sky-300 tabular-nums">
          {percent}
        </span>
      )}
    </div>
  )
}
