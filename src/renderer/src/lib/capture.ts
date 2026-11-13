import type { CaptureAction, CaptureResult } from '@shared/capture'
import type { Rect } from '@shared/ipc'

export interface Point {
  x: number
  y: number
}

/** The rectangle between two drag points, whichever way the user dragged. */
export function normalizeSelection(a: Point, b: Point): Rect {
  const x = Math.round(Math.min(a.x, b.x))
  const y = Math.round(Math.min(a.y, b.y))
  return {
    x,
    y,
    width: Math.round(Math.max(a.x, b.x)) - x,
    height: Math.round(Math.max(a.y, b.y)) - y
  }
}

/** "640 × 480" shown above the selection. */
export function selectionLabel(rect: Rect): string {
  return `${String(rect.width)} × ${String(rect.height)}`
}

/** What the toolbar tells the user after a screenshot. */
export function captureNotice(result: CaptureResult, action: CaptureAction): string {
  if (!result.ok) {
    return action === 'copy' ? 'Görüntü kopyalanamadı' : 'Görüntü kaydedilemedi'
  }
  const cut = result.cutOff ? ' (sayfa çok uzun, sonu kesildi)' : ''
  if (action === 'copy') return `Panoya kopyalandı${cut}`
  return `Kaydedildi: Resimler\\Teneke\\${result.fileName ?? ''}${cut}`
}
