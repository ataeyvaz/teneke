import type { CaptureAction, CaptureResult, PdfLayout, PdfSaveResult } from '@shared/capture'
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
    if (action === 'pdf') {
      return result.basketFull === true
        ? 'PDF sepeti dolu; önce sepeti kaydet ya da boşalt'
        : 'Görüntü PDF sepetine eklenemedi'
    }
    return action === 'copy' ? 'Görüntü kopyalanamadı' : 'Görüntü kaydedilemedi'
  }
  const cut = result.cutOff ? ' (sayfa çok uzun, sonu kesildi)' : ''
  if (action === 'pdf') return `PDF sepetine eklendi${cut}`
  if (action === 'copy') return `Panoya kopyalandı${cut}`
  return `Kaydedildi: Resimler\\Teneke\\${result.fileName ?? ''}${cut}`
}

/** The two page layouts offered when a PDF is saved. */
export const PDF_LAYOUT_CHOICES: readonly { id: PdfLayout; name: string; hint: string }[] = [
  {
    id: 'a4',
    name: 'A4 sayfalar',
    hint: 'Yazdırmaya uygun; uzun görüntü sayfalara bölünür (yazı ortadan kesilmez).'
  },
  {
    id: 'continuous',
    name: 'Kesintisiz',
    hint: 'Her görüntü kendi boyunda tek sayfa; ekranda okumak için.'
  }
]

/** What the toolbar tells the user after a PDF was (not) written. */
export function pdfNotice(result: PdfSaveResult): string {
  if (!result.ok) return 'PDF kaydedilemedi'
  return `Kaydedildi: Belgeler\\Teneke\\${result.fileName ?? ''} (${String(result.pages)} sayfa)`
}
