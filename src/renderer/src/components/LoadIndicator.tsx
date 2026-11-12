import type { LoadPhase } from '@shared/ipc'
import { indicatorOf, type IndicatorTone } from '../lib/load-indicator'

// Full class names (not built from strings) so Tailwind keeps them.
const TONE_CLASS: Record<IndicatorTone, string> = {
  neutral: 'fill-neutral-600',
  yellow: 'fill-yellow-400',
  lime: 'fill-lime-400',
  lightGreen: 'fill-green-400',
  green: 'fill-green-500',
  red: 'fill-red-500'
}

interface LoadIndicatorProps {
  phase: LoadPhase
  online: boolean
}

/**
 * Round light next to the address bar: yellow while loading starts, turning
 * green step by step, fully green when loaded, red when loading failed or the
 * internet connection is gone. Colours fade into each other.
 */
export function LoadIndicator({ phase, online }: LoadIndicatorProps): React.JSX.Element {
  const indicator = indicatorOf(phase, online)
  return (
    <span
      role="status"
      aria-label={indicator.label}
      title={indicator.label}
      data-tone={indicator.tone}
      className="flex size-6 shrink-0 items-center justify-center"
    >
      <svg viewBox="0 0 16 16" className="size-3.5" aria-hidden="true">
        <circle
          cx="8"
          cy="8"
          r="7"
          className={`${TONE_CLASS[indicator.tone]} transition-[fill] duration-500 ${
            indicator.busy ? 'motion-safe:animate-pulse' : ''
          }`}
        />
      </svg>
    </span>
  )
}
