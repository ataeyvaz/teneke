import type { TabTranslation, TranslateAction } from '@shared/translation'

const LANGUAGE_NAMES = { en: 'İngilizce', tr: 'Türkçe' } as const
const INTO = { en: 'İngilizceye', tr: 'Türkçeye' } as const

export interface TranslateButtonView {
  text: string
  title: string
  action: TranslateAction | null
  busy: boolean
}

/** What the address bar's translate button shows and does for a tab. */
export function translateButtonView(offer: TabTranslation): TranslateButtonView {
  if (offer.language === 'other') {
    return {
      text: 'Google ile çevir',
      title: `Sayfa ${INTO[offer.target]} Google Translate ile çevrilir. Dikkat: sayfa adresi ve içeriği Google üzerinden açılır; giriş yaptığın sayfalarda çalışmayabilir.`,
      action: 'google',
      busy: false
    }
  }
  const from = LANGUAGE_NAMES[offer.language]
  switch (offer.status) {
    case 'idle':
      return {
        text: 'Çevir',
        title: `Bu ${from} sayfayı ${INTO[offer.target]} çevir (bilgisayarında, sayfa hiçbir yere gönderilmez)`,
        action: 'translate',
        busy: false
      }
    case 'downloading':
      return {
        text: 'Dil paketi indiriliyor…',
        title:
          'Çeviri için dil paketi bir kez indiriliyor (~15 MB, Mozilla). Yavaş bağlantıda birkaç dakika sürebilir; sonraki çeviriler hemen başlar.',
        action: null,
        busy: true
      }
    case 'translating':
      return { text: 'Çevriliyor…', title: 'Sayfa çevriliyor', action: null, busy: true }
    case 'translated':
      return {
        text: 'Orijinali göster',
        title: `Sayfa ${INTO[offer.target]} çevrildi. Orijinal ${from} metne dönmek için tıkla.`,
        action: 'restore',
        busy: false
      }
    case 'failed':
      return {
        text: 'Çeviri olmadı, tekrar dene',
        title:
          'Sayfa çevrilemedi (internet yoksa dil paketi indirilemez). Tekrar denemek için tıkla.',
        action: 'translate',
        busy: false
      }
  }
}
