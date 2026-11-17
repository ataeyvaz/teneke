/**
 * The sections of the settings panel, in the order they are shown. The one
 * list both the panel (ids, titles) and the help pages (links "open this
 * setting") use, so a link can never point at a section that does not exist.
 */
export const SETTINGS_SECTIONS = [
  { id: 'search-engine', title: 'Arama motoru' },
  { id: 'new-tab', title: 'Yeni sekme ve ana sayfa' },
  { id: 'translation', title: 'Çeviri' },
  { id: 'spellcheck', title: 'Yazım denetimi' },
  { id: 'layout', title: 'Görünüm' },
  { id: 'dark-pages', title: 'Sitelerde karanlık mod' },
  { id: 'downloads', title: 'İndirmeler' },
  { id: 'history', title: 'Geçmiş' },
  { id: 'bookmarks', title: 'Yer imleri' },
  { id: 'weather', title: 'Hava durumu' },
  { id: 'search', title: 'Arama' },
  { id: 'passwords', title: 'Şifreler' },
  { id: 'backup', title: 'Yedekleme ve taşınma' },
  { id: 'ad-blocker', title: 'Reklam ve izleyici engelleyici' },
  { id: 'site-permissions', title: 'Site izinleri' },
  { id: 'tab-sleep', title: 'Sekme uyutma' },
  { id: 'safe-browsing', title: 'Sahte ve zararlı site uyarısı' },
  { id: 'https-only', title: 'Yalnızca HTTPS' },
  { id: 'privacy-shields', title: 'Gizlilik kalkanları' },
  { id: 'fireproof', title: 'Yangın düğmesi' },
  { id: 'secure-dns', title: 'Güvenli DNS' },
  { id: 'about', title: 'Hakkında' }
] as const

export type SettingsSectionId = (typeof SETTINGS_SECTIONS)[number]['id']

export function settingsSectionTitle(id: SettingsSectionId): string {
  return SETTINGS_SECTIONS.find((section) => section.id === id)?.title ?? ''
}

/** The DOM id of a section in the settings panel (scroll target of help links). */
export function settingsSectionDomId(id: SettingsSectionId): string {
  return `settings-${id}`
}
