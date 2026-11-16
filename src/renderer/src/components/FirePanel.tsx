import { useEffect, useRef, useState } from 'react'
import { FIRE_RANGES, type FirePreview, type FireRange, type FireResult } from '@shared/fire'
import { previewText } from '../lib/fire'
import { run } from '../lib/ipc'

interface FirePanelProps {
  /** The protected sites (setting), kept up to date by the settings. */
  protectedSites: string[]
  onClose: () => void
  onBurnt: (result: FireResult) => void
}

const RANGE_LABELS: Record<FireRange, string> = {
  hour: 'Son 1 saat',
  today: 'Bugün',
  all: 'Tümü'
}

/**
 * The fire button's dialog (🔥 or Ctrl+Shift+Delete): pick a time range,
 * see what goes and which sites are protected, then burn. Drawn over the
 * page area like the other panels.
 */
export function FirePanel({ protectedSites, onClose, onBurnt }: FirePanelProps): React.JSX.Element {
  const panelRef = useRef<HTMLDivElement>(null)
  const [range, setRange] = useState<FireRange>('hour')
  const [preview, setPreview] = useState<FirePreview | null>(null)
  const [burning, setBurning] = useState(false)

  useEffect(() => {
    panelRef.current?.focus()
  }, [])
  useEffect(() => {
    let current = true
    run(
      'firePreview',
      window.teneke.firePreview(range).then((loaded) => {
        if (current) setPreview(loaded)
      })
    )
    return () => {
      current = false
    }
  }, [range, protectedSites])

  const burn = (): void => {
    if (burning) return
    setBurning(true)
    run(
      'fireBurn',
      window.teneke
        .fireBurn(range)
        .then(onBurnt)
        .finally(() => {
          setBurning(false)
        })
    )
  }

  return (
    <div
      ref={panelRef}
      role="dialog"
      aria-label="Yangın düğmesi"
      tabIndex={-1}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault()
          onClose()
        }
      }}
      className="min-h-0 flex-1 overflow-y-auto bg-neutral-900 px-6 py-6 text-neutral-200 outline-none"
    >
      <div className="mx-auto max-w-xl space-y-5">
        <header className="flex items-center justify-between gap-2">
          <h1 className="text-2xl font-semibold text-neutral-50">🔥 Tarama verilerini sil</h1>
          <button
            type="button"
            onClick={onClose}
            aria-label="Yangın penceresini kapat"
            title="Kapat (Esc)"
            className="rounded-full px-3 py-1 text-neutral-300 hover:bg-neutral-800 focus-visible:outline-2 focus-visible:outline-sky-500"
          >
            ✕
          </button>
        </header>

        <fieldset className="space-y-2">
          <legend className="mb-2 text-sm font-medium text-neutral-300">Ne kadarı silinsin?</legend>
          <div role="radiogroup" aria-label="Silinecek süre" className="flex flex-wrap gap-2">
            {FIRE_RANGES.map((choice) => (
              <label
                key={choice}
                className={`flex cursor-pointer items-center gap-2 rounded-lg px-3 py-2 text-sm ${
                  range === choice ? 'bg-orange-500/20 text-orange-200' : 'bg-neutral-800'
                } hover:bg-neutral-700`}
              >
                <input
                  type="radio"
                  name="fireRange"
                  checked={range === choice}
                  onChange={() => {
                    setRange(choice)
                  }}
                />
                {RANGE_LABELS[choice]}
              </label>
            ))}
          </div>
          <p aria-live="polite" className="text-sm text-neutral-300">
            {previewText(preview)}
          </p>
        </fieldset>

        <section className="space-y-1 text-sm text-neutral-400">
          <h2 className="font-medium text-neutral-300">Silinenler</h2>
          <ul className="list-disc space-y-0.5 pl-5">
            <li>Çerezler ve site verileri (bu sitelerdeki oturumların kapanır)</li>
            <li>Geçmiş, geri/ileri listeleri ve kapatılan sekmeler</li>
            <li>Önbellek ve indirme listesi (indirilen dosyalar kalır)</li>
          </ul>
          <p>Açık sekmeler kapanmaz; sayfalar yeniden yüklenir. Gizli pencerelere dokunulmaz.</p>
        </section>

        <section className="space-y-2">
          <h2 className="text-sm font-medium text-neutral-300">Korunan siteler</h2>
          {protectedSites.length === 0 ? (
            <p className="text-sm text-neutral-400">
              Korunan site yok. Oturumunun açık kalmasını istediğin bir sitede sağ tıkla ve “Bu
              siteyi yangından koru”yu seç.
            </p>
          ) : (
            <ul aria-label="Korunan siteler" className="flex flex-wrap gap-1.5">
              {protectedSites.map((site) => (
                <li
                  key={site}
                  className="rounded-full bg-emerald-700/30 px-2.5 py-0.5 text-sm text-emerald-200"
                >
                  {site}
                </li>
              ))}
            </ul>
          )}
        </section>

        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg px-4 py-2 text-sm text-neutral-300 hover:bg-neutral-800 focus-visible:outline-2 focus-visible:outline-sky-500"
          >
            Vazgeç
          </button>
          <button
            type="button"
            disabled={burning}
            onClick={burn}
            className="rounded-lg bg-orange-600 px-4 py-2 text-sm font-medium text-white hover:bg-orange-500 focus-visible:outline-2 focus-visible:outline-orange-300 disabled:opacity-60"
          >
            {burning ? 'Siliniyor…' : 'Yak'}
          </button>
        </div>
      </div>
    </div>
  )
}
