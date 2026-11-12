import type { LoadPhase } from '@shared/ipc'

/** Colour step of the load indicator, from yellow (just started) to green. */
export type IndicatorTone = 'neutral' | 'yellow' | 'lime' | 'lightGreen' | 'green' | 'red'

export interface Indicator {
  tone: IndicatorTone
  /** Spoken / tooltip text (Turkish, user-facing). */
  label: string
  /** Still loading: the icon pulses gently. */
  busy: boolean
}

/**
 * What the load indicator next to the address bar shows. Yellow turns into
 * green as the page loads; red when it failed or the connection is gone.
 */
export function indicatorOf(phase: LoadPhase, online: boolean): Indicator {
  if (!online) return { tone: 'red', label: 'İnternet bağlantısı yok', busy: false }
  switch (phase) {
    case 'started':
      return { tone: 'yellow', label: 'Sayfa yükleniyor: bağlanılıyor', busy: true }
    case 'responded':
      return { tone: 'lime', label: 'Sayfa yükleniyor: site yanıt verdi', busy: true }
    case 'ready':
      return { tone: 'lightGreen', label: 'Sayfa yükleniyor: neredeyse hazır', busy: true }
    case 'done':
      return { tone: 'green', label: 'Sayfa yüklendi', busy: false }
    case 'failed':
      return { tone: 'red', label: 'Sayfa yüklenemedi', busy: false }
    case 'idle':
      return { tone: 'neutral', label: 'Yükleme yok', busy: false }
  }
}
