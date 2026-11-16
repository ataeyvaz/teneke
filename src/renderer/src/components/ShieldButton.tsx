import type { ShieldStatus } from '@shared/permissions'
import { run } from '../lib/ipc'
import { shieldBadge, shieldTitle } from '../lib/shield'

/**
 * Privacy dashboard: a shield next to the address bar with the number of
 * ads and trackers blocked on this page. Click: main's menu lists whose they
 * are and has the switch for the site.
 */
export function ShieldButton({ shield }: { shield: ShieldStatus }): React.JSX.Element {
  const badge = shieldBadge(shield)
  return (
    <button
      type="button"
      aria-label="Gizlilik kalkanı"
      title={shieldTitle(shield)}
      onClick={() => {
        run('showShieldMenu', window.teneke.showShieldMenu())
      }}
      className={`flex h-8 shrink-0 items-center gap-1 rounded-full px-2 hover:bg-neutral-700 focus-visible:outline-2 focus-visible:outline-sky-500 ${
        shield.blocking ? 'text-emerald-300' : 'text-neutral-500'
      }`}
    >
      <svg
        viewBox="0 0 24 24"
        className="size-5"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M12 3 5 6v5c0 4.5 3 8.3 7 10 4-1.7 7-5.5 7-10V6z" />
        {!shield.blocking && <path d="m4 4 16 16" />}
      </svg>
      {badge !== null && (
        <span data-testid="shield-count" className="text-xs font-medium tabular-nums">
          {badge}
        </span>
      )}
    </button>
  )
}
