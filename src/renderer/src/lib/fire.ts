import type { FirePreview, FireResult } from '@shared/fire'

/** What the result says in the toolbar note. */
export function fireNotice(result: FireResult): string {
  const what =
    result.sites === null
      ? 'Tarama verilerinin hepsi silindi'
      : result.sites === 0
        ? 'Silinecek site yoktu; önbellek ve geçmiş temizlendi'
        : `${String(result.sites)} sitenin verileri silindi`
  return result.ok ? `🔥 ${what}` : `🔥 ${what} (bazı adımlar tamamlanamadı)`
}

/** The preview line: how many sites lose their data. */
export function previewText(preview: FirePreview | null): string {
  if (preview === null) return ''
  if (preview.sites === null) return 'Korunan siteler dışındaki bütün sitelerin verileri silinir.'
  if (preview.sites === 0) return 'Bu sürede (korunmayan) bir siteye girilmemiş.'
  return `Bu sürede girdiğin ${String(preview.sites)} sitenin verileri silinir.`
}
