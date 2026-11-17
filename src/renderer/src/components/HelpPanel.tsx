import { useEffect, useRef, useState } from 'react'
import { HELP_TOPICS, searchHelp, type HelpRecipe } from '../lib/help-topics'
import { settingsSectionTitle, type SettingsSectionId } from '../lib/settings-sections'
import { AboutDetails } from './AboutDetails'

interface HelpPanelProps {
  onClose: () => void
  /** "Open this setting": closes help and shows that section of the settings. */
  onOpenSetting: (section: SettingsSectionId) => void
}

/**
 * Help and how-to pages, drawn by the UI over the page area like the settings
 * panel. The texts are bundled with the app (lib/help-topics.ts); nothing is
 * loaded from the internet.
 */
export function HelpPanel({ onClose, onOpenSetting }: HelpPanelProps): React.JSX.Element {
  const panelRef = useRef<HTMLDivElement>(null)
  const [query, setQuery] = useState('')
  const [chosenId, setChosenId] = useState(HELP_TOPICS[0]?.id ?? '')

  useEffect(() => {
    panelRef.current?.focus()
  }, [])

  const found = searchHelp(query)
  // While searching, the first match is shown unless the chosen one matches too.
  const topic = found.find((item) => item.id === chosenId) ?? found[0] ?? null

  return (
    <div
      ref={panelRef}
      role="dialog"
      aria-label="Yardım"
      tabIndex={-1}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault()
          onClose()
        }
      }}
      className="flex min-h-0 flex-1 flex-col bg-neutral-900 text-neutral-200 outline-none select-text"
    >
      <header className="flex shrink-0 items-center justify-between px-6 pt-6 pb-4">
        <h1 className="text-2xl font-semibold text-neutral-50">Yardım ve nasıl yapılır</h1>
        <button
          type="button"
          onClick={onClose}
          aria-label="Yardımı kapat"
          title="Kapat (Esc)"
          className="rounded-full px-3 py-1 text-neutral-300 hover:bg-neutral-800 focus-visible:outline-2 focus-visible:outline-sky-500"
        >
          ✕
        </button>
      </header>

      <div className="flex min-h-0 flex-1 flex-col gap-4 px-6 pb-6 md:flex-row">
        <nav
          aria-label="Yardım konuları"
          className="flex max-h-48 shrink-0 flex-col gap-2 md:max-h-none md:w-64"
        >
          <input
            type="search"
            value={query}
            maxLength={100}
            placeholder="Yardımda ara"
            aria-label="Yardımda ara"
            onChange={(event) => {
              setQuery(event.target.value)
            }}
            className="rounded-lg bg-neutral-800 px-3 py-2 text-sm text-neutral-100 outline-none placeholder:text-neutral-500 focus-visible:outline-2 focus-visible:outline-sky-500"
          />
          <ul className="min-h-0 flex-1 space-y-1 overflow-y-auto">
            {found.map((item) => (
              <li key={item.id}>
                <button
                  type="button"
                  aria-current={item.id === topic?.id ? 'page' : undefined}
                  onClick={() => {
                    setChosenId(item.id)
                  }}
                  className={`w-full rounded-lg px-3 py-2 text-left text-sm focus-visible:outline-2 focus-visible:outline-sky-500 ${
                    item.id === topic?.id
                      ? 'bg-sky-500/20 text-sky-100'
                      : 'text-neutral-300 hover:bg-neutral-800'
                  }`}
                >
                  {item.title}
                </button>
              </li>
            ))}
          </ul>
        </nav>

        <article
          aria-label={topic?.title ?? 'Sonuç yok'}
          className="min-h-0 flex-1 overflow-y-auto rounded-xl bg-neutral-800/50 p-5"
        >
          {topic === null ? (
            <p className="text-sm text-neutral-400">
              “{query}” için bir konu bulunamadı. Daha kısa bir kelime dene.
            </p>
          ) : (
            <>
              <h2 className="text-xl font-semibold text-neutral-50">{topic.title}</h2>
              <p className="mt-1 text-sm text-neutral-400">{topic.summary}</p>
              {topic.about && (
                <div className="mt-4">
                  <AboutDetails />
                </div>
              )}
              <div className="mt-4 space-y-5">
                {topic.recipes.map((recipe) => (
                  <Recipe key={recipe.heading} recipe={recipe} onOpenSetting={onOpenSetting} />
                ))}
              </div>
              {topic.shortcuts && (
                <table className="mt-4 w-full text-left text-sm">
                  <thead className="sr-only">
                    <tr>
                      <th>Kısayol</th>
                      <th>Ne yapar</th>
                    </tr>
                  </thead>
                  <tbody>
                    {topic.shortcuts.map(([keys, what]) => (
                      <tr key={keys} className="border-t border-neutral-700/60">
                        <th scope="row" className="py-2 pr-4 font-medium whitespace-nowrap">
                          {keys}
                        </th>
                        <td className="py-2 text-neutral-300">{what}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </>
          )}
        </article>
      </div>
    </div>
  )
}

function Recipe({
  recipe,
  onOpenSetting
}: {
  recipe: HelpRecipe
  onOpenSetting: (section: SettingsSectionId) => void
}): React.JSX.Element {
  const { setting } = recipe
  return (
    <section aria-label={recipe.heading}>
      <h3 className="font-semibold text-neutral-100">{recipe.heading}</h3>
      {recipe.steps.length === 1 ? (
        <p className="mt-1 text-sm">{recipe.steps[0]}</p>
      ) : (
        <ol className="mt-1 list-decimal space-y-1 pl-5 text-sm">
          {recipe.steps.map((step) => (
            <li key={step}>{step}</li>
          ))}
        </ol>
      )}
      {recipe.note !== undefined && (
        <p className="mt-2 text-sm text-neutral-400">Not: {recipe.note}</p>
      )}
      {setting !== undefined && (
        <button
          type="button"
          onClick={() => {
            onOpenSetting(setting)
          }}
          className="mt-2 rounded-lg bg-sky-600 px-3 py-1.5 text-sm text-white hover:bg-sky-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-400"
        >
          Bu ayarı aç: {settingsSectionTitle(setting)} →
        </button>
      )}
    </section>
  )
}
