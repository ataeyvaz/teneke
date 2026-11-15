import { useEffect, useRef, useState } from 'react'
import type { CaptureAction, CaptureFrame, CaptureResult, CaptureTarget } from '@shared/capture'
import type { Rect } from '@shared/ipc'
import { RECORDING_LIMIT_MINUTES, type RecordingLimitMinutes } from '@shared/settings'
import { normalizeSelection, selectionLabel, type Point } from '../lib/capture'
import { run } from '../lib/ipc'

interface CaptureOverlayProps {
  frame: CaptureFrame
  /** The user took a picture (result) or left (null). */
  onDone: (result: CaptureResult | null, action: CaptureAction | null) => void
  /** "Video kaydet": leave the selection and record the page area instead. */
  onRecord: (audio: boolean) => void
  /** A recording is already running (the record button is hidden then). */
  recording: boolean
  /** Time limit for a recording (a setting; changed right here). */
  limitMinutes: RecordingLimitMinutes
}

/** Smaller drags count as a click: the whole visible area is taken. */
const MIN_SELECTION = 4

/**
 * Screenshot selection screen, drawn over the page area. The page itself is
 * hidden by the main process; this shows the frozen picture of it. Drag to
 * select an area; without a selection the whole visible area is taken.
 * Copy / save / full page are done by the main process.
 */
