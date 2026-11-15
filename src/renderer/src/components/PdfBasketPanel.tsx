import { useEffect, useRef, useState } from 'react'
import type { PdfBasketItem, PdfLayout, PdfSaveResult } from '@shared/capture'
import { run } from '../lib/ipc'
import { PDF_LAYOUT_CHOICES } from '../lib/capture'

interface PdfBasketPanelProps {
  items: PdfBasketItem[]
  /** The layout used last time (a setting). */
  layout: PdfLayout
  onClose: () => void
  /** A PDF was written (or could not be). */
  onSaved: (result: PdfSaveResult) => void
}

/**
 * "PDF sepeti": the screenshots collected for one PDF, drawn over the page
 * area like the settings. The pictures stay in the main process; this shows
 * small previews, changes their order by id and asks for the PDF. Where the
 * file goes (Belgeler\Teneke) is the main process' business.
 */
export function PdfBasketPanel({
  items,
  layout,
  onClose,
  onSaved
}: PdfBasketPanelProps): React.JSX.Element {
  const panelRef = useRef<HTMLDivElement>(null)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    panelRef.current?.focus()
  }, [])

  const save = (): void => {
    if (saving || items.length === 0) return
    setSaving(true)
    window.teneke
      .pdfSave(layout)
      .then(onSaved)
      .catch((error: unknown) => {
        console.error('[ui] pdfSave failed:', error)
        onSaved({ ok: false, fileName: null, pages: 0 })
      })
      .finally(() => {
        setSaving(false)
      })
  }

  return (
    <div
      ref={panelRef}
      role="dialog"
      aria-label="PDF sepeti"
      tabIndex={-1}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault()
          onClose()
        }
      }}
      className="min-h-0 flex-1 overflow-y-auto bg-neutral-900 px-6 py-6 text-neutral-200 outline-none"
    >
      <div className="mx-auto max-w-2xl space-y-5">
        <header className="flex items-center justify-between">
          <h1 className="text-2xl font-semibold text-neutral-50">PDF sepeti</h1>
          <button
            type="button"
            onClick={onClose}
            aria-label="PDF sepetini kapat"
            title="Kapat (Esc)"
            className="rounded-full px-3 py-1 text-neutral-300 hover:bg-neutral-800 focus-visible:outline-2 focus-visible:outline-sky-500"
          >
            ✕
          </button>
        </header>

        {items.length === 0 ? (
          <p className="text-sm text-neutral-400">
            Sepet boş. Ekran görüntüsü ekranında “PDF’e ekle”ye basarak görüntü ekle.
          </p>
        ) : (
          <>
            <p className="text-sm text-neutral-400">
              {items.length} görüntü, bu sırayla tek bir PDF olur. Sepet yalnız tarayıcı açıkken
              durur.
            </p>
            <ol aria-label="Sepetteki görüntüler" className="space-y-2">
              {items.map((item, index) => (
                <li
                  key={item.id}
                  className="flex items-center gap-3 rounded-lg bg-neutral-800 p-2 text-sm"
                >
                  <span className="w-6 text-center text-neutral-400">{index + 1}</span>
                  <img
                    src={item.thumbnail}
                    alt={`${String(index + 1)}. görüntü`}
                    className="h-16 w-24 rounded bg-neutral-700 object-cover object-top"
                  />
                  <span className="flex-1 text-neutral-300">
                    {item.width} × {item.height} piksel
                  </span>
                  <RowButton
                    label={`${String(index + 1)}. görüntüyü yukarı taşı`}
                    disabled={index === 0 || saving}
                    onClick={() => {
                      run('pdfMove', window.teneke.pdfMove(item.id, index - 1))
                    }}
                  >
                    ↑
                  </RowButton>
                  <RowButton
                    label={`${String(index + 1)}. görüntüyü aşağı taşı`}
                    disabled={index === items.length - 1 || saving}
                    onClick={() => {
                      run('pdfMove', window.teneke.pdfMove(item.id, index + 1))
                    }}
                  >
                    ↓
                  </RowButton>
                  <RowButton
                    label={`${String(index + 1)}. görüntüyü sepetten çıkar`}
                    disabled={saving}
                    onClick={() => {
                      run('pdfRemove', window.teneke.pdfRemove(item.id))
                    }}
                  >
                    ✕
                  </RowButton>
                </li>
              ))}
            </ol>

            <div role="radiogroup" aria-label="Sayfa düzeni" className="grid gap-2 sm:grid-cols-2">
              {PDF_LAYOUT_CHOICES.map((choice) => (
                <label
                  key={choice.id}
                  className="flex cursor-pointer items-start gap-2 rounded-lg bg-neutral-800 px-3 py-2 hover:bg-neutral-700"
                >
                  <input
                    type="radio"
                    name="pdfLayout"
                    className="mt-1"
                    checked={layout === choice.id}
                    onChange={() => {
                      run('setSetting', window.teneke.setSetting('pdfLayout', choice.id))
                    }}
                  />
                  <span>
                    {choice.name}
                    <span className="block text-xs text-neutral-400">{choice.hint}</span>
                  </span>
                </label>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={saving}
                aria-busy={saving}
                onClick={save}
                title="Belgeler\Teneke klasörüne kaydeder"
                className="rounded-lg bg-sky-600 px-4 py-2 text-sm text-white hover:bg-sky-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-400 disabled:opacity-60"
              >
                {saving ? 'PDF hazırlanıyor…' : 'PDF olarak kaydet'}
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => {
                  run('pdfClear', window.teneke.pdfClear())
                }}
                className="rounded-lg px-3 py-2 text-sm text-neutral-300 hover:bg-neutral-800 focus-visible:outline-2 focus-visible:outline-sky-500 disabled:opacity-60"
              >
                Sepeti boşalt
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  )
}

function RowButton({
  label,
  disabled,
  onClick,
  children
}: {
  label: string
  disabled: boolean
  onClick: () => void
  children: React.ReactNode
}): React.JSX.Element {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
      className="rounded-full px-2 py-1 text-neutral-300 hover:bg-neutral-700 focus-visible:outline-2 focus-visible:outline-sky-500 disabled:text-neutral-600 disabled:hover:bg-transparent"
    >
      {children}
    </button>
  )
}
