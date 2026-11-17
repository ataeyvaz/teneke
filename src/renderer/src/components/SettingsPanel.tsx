import { useEffect, useRef, useState } from 'react'
import { MAX_PLACE_QUERY_LENGTH } from '@shared/ipc'
import {
  SEARCH_ENGINES,
  SECURE_DNS_PROVIDERS,
  TAB_SLEEP_MINUTES,
  type TabSleepMinutes,
  type SecureDnsChoice,
  type Settings,
  type WeatherPlace
} from '@shared/settings'
import { run } from '../lib/ipc'
import { HISTORY_DAYS, type HistoryDays } from '@shared/history'
import {
  settingsSectionDomId,
  settingsSectionTitle,
  type SettingsSectionId
} from '../lib/settings-sections'
import { SitePermissionList } from './SitePermissionList'
import { PasswordsSection } from './PasswordsSection'
import { BackupSection } from './BackupSection'
import { AboutDetails } from './AboutDetails'

interface SettingsPanelProps {
  settings: Settings
  onClose: () => void
  /** Opens the help pages (they take the place of this panel). */
  onHelp: () => void
  /** Opens the history page (it takes the place of this panel). */
  onHistory: () => void
  /** Opens the bookmarks page (it takes the place of this panel). */
  onBookmarks: () => void
  /** A section to scroll to and mark when the panel opens (link from help). */
  focusSection?: SettingsSectionId | null
}

/** How long a section stays marked after a help link opened it. */
const MARK_MS = 2500

/**
 * The browser's settings, drawn by the UI over the page area (the page itself
 * is hidden meanwhile). Every change goes to the main process, which validates
 * and stores it; the panel then shows the stored value (pushed back to the UI).
 */
