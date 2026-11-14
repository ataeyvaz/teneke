import { useEffect, useState } from 'react'
import { formatElapsed } from '../lib/recording'

interface RecordingIndicatorProps {
  /** Milliseconds recorded so far. */
  elapsed: () => number
  /** The recording stops by itself after this long. */
  limitMs: number
  withSound: boolean
  stopping: boolean
  onStop: () => void
}

/** Toolbar while recording: red dot, time, "Durdur". */
export function RecordingIndicator({
  elapsed,
  limitMs,
  withSound,
  stopping,
  onStop
}: RecordingIndicatorProps): React.JSX.Element {
  const [, setTick] = useState(0)
  useEffect(() => {
    const timer = setInterval(() => {
      setTick((tick) => tick + 1)
    }, 500)
    return () => {
      clearInterval(timer)
    }
  }, [])

  return (
    <div
      role="status"
      aria-label="Video kaydediliyor"
      className="flex shrink-0 items-center gap-2 rounded-md bg-red-950/60 py-1 pr-1 pl-2 text-sm text-neutral-100 ring-1 ring-red-800"
    >
      <span aria-hidden className="recording-dot h-2.5 w-2.5 rounded-full bg-red-500" />
      <span className="tabular-nums" data-testid="recording-time">
        {formatElapsed(Math.min(elapsed(), limitMs))}
      </span>
      <span className="text-neutral-400 tabular-nums">/ {formatElapsed(limitMs)}</span>
      {withSound && <span className="text-xs text-red-200">sesli</span>}
      <button
        type="button"
        disabled={stopping}
        title="Kaydı durdur ve Videolar\Teneke klasörüne kaydet"
        className="rounded bg-red-600 px-2 py-0.5 text-white hover:bg-red-500 focus-visible:outline-2 focus-visible:outline-sky-500 disabled:opacity-60"
        onClick={onStop}
      >
        {stopping ? 'Kaydediliyor…' : 'Durdur'}
      </button>
    </div>
  )
}
