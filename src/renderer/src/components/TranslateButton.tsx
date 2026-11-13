import type { TabTranslation } from '@shared/translation'
import { run } from '../lib/ipc'
import { translateButtonView } from '../lib/translation'

/** Address bar companion: translate / show original / Google Translate. */
export function TranslateButton({ offer }: { offer: TabTranslation }): React.JSX.Element {
  const view = translateButtonView(offer)
  const { action } = view
  return (
    <button
      type="button"
      title={view.title}
      disabled={action === null}
      aria-busy={view.busy}
      onClick={() => {
        if (action !== null) run('translatePage', window.teneke.translatePage(action))
      }}
      className={`flex h-8 shrink-0 items-center gap-1.5 rounded-full px-3 text-sm whitespace-nowrap focus-visible:outline-2 focus-visible:outline-sky-500 ${
        offer.status === 'translated'
          ? 'bg-sky-500/20 text-sky-200 hover:bg-sky-500/30'
          : 'bg-neutral-700/60 text-neutral-100 hover:bg-neutral-700 disabled:cursor-default disabled:text-neutral-300 disabled:hover:bg-neutral-700/60'
      }`}
    >
      <svg
        viewBox="0 0 24 24"
        className={`size-4 ${view.busy ? 'animate-pulse' : ''}`}
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M4 5h8M8 3v2M10 5c-1 4-3.5 7-6 8.5M6 9c1.2 2 3 3.5 5 4.5" />
        <path d="m12 21 4-9 4 9M13.5 18h5" />
      </svg>
      {view.text}
    </button>
  )
}