export function SettingsPanel({
  settings,
  onClose,
  onHelp,
  onHistory,
  onBookmarks,
  focusSection = null
}: SettingsPanelProps): React.JSX.Element {
  const panelRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    panelRef.current?.focus()
  }, [])

  // Opened from a help link: bring that section into view and mark it briefly.
  useEffect(() => {
    if (focusSection === null) return
    const section = document.getElementById(settingsSectionDomId(focusSection))
    if (!section) return
    section.scrollIntoView({ block: 'start' })
    section.dataset.marked = 'true'
    const timer = setTimeout(() => {
      delete section.dataset.marked
    }, MARK_MS)
    return () => {
      clearTimeout(timer)
      delete section.dataset.marked
    }
  }, [focusSection])

  return (
    <div
      ref={panelRef}
      role="dialog"
      aria-label="Ayarlar"
      tabIndex={-1}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault()
          onClose()
        }
      }}
      className="min-h-0 flex-1 overflow-y-auto bg-neutral-900 px-6 py-6 text-neutral-200 outline-none select-text"
    >
      <div className="mx-auto max-w-2xl space-y-6">
        <header className="flex items-center justify-between">
          <h1 className="text-2xl font-semibold text-neutral-50">Ayarlar</h1>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={onHelp}
              title="Yardım ve nasıl yapılır (F1)"
              className="rounded-full px-3 py-1 text-sm text-sky-300 hover:bg-neutral-800 focus-visible:outline-2 focus-visible:outline-sky-500"
            >
              Yardım
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Ayarları kapat"
              title="Kapat (Esc)"
              className="rounded-full px-3 py-1 text-neutral-300 hover:bg-neutral-800 focus-visible:outline-2 focus-visible:outline-sky-500"
            >
              ✕
            </button>
          </div>
        </header>

        <Section
          id="search-engine"
          description="Adres çubuğuna yazılan aramalar bu motorla açılır."
        >
          <div role="radiogroup" aria-label="Arama motoru" className="grid gap-2 sm:grid-cols-2">
            {SEARCH_ENGINES.map((engine) => (
              <label
                key={engine.id}
                className="flex cursor-pointer items-center gap-2 rounded-lg bg-neutral-800 px-3 py-2 hover:bg-neutral-700"
              >
                <input
                  type="radio"
                  name="searchEngine"
                  checked={settings.searchEngine === engine.id}
                  onChange={() => {
                    run('setSetting', window.teneke.setSetting('searchEngine', engine.id))
                  }}
                />
                {engine.name}
              </label>
            ))}
          </div>
        </Section>

        <Section id="new-tab" description="Yeni sekmeler ve tarayıcının açılışı neyle başlasın?">
          <div role="radiogroup" aria-label="Yeni sekmede" className="mb-4 space-y-2">
            {(
              [
                ['start', 'Başlangıç sayfası (sık kullanılan siteler)'],
                ['homepage', 'Ana sayfa (aşağıdaki adres)']
              ] as const
            ).map(([value, label]) => (
              <label key={value} className="flex cursor-pointer items-center gap-2 text-sm">
                <input
                  type="radio"
                  name="newTabPage"
                  checked={settings.newTabPage === value}
                  onChange={() => {
                    run('setSetting', window.teneke.setSetting('newTabPage', value))
                  }}
                />
                {label}
              </label>
            ))}
          </div>
          <p className="mb-2 text-sm text-neutral-400">
            Ana sayfa adresi (hata sayfasındaki “Ana sayfa” düğmesi ve yan yana görünüm de bunu
            açar):
          </p>
          <HomepageField current={settings.homepage} />
          <div className="mt-4">
            <Toggle
              label="Açılışta kaldığım yerden devam et"
              hint="Tarayıcıyı kapattığında açık olan sekmeler bir dahaki açılışta geri gelir; yalnız baktığın sekme hemen yüklenir. Sayfalara yazdıkların saklanmaz."
              checked={settings.restoreSession}
              onChange={(enabled) => {
                run('setSetting', window.teneke.setSetting('restoreSession', enabled))
              }}
            />
          </div>
        </Section>

        <Section
          id="translation"
          description="İngilizce ve Türkçe sayfalar bilgisayarında çevrilir (sayfa hiçbir yere gönderilmez; dil paketi ilk çeviride bir kez indirilir). Başka dillerdeki sayfalar için Google Translate önerilir."
        >
          <ChoiceGroup
            label="Sayfaları şu dile çevir"
            name="translationTarget"
            value={settings.translationTarget}
            choices={[
              ['tr', 'Türkçe'],
              ['en', 'İngilizce']
            ]}
            onChange={(target) => {
              run('setSetting', window.teneke.setSetting('translationTarget', target))
            }}
          />
        </Section>

        <Section
          id="spellcheck"
          description="Sitelerdeki yazı kutularında yanlış yazılan kelimelerin altı kırmızı çizilir; sağ tıklayınca doğrusu önerilir. Türkçe, Windows’un kendi denetleyicisiyle bilgisayarında yapılır; İngilizce sözlük ilk kullanımda Google’dan bir kez indirilir. Yazdıkların hiçbir yere gönderilmez."
        >
          <ChoiceGroup
            label="Yazım denetimi"
            name="spellcheck"
            value={settings.spellcheck}
            choices={[
              ['tr', 'Türkçe'],
              ['tr-en', 'Türkçe ve İngilizce'],
              ['off', 'Kapalı']
            ]}
            onChange={(choice) => {
              run('setSetting', window.teneke.setSetting('spellcheck', choice))
            }}
          />
        </Section>

        <Section id="layout" description="Teneke'nin renkleri, adres çubuğunun ve sekmelerin yeri.">
          <ChoiceGroup
            label="Tema"
            name="theme"
            value={settings.theme}
            choices={[
              ['dark', 'Koyu'],
              ['light', 'Açık'],
              ['system', 'Windows’a uy']
            ]}
            onChange={(theme) => {
              run('setSetting', window.teneke.setSetting('theme', theme))
            }}
          />
          <p className="mt-1 mb-4 text-xs text-neutral-400">
            Yalnız Teneke'nin kendi görünümü değişir; siteleri karanlık görmek için aşağıdaki
            “Sitelerde karanlık mod”u aç.
          </p>
          <div className="grid gap-4 sm:grid-cols-2">
            <ChoiceGroup
              label="Adres çubuğunun yeri"
              name="addressBar"
              value={settings.layout.addressBar}
              choices={[
                ['top', 'Üstte'],
                ['bottom', 'Altta']
              ]}
              onChange={(addressBar) => {
                run(
                  'setSetting',
                  window.teneke.setSetting('layout', { ...settings.layout, addressBar })
                )
              }}
            />
            <ChoiceGroup
              label="Sekmelerin yeri"
              name="tabsPlace"
              value={settings.layout.tabs}
              choices={[
                ['top', 'Üstte'],
                ['left', 'Solda (dikey liste)']
              ]}
              onChange={(tabs) => {
                run('setSetting', window.teneke.setSetting('layout', { ...settings.layout, tabs }))
              }}
            />
          </div>
        </Section>

        <Section
          id="dark-pages"
          description="Beyaz sayfalar koyulaşır, resimler ve videolar kendi renginde kalır. Zaten karanlık olan siteler olduğu gibi kalır. Sayfaya yalnızca renk kuralı eklenir; hiçbir yere bir şey gönderilmez."
        >
          <Toggle
            label="Bütün siteleri karanlık göster"
            hint="Tek bir site için sayfada sağ tıklayıp “Bu sitede karanlık modu aç / kapat” diyebilirsin; o seçim bu ayardan önce gelir."
            checked={settings.darkPages.enabled}
            onChange={(enabled) => {
              run(
                'setSetting',
                window.teneke.setSetting('darkPages', { ...settings.darkPages, enabled })
              )
            }}
          />
          <DarkSiteList
            title="Hep karanlık gösterilen siteler"
            sites={settings.darkPages.darkSites}
            onRemove={(site) => {
              run(
                'setSetting',
                window.teneke.setSetting('darkPages', {
                  ...settings.darkPages,
                  darkSites: settings.darkPages.darkSites.filter((s) => s !== site)
                })
              )
            }}
          />
          <DarkSiteList
            title="Hiç karanlık gösterilmeyen siteler"
            sites={settings.darkPages.lightSites}
            onRemove={(site) => {
              run(
                'setSetting',
                window.teneke.setSetting('darkPages', {
                  ...settings.darkPages,
                  lightSites: settings.darkPages.lightSites.filter((s) => s !== site)
                })
              )
            }}
          />
        </Section>

        <Section id="downloads" description="İndirilen dosyaların kaydedileceği yer.">
          <p className="mb-3 rounded-lg bg-neutral-800 px-3 py-2 text-sm break-all">
            {settings.downloadDirectory ?? 'Her seferinde nereye kaydedileceği sorulur'}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button
              onClick={() => {
                run('chooseDownloadDirectory', window.teneke.chooseDownloadDirectory())
              }}
            >
              Klasör seç…
            </Button>
            {settings.downloadDirectory !== null && (
              <Button
                onClick={() => {
                  run('setSetting', window.teneke.setSetting('downloadDirectory', null))
                }}
              >
                Her seferinde sor
              </Button>
            )}
          </div>
          <div className="mt-4">
            <Toggle
              label="Hızlı indirme (paralel bağlantı, deneysel)"
              hint="Büyük dosyaları aynı anda birkaç parçada indirir. Yalnız sunucu buna izin veriyorsa ve bağlantı başına hız sınırı koyuyorsa hızlanır (denemede 2,4 kat); hat yavaşsa fark etmez, bazı siteler çok bağlantıyı engelleyebilir. Tarayıcıyı kapatıp açınca geçerli olur."
              checked={settings.parallelDownloads}
              onChange={(enabled) => {
                run('setSetting', window.teneke.setSetting('parallelDownloads', enabled))
              }}
            />
          </div>
        </Section>

        <Section
          id="history"
          description="Ziyaret ettiğin sayfalar bu bilgisayarda saklanır; adres çubuğu yazarken bunlardan öneri gösterir. Gizli pencerede hiçbir şey kaydedilmez."
        >
          <label className="flex items-center gap-3 text-sm">
            Geçmişi sakla:
            <select
              aria-label="Geçmişi saklama süresi"
              value={settings.historyDays}
              onChange={(event) => {
                const days = Number(event.target.value) as HistoryDays
                run('setSetting', window.teneke.setSetting('historyDays', days))
              }}
              className="rounded-lg bg-neutral-800 px-3 py-1.5 text-neutral-100 focus-visible:outline-2 focus-visible:outline-sky-500"
            >
              {HISTORY_DAYS.map((days) => (
                <option key={days} value={days}>
                  {days === 0 ? 'Ben silene kadar' : `${String(days)} gün`}
                </option>
              ))}
            </select>
          </label>
          <div className="mt-4">
            <Toggle
              label="Gezdiğim sayfaların yazısında da ara"
              hint="Geçmişte ararken sayfa başlığı yanında sayfanın yazısına da bakılır (“geçen hafta okuduğum kombi bakımı yazısı”). Yazılar yalnız bu bilgisayarda tutulur, geçmişle birlikte silinir. Giriş sayfaları, şifresi kayıtlı siteler, bankalar, e-posta ve devlet siteleri hiç saklanmaz. Kapatınca saklananlar silinir."
              checked={settings.historyTextSearch}
              onChange={(enabled) => {
                run('setSetting', window.teneke.setSetting('historyTextSearch', enabled))
              }}
            />
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button onClick={onHistory}>Geçmişi aç (Ctrl+H)</Button>
          </div>
        </Section>

        <Section
          id="bookmarks"
          description="Kaydettiğin sayfalar. Bir sayfayı eklemek için adres çubuğundaki yıldıza bas ya da Ctrl+D."
        >
          <ChoiceGroup
            label="Yer imi çubuğunu göster"
            name="bookmarkBar"
            value={settings.bookmarkBar}
            choices={[
              ['new-tab', 'Yalnız yeni sekmede'],
              ['always', 'Her zaman (Ctrl+Shift+B)'],
              ['never', 'Hiçbir zaman']
            ]}
            onChange={(mode) => {
              run('setSetting', window.teneke.setSetting('bookmarkBar', mode))
            }}
          />
          <div className="mt-3 flex flex-wrap gap-2">
            <Button onClick={onBookmarks}>Yer imlerini aç (Ctrl+Shift+O)</Button>
          </div>
        </Section>

        <Section
          id="weather"
          description="Pencere başlığında seçtiğin yerin hava durumu gösterilir."
        >
          <Toggle
            label="Başlıkta hava durumunu göster"
            checked={settings.weather.enabled}
            onChange={(enabled) => {
              run(
                'setSetting',
                window.teneke.setSetting('weather', { ...settings.weather, enabled })
              )
            }}
          />
          <p className="mt-3 text-sm text-neutral-400">
            Seçili yer: <span className="text-neutral-100">{settings.weather.place.name}</span>
          </p>
          <PlacePicker
            onPick={(place) => {
              run('setSetting', window.teneke.setSetting('weather', { ...settings.weather, place }))
            }}
          />
        </Section>

        <Section id="search" description="">
          <div className="space-y-3">
            <Toggle
              label="İkili arama: aramaları DuckDuckGo ve Google ile yan yana aç"
              hint="Açıkken her arama Google'a da gider."
              checked={settings.dualSearch}
              onChange={(enabled) => {
                run('setSetting', window.teneke.setSetting('dualSearch', enabled))
              }}
            />
            <Toggle
              label="Yazarken arama önerileri göster"
              hint="Adres çubuğuna yazdığın her harf seçili arama motoruna gider ve öneriler gelir. DuckDuckGo, Google ve Brave öneri verir; Bing ve Startpage vermez. Geçmişten gelen öneriler her durumda bu bilgisayarda kalır. Gizli pencerede kapalıdır."
              checked={settings.searchSuggestions}
              onChange={(enabled) => {
                run('setSetting', window.teneke.setSetting('searchSuggestions', enabled))
              }}
            />
            <Toggle
              label="Adres çubuğunda komutları anla"
              hint="“gmail adresine git” yazınca ya da söyleyince Gmail açılır; “kuş ara” kuş araması yapar. Sesle yazmak için adres çubuğundayken Win+H’ye bas (Windows’un sesle yazması; sesin Microsoft’a gider)."
              checked={settings.addressCommands}
              onChange={(enabled) => {
                run('setSetting', window.teneke.setSetting('addressCommands', enabled))
              }}
            />
            <Toggle
              label="Google'da yapay zeka özetini gizle"
              hint="Google aramaları yapay zeka özeti ve AI Modu olmadan, yalnızca web sonuçlarıyla açılır (Google'ın resmî olmayan “Web” görünümü)."
              checked={settings.hideGoogleAi}
              onChange={(enabled) => {
                run('setSetting', window.teneke.setSetting('hideGoogleAi', enabled))
              }}
            />
          </div>
        </Section>

        <Section
          id="passwords"
          description="Sitelere giriş şifrelerin bu bilgisayarda, senin ana şifrenle kilitli bir kasada saklanır. Giriş sayfalarında kendiliğinden doldurulur; panoya hiç kopyalanmaz. Kasa Teneke kapanınca ve Windows kilitlenince kilitlenir."
        >
          <PasswordsSection />
        </Section>

        <Section
          id="backup"
          description="Yeni bilgisayara geçerken ya da yedek almak için: her şey tek, şifreli bir dosyada. Dosyayı USB belleğe ya da başka bir diske koyabilirsin."
        >
          <BackupSection />
        </Section>

        <Section
          id="ad-blocker"
          description="Reklamlar ve seni siteden siteye izleyen takip kodları yüklenmez. Sayfalar daha hızlı açılır."
        >
          <Toggle
            label="Reklamları ve izleyicileri engelle"
            hint="Bir site düzgün çalışmazsa sayfada sağ tıklayıp “Bu sitede reklam engelleyiciyi kapat” diyebilirsin."
            checked={settings.adBlocker.enabled}
            onChange={(enabled) => {
              run(
                'setSetting',
                window.teneke.setSetting('adBlocker', { ...settings.adBlocker, enabled })
              )
            }}
          />
          <div className="mt-4">
            <Toggle
              label="Çerez pencerelerini kendiliğinden reddet"
              hint="“Tümünü reddet” ya da “Yalnızca gerekli” düğmesine Teneke basar; “Kabul et”e asla basmaz. Yalnız kabul düğmesi olan pencereler (birçok KVKK penceresi) olduğu gibi kalır."
              checked={settings.cookieBanners}
              onChange={(enabled) => {
                run('setSetting', window.teneke.setSetting('cookieBanners', enabled))
              }}
            />
          </div>
          {settings.adBlocker.allowedSites.length > 0 && (
            <div className="mt-4">
              <h3 className="mb-2 text-sm font-medium text-neutral-300">
                Engelleyicinin kapalı olduğu siteler
              </h3>
              <ul aria-label="Engelleyicinin kapalı olduğu siteler" className="space-y-1">
                {settings.adBlocker.allowedSites.map((site) => (
                  <li
                    key={site}
                    className="flex items-center justify-between rounded-lg bg-neutral-800 px-3 py-1.5 text-sm"
                  >
                    <span className="break-all">{site}</span>
                    <button
                      type="button"
                      aria-label={`${site} için engelleyiciyi yeniden aç`}
                      title="Bu sitede engelleyiciyi yeniden aç"
                      className="rounded-full px-2 text-neutral-400 hover:bg-neutral-700 hover:text-neutral-100 focus-visible:outline-2 focus-visible:outline-sky-500"
                      onClick={() => {
                        run(
                          'setSetting',
                          window.teneke.setSetting('adBlocker', {
                            ...settings.adBlocker,
                            allowedSites: settings.adBlocker.allowedSites.filter((s) => s !== site)
                          })
                        )
                      }}
                    >
                      ✕
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </Section>

        <Section
          id="site-permissions"
          description="Kamera, mikrofon, bildirim ve pano okuma için “Her zaman izin ver” ya da “Reddet” dediğin siteler. ✕ ile kararı silersin; site bir dahaki sefere yeniden sorar."
        >
          <SitePermissionList />
        </Section>

        <Section
          id="tab-sleep"
          description="Uzun süre bakmadığın sekmeler belleği boşaltır; tıklayınca kaldığı yerden yeniden yüklenir. Ses çalan ya da içine yazı yazdığın sekmeler uyutulmaz."
        >
          <label className="flex items-center gap-3 text-sm">
            Kullanılmayan sekmeleri uyut:
            <select
              aria-label="Sekme uyutma süresi"
              value={settings.tabSleepMinutes}
              onChange={(event) => {
                const minutes = Number(event.target.value) as TabSleepMinutes
                run('setSetting', window.teneke.setSetting('tabSleepMinutes', minutes))
              }}
              className="rounded-lg bg-neutral-800 px-3 py-1.5 text-neutral-100 focus-visible:outline-2 focus-visible:outline-sky-500"
            >
              {TAB_SLEEP_MINUTES.map((minutes) => (
                <option key={minutes} value={minutes}>
                  {minutes === 0 ? 'Hiçbir zaman' : `${String(minutes)} dakika sonra`}
                </option>
              ))}
            </select>
          </label>
        </Section>

        <Section
          id="safe-browsing"
          description="Kimlik avı (sahte giriş sayfaları) ve zararlı yazılım dağıtan siteler açılmadan önce uyarılırsın. Listeler günde bir kez indirilir ve bu bilgisayarda karşılaştırılır; gittiğin adresler hiçbir yere gönderilmez."
        >
          <Toggle
            label="Sahte ve zararlı sitelerde uyar"
            hint="Kaynaklar: Phishing.Database (kimlik avı) ve URLhaus (zararlı yazılım). Hiçbir liste her sahte siteyi bilmez: adres çubuğunda sitenin adını yine de kontrol et."
            checked={settings.safeBrowsing}
            onChange={(enabled) => {
              run('setSetting', window.teneke.setSetting('safeBrowsing', enabled))
            }}
          />
          <div className="mt-4">
            <Toggle
              label="Benzer adresli sitelerde uyar"
              hint="Şifresini kaydettiğin, yer imine eklediğin ya da bilinen bir siteye (bankalar, e-Devlet, alışveriş) benzeyen adreslerde araç çubuğunda kırmızı uyarı çıkar: “garanti-giris.com”, “paypa1.com” gibi. Bilgisayarında karşılaştırılır."
              checked={settings.lookalikeGuard}
              onChange={(enabled) => {
                run('setSetting', window.teneke.setSetting('lookalikeGuard', enabled))
              }}
            />
          </div>
          {settings.lookalikeTrusted.length > 0 && (
            <div className="mt-4">
              <h3 className="mb-2 text-sm font-medium text-neutral-300">
                Benzer olsa da güvendiğin siteler
              </h3>
              <ul aria-label="Benzer olsa da güvendiğin siteler" className="space-y-1">
                {settings.lookalikeTrusted.map((site) => (
                  <li
                    key={site}
                    className="flex items-center justify-between rounded-lg bg-neutral-800 px-3 py-1.5 text-sm"
                  >
                    <span className="break-all">{site}</span>
                    <button
                      type="button"
                      aria-label={`${site} için yeniden uyar`}
                      title="Bu sitede yeniden uyar"
                      className="rounded-full px-2 text-neutral-400 hover:bg-neutral-700 hover:text-neutral-100 focus-visible:outline-2 focus-visible:outline-sky-500"
                      onClick={() => {
                        run(
                          'setSetting',
                          window.teneke.setSetting(
                            'lookalikeTrusted',
                            settings.lookalikeTrusted.filter((s) => s !== site)
                          )
                        )
                      }}
                    >
                      ✕
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </Section>

        <Section
          id="https-only"
          description="Şifresiz (http://) adresler şifreli (https://) açılır. Site desteklemiyorsa önce uyarılırsın."
        >
          <Toggle
            label="Yalnızca HTTPS modu"
            hint="Ev ağındaki cihazlar (modem, yazıcı) ve port numaralı adresler olduğu gibi açılır."
            checked={settings.httpsOnly}
            onChange={(enabled) => {
              run('setSetting', window.teneke.setSetting('httpsOnly', enabled))
            }}
          />
        </Section>

        <Section
          id="privacy-shields"
          description="Sitelerin seni sayfadan sayfaya izlemesini zorlaştıran küçük korumalar."
        >
          <Toggle
            label="Bağlantılardaki izleme etiketlerini sil"
            hint="Reklam ve e-posta bağlantılarına eklenen utm_source, fbclid, gclid gibi etiketler sayfa açılmadan silinir. Sayfanın kendisi değişmez."
            checked={settings.stripTrackingParams}
            onChange={(enabled) => {
              run('setSetting', window.teneke.setSetting('stripTrackingParams', enabled))
            }}
          />
          <Toggle
            label="Sitelere “verilerimi satma, paylaşma” de (GPC)"
            hint="Her isteğe Global Privacy Control işareti eklenir. Bazı ülkelerde (ör. Kaliforniya) siteler buna uymak zorunda; diğerlerinde uyup uymamak siteye kalmış."
            checked={settings.globalPrivacyControl}
            onChange={(enabled) => {
              run('setSetting', window.teneke.setSetting('globalPrivacyControl', enabled))
            }}
          />
        </Section>

        <Section
          id="fireproof"
          description="🔥 düğmesi (Ctrl+Shift+Del) seçtiğin sürenin geçmişini, çerezlerini ve site verilerini siler. Buradaki sitelerin çerezlerine ve verilerine dokunulmaz; oturumların açık kalır. Bir site eklemek için o sitede sağ tıkla → “Bu siteyi yangından koru”."
        >
          {settings.fireproofSites.length === 0 ? (
            <p className="text-sm text-neutral-400">Korunan site yok.</p>
          ) : (
            <ul aria-label="Yangından korunan siteler" className="space-y-1">
              {settings.fireproofSites.map((site) => (
                <li
                  key={site}
                  className="flex items-center justify-between rounded-lg bg-neutral-800 px-3 py-1.5 text-sm"
                >
                  <span className="break-all">{site}</span>
                  <button
                    type="button"
                    aria-label={`${site} korumasını kaldır`}
                    title="Korumayı kaldır"
                    className="rounded-full px-2 text-neutral-400 hover:bg-neutral-700 hover:text-neutral-100 focus-visible:outline-2 focus-visible:outline-sky-500"
                    onClick={() => {
                      run(
                        'setSetting',
                        window.teneke.setSetting(
                          'fireproofSites',
                          settings.fireproofSites.filter((s) => s !== site)
                        )
                      )
                    }}
                  >
                    ✕
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Section>

        <Section
          id="secure-dns"
          description="Ziyaret ettiğin sitelerin adları şifreli sorulur; internet sağlayıcın ya da aynı ağdaki biri bunları göremez ve değiştiremez."
        >
          <div role="radiogroup" aria-label="Güvenli DNS" className="grid gap-2">
            {SECURE_DNS_CHOICES.map((choice) => (
              <label
                key={choice.id}
                className="flex cursor-pointer items-start gap-2 rounded-lg bg-neutral-800 px-3 py-2 hover:bg-neutral-700"
              >
                <input
                  type="radio"
                  name="secureDns"
                  className="mt-1"
                  checked={settings.secureDns === choice.id}
                  onChange={() => {
                    run('setSetting', window.teneke.setSetting('secureDns', choice.id))
                  }}
                />
                <span>
                  {choice.name}
                  <span className="block text-xs text-neutral-400">{choice.hint}</span>
                </span>
              </label>
            ))}
          </div>
        </Section>

        <AboutSection />
      </div>
    </div>
  )
}

/** Settings → "Hakkında": versions, licence, the project page, update state. */
function AboutSection(): React.JSX.Element {
  return (
    <Section id="about" description="Teneke, güvenli ve hızlı bir web tarayıcısı.">
      <AboutDetails />
    </Section>
  )
}

const SECURE_DNS_CHOICES: { id: SecureDnsChoice; name: string; hint: string }[] = [
  {
    id: 'automatic',
    name: 'Otomatik (önerilen)',
    hint: 'Bilgisayarının DNS sağlayıcısı destekliyorsa şifreli, desteklemiyorsa normal DNS kullanılır.'
  },
  ...SECURE_DNS_PROVIDERS.map((provider) => ({
    id: provider.id,
    name: provider.name,
    hint: 'Her zaman şifreli, yalnızca bu sağlayıcı. Sağlayıcıya ulaşılamazsa siteler açılmaz.'
  })),
  {
    id: 'off',
    name: 'Kapalı',
    hint: 'Normal, şifresiz DNS. Yalnızca şirket ağı gibi özel durumlarda gerekir.'
  }
]

/** A labelled set of radio buttons for one choice. */
function ChoiceGroup<T extends string>({
  label,
  name,
  value,
  choices,
  onChange
}: {
  label: string
  name: string
  value: T
  choices: readonly (readonly [T, string])[]
  onChange: (value: T) => void
}): React.JSX.Element {
  return (
    <div role="radiogroup" aria-label={label} className="space-y-2">
      <p className="text-sm font-medium text-neutral-100">{label}</p>
      {choices.map(([choice, text]) => (
        <label key={choice} className="flex cursor-pointer items-center gap-2 text-sm">
          <input
            type="radio"
            name={name}
            checked={value === choice}
            onChange={() => {
              onChange(choice)
            }}
          />
          {text}
        </label>
      ))}
    </div>
  )
}

function Section({
  id,
  description,
  children
}: {
  /** Which section this is; its title comes from the shared list. */
  id: SettingsSectionId
  description: string
  children: React.ReactNode
}): React.JSX.Element {
  const title = settingsSectionTitle(id)
  return (
    <section
      id={settingsSectionDomId(id)}
      aria-label={title}
      className="scroll-mt-4 rounded-xl bg-neutral-800/50 p-5 data-[marked=true]:outline-2 data-[marked=true]:outline-sky-400"
    >
      <h2 className="text-lg font-semibold text-neutral-50">{title}</h2>
      {description !== '' && <p className="mt-1 mb-3 text-sm text-neutral-400">{description}</p>}
      {description === '' && <div className="mb-3" />}
      {children}
    </section>
  )
}

function Button({
  onClick,
  children,
  type = 'button'
}: {
  onClick?: () => void
  children: React.ReactNode
  type?: 'button' | 'submit'
}): React.JSX.Element {
  return (
    <button
      type={type}
      onClick={onClick}
      className="rounded-lg bg-sky-600 px-3 py-1.5 text-sm text-white hover:bg-sky-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-400"
    >
      {children}
    </button>
  )
}

/** A dark mode site list with ✕ buttons (the site follows the general switch again). */
function DarkSiteList({
  title,
  sites,
  onRemove
}: {
  title: string
  sites: string[]
  onRemove: (site: string) => void
}): React.JSX.Element | null {
  if (sites.length === 0) return null
  return (
    <div className="mt-4">
      <h3 className="mb-2 text-sm font-medium text-neutral-300">{title}</h3>
      <ul aria-label={title} className="space-y-1">
        {sites.map((site) => (
          <li
            key={site}
            className="flex items-center justify-between rounded-lg bg-neutral-800 px-3 py-1.5 text-sm"
          >
            <span className="break-all">{site}</span>
            <button
              type="button"
              aria-label={`${site} genel ayara uysun`}
              title="Bu site genel ayara uysun"
              className="rounded-full px-2 text-neutral-400 hover:bg-neutral-700 hover:text-neutral-100 focus-visible:outline-2 focus-visible:outline-sky-500"
              onClick={() => {
                onRemove(site)
              }}
            >
              ✕
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}

function Toggle({
  label,
  hint,
  checked,
  onChange
}: {
  label: string
  hint?: string
  checked: boolean
  onChange: (checked: boolean) => void
}): React.JSX.Element {
  return (
    <label className="flex cursor-pointer items-start gap-3">
      <input
        type="checkbox"
        className="mt-1 size-4 accent-sky-500"
        checked={checked}
        onChange={(event) => {
          onChange(event.target.checked)
        }}
      />
      <span>
        <span className="text-neutral-100">{label}</span>
        {hint !== undefined && <span className="block text-sm text-neutral-400">{hint}</span>}
      </span>
    </label>
  )
}

/** Home page box: the main process turns "example.com" into an address (or refuses). */
function HomepageField({ current }: { current: string }): React.JSX.Element {
  const [draft, setDraft] = useState(current)
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)
  // The stored address changed (saved here, or elsewhere): show it in the box,
  // keeping the "Kaydedildi" message. Derived while rendering, not in an effect.
  const [shown, setShown] = useState(current)
  if (shown !== current) {
    setShown(current)
    setDraft(current)
  }

  return (
    <form
      className="flex flex-wrap items-center gap-2"
      onSubmit={(event) => {
        event.preventDefault()
        window.teneke.setSetting('homepage', draft).then(
          (accepted) => {
            setMessage(
              accepted
                ? { ok: true, text: 'Kaydedildi.' }
                : { ok: false, text: 'Bu bir web adresi değil. Örnek: duckduckgo.com' }
            )
          },
          (error: unknown) => {
            console.error('[settings] Saving the home page failed:', error)
            setMessage({ ok: false, text: 'Kaydedilemedi.' })
          }
        )
      }}
    >
      <input
        type="text"
        aria-label="Ana sayfa adresi"
        spellCheck={false}
        maxLength={2048}
        value={draft}
        onChange={(event) => {
          setDraft(event.target.value)
          setMessage(null)
        }}
        className="min-w-0 flex-1 rounded-lg bg-neutral-800 px-3 py-1.5 text-sm text-neutral-100 outline-none focus:outline-2 focus:outline-sky-500"
      />
      <Button type="submit">Kaydet</Button>
      {message && (
        <p
          role="status"
          className={`w-full text-sm ${message.ok ? 'text-green-400' : 'text-red-300'}`}
        >
          {message.text}
        </p>
      )}
    </form>
  )
}

/** Searches places by name (only the typed name leaves the computer). */
function PlacePicker({ onPick }: { onPick: (place: WeatherPlace) => void }): React.JSX.Element {
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<WeatherPlace[] | null>(null)
  const [busy, setBusy] = useState(false)

  return (
    <div className="mt-3">
      <form
        className="flex flex-wrap gap-2"
        onSubmit={(event) => {
          event.preventDefault()
          if (query.trim().length < 2) return
          setBusy(true)
          window.teneke.searchWeatherPlaces(query).then(
            (places) => {
              setResults(places)
              setBusy(false)
            },
            (error: unknown) => {
              console.error('[settings] Place search failed:', error)
              setResults([])
              setBusy(false)
            }
          )
        }}
      >
        <input
          type="text"
          aria-label="Yer ara"
          placeholder="Şehir ya da ilçe yaz (ör. Kadıköy)"
          maxLength={MAX_PLACE_QUERY_LENGTH}
          value={query}
          onChange={(event) => {
            setQuery(event.target.value)
          }}
          className="min-w-0 flex-1 rounded-lg bg-neutral-800 px-3 py-1.5 text-sm text-neutral-100 outline-none placeholder:text-neutral-500 focus:outline-2 focus:outline-sky-500"
        />
        <Button type="submit">{busy ? 'Aranıyor…' : 'Ara'}</Button>
      </form>
      {results !== null && (
        <div className="mt-2">
          {results.length === 0 ? (
            <p className="text-sm text-neutral-400">
              Sonuç bulunamadı (ya da internet bağlantısı yok).
            </p>
          ) : (
            <ul aria-label="Bulunan yerler" className="space-y-1">
              {results.map((place) => (
                <li key={`${place.name}-${String(place.latitude)}-${String(place.longitude)}`}>
                  <button
                    type="button"
                    onClick={() => {
                      onPick(place)
                      setResults(null)
                      setQuery('')
                    }}
                    className="w-full rounded-lg bg-neutral-800 px-3 py-1.5 text-left text-sm hover:bg-neutral-700"
                  >
                    {place.name}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  )
}