export function CaptureOverlay({
  frame,
  onDone,
  onRecord,
  recording,
  limitMinutes
}: CaptureOverlayProps): React.JSX.Element {
  const surface = useRef<HTMLDivElement>(null)
  const [start, setStart] = useState<Point | null>(null)
  const [withSound, setWithSound] = useState(false)
  const [selection, setSelection] = useState<Rect | null>(null)
  const [busy, setBusy] = useState(false)

  const pointIn = (event: React.PointerEvent): Point => {
    const box = surface.current?.getBoundingClientRect()
    return {
      x: Math.min(Math.max(event.clientX - (box?.left ?? 0), 0), frame.width),
      y: Math.min(Math.max(event.clientY - (box?.top ?? 0), 0), frame.height)
    }
  }

  const take = (action: CaptureAction, target: CaptureTarget): void => {
    if (busy) return
    setBusy(true)
    window.teneke
      .captureFinish(action, target)
      .then((result) => {
        onDone(result, action)
      })
      .catch((error: unknown) => {
        console.error('[ui] captureFinish failed:', error)
        onDone({ ok: false, fileName: null, cutOff: false }, action)
      })
  }

  const chosen = (): CaptureTarget =>
    selection ? { kind: 'area', rect: selection } : { kind: 'all' }

  useEffect(() => {
    surface.current?.focus()
  }, [])

  // Keyboard (the overlay keeps the focus): Esc leaves, Enter saves, Ctrl+C copies.
  const onKeyDown = (event: React.KeyboardEvent): void => {
    if (event.key === 'Escape') {
      event.preventDefault()
      onDone(null, null)
    } else if (event.key === 'Enter' && !(event.target instanceof HTMLButtonElement)) {
      event.preventDefault()
      take('save', chosen())
    } else if (event.ctrlKey && event.key.toLowerCase() === 'c') {
      event.preventDefault()
      take('copy', chosen())
    }
  }

  return (
    <div
      ref={surface}
      tabIndex={-1}
      data-testid="capture-overlay"
      className="relative h-full w-full cursor-crosshair select-none overflow-hidden outline-none"
      onKeyDown={onKeyDown}
      onPointerDown={(event) => {
        if (event.button !== 0 || busy) return
        if ((event.target as HTMLElement).closest('[data-capture-toolbar]')) return
        event.currentTarget.setPointerCapture(event.pointerId)
        const point = pointIn(event)
        setStart(point)
        setSelection(null)
      }}
      onPointerMove={(event) => {
        if (!start) return
        const rect = normalizeSelection(start, pointIn(event))
        setSelection(rect.width >= MIN_SELECTION && rect.height >= MIN_SELECTION ? rect : null)
      }}
      onPointerUp={() => {
        setStart(null)
      }}
    >
      <img
        src={frame.image}
        alt=""
        draggable={false}
        className="pointer-events-none absolute inset-0 h-full w-full"
      />
      {selection ? (
        // Everything outside the selection is dimmed (by the frame's huge shadow).
        <div
          data-testid="capture-selection"
          className="pointer-events-none absolute border-2 border-sky-400 shadow-[0_0_0_100000px_rgba(0,0,0,0.45)]"
          style={{
            left: selection.x,
            top: selection.y,
            width: selection.width,
            height: selection.height
          }}
        >
          <span className="absolute -top-6 left-0 rounded bg-sky-500 px-1.5 text-xs text-white">
            {selectionLabel(selection)}
          </span>
        </div>
      ) : (
        <div className="pointer-events-none absolute inset-0 bg-black/20 ring-2 ring-inset ring-sky-400" />
      )}

      <div
        data-capture-toolbar
        role="toolbar"
        aria-label="Ekran görüntüsü"
        className="absolute top-3 left-1/2 flex w-max max-w-[calc(100%-1.5rem)] -translate-x-1/2 cursor-default flex-wrap items-center justify-center gap-1 rounded-lg bg-neutral-900/95 p-1.5 text-sm text-neutral-100 shadow-lg ring-1 ring-neutral-700"
      >
        <span className="px-2 text-neutral-300">
          {selection ? 'Seçili alan' : 'Alan seçmek için sürükle — seçmezsen görünen alanın tamamı'}
        </span>
        <ToolbarButton
          disabled={busy}
          title="Panoya kopyala (Ctrl+C)"
          onClick={() => {
            take('copy', chosen())
          }}
        >
          Kopyala
        </ToolbarButton>
        <ToolbarButton
          primary
          disabled={busy}
          title="Resimler\Teneke klasörüne kaydet (Enter)"
          onClick={() => {
            take('save', chosen())
          }}
        >
          Kaydet
        </ToolbarButton>
        <ToolbarButton
          disabled={busy}
          title="Sayfanın tamamını, aşağısı dahil, Resimler\Teneke klasörüne kaydet"
          onClick={() => {
            take('save', { kind: 'full-page' })
          }}
        >
          Tüm sayfayı kaydet
        </ToolbarButton>
        <span className="ml-1 flex items-center gap-1 border-l border-neutral-700 pl-2">
          <ToolbarButton
            disabled={busy}
            title="Seçili alanı (seçmediysen görünen alanı) PDF sepetine ekle; sepetten tek PDF olarak kaydedersin"
            onClick={() => {
              take('pdf', chosen())
            }}
          >
            PDF’e ekle
          </ToolbarButton>
          <ToolbarButton
            disabled={busy}
            title="Sayfanın tamamını, aşağısı dahil, PDF sepetine ekle"
            onClick={() => {
              take('pdf', { kind: 'full-page' })
            }}
          >
            Tüm sayfayı PDF’e ekle
          </ToolbarButton>
        </span>
        {!recording && (
          <span className="ml-1 flex items-center gap-1 border-l border-neutral-700 pl-2">
            <ToolbarButton
              disabled={busy}
              title="Sayfa alanının videosunu Videolar\Teneke klasörüne kaydet (WebM)"
              onClick={() => {
                onRecord(withSound)
              }}
            >
              <span
                aria-hidden
                className="mr-1.5 inline-block h-2.5 w-2.5 rounded-full bg-red-500"
              />
              Video kaydet
            </ToolbarButton>
            <label
              className="flex cursor-pointer items-center gap-1 px-1 text-neutral-300"
              title="Bilgisayarda çalan tüm sesler kayda girer (yalnızca bu sayfanınki değil)"
            >
              <input
                type="checkbox"
                checked={withSound}
                onChange={(event) => {
                  setWithSound(event.target.checked)
                }}
              />
              Sesli
            </label>
            <label
              className="flex items-center gap-1 px-1 text-neutral-300"
              title="Kayıt bu süre dolunca kendiliğinden durur ve kaydedilir"
            >
              Süre
              <select
                aria-label="Kayıt süresi"
                value={limitMinutes}
                className="rounded bg-neutral-800 px-1 py-0.5 text-neutral-100 ring-1 ring-neutral-700"
                onChange={(event) => {
                  const minutes = Number(event.target.value) as RecordingLimitMinutes
                  run('setSetting', window.teneke.setSetting('recordingLimitMinutes', minutes))
                }}
              >
                {RECORDING_LIMIT_MINUTES.map((minutes) => (
                  <option key={minutes} value={minutes}>
                    {minutes} dk
                  </option>
                ))}
              </select>
            </label>
          </span>
        )}
        <ToolbarButton
          disabled={busy}
          title="Vazgeç (Esc)"
          onClick={() => {
            onDone(null, null)
          }}
        >
          Vazgeç
        </ToolbarButton>
      </div>
    </div>
  )
}

function ToolbarButton({
  primary = false,
  disabled,
  title,
  onClick,
  children
}: {
  primary?: boolean
  disabled: boolean
  title: string
  onClick: () => void
  children: React.ReactNode
}): React.JSX.Element {
  return (
    <button
      type="button"
      title={title}
      disabled={disabled}
      onClick={onClick}
      className={`rounded-md px-3 py-1 focus-visible:outline-2 focus-visible:outline-sky-500 disabled:opacity-50 ${
        primary ? 'bg-sky-600 text-white hover:bg-sky-500' : 'hover:bg-neutral-700'
      }`}
    >
      {children}
    </button>
  )
}
