import type { SettingsSectionId } from './settings-sections'

/** One "how do I..." recipe inside a topic. */
export interface HelpRecipe {
  heading: string
  /** Numbered when there are several, a plain paragraph when there is one. */
  steps: string[]
  /** "Open this setting": the settings section the recipe is about. */
  setting?: SettingsSectionId
  /** Shown after the steps, e.g. a limit worth knowing. */
  note?: string
}

export interface HelpTopic {
  id: string
  title: string
  /** One sentence under the title. */
  summary: string
  recipes: HelpRecipe[]
  /** Keyboard shortcut table: [keys, what it does]. */
  shortcuts?: [string, string][]
  /** Shows Teneke's version, maker and licence above the recipes. */
  about?: true
}

/**
 * The help pages. Bundled with the app (nothing is loaded from the internet)
 * and plain text only. Button and setting names are written exactly as they
 * appear on screen.
 */
export const HELP_TOPICS: readonly HelpTopic[] = [
  {
    id: 'start-page',
    title: 'Başlangıç sayfası ve ana sayfa',
    summary: 'Yeni sekmede ne açılacağı, sık kullandığın siteler ve ana sayfa adresi.',
    recipes: [
      {
        heading: 'Yeni sekme neyle açılsın?',
        steps: [
          'Ayarlar’da “Yeni sekme ve ana sayfa” bölümünü aç.',
          '“Başlangıç sayfası (sık kullanılan siteler)” ya da “Ana sayfa (aşağıdaki adres)” seçeneğini işaretle.'
        ],
        setting: 'new-tab'
      },
      {
        heading: 'Ana sayfa adresini değiştirmek',
        steps: [
          'Ayarlar’da “Yeni sekme ve ana sayfa” bölümündeki adres kutusuna siteyi yaz (ör. “wikipedia.org”) ve “Kaydet”e bas.'
        ],
        setting: 'new-tab',
        note: 'Hata sayfasındaki “Ana sayfa” düğmesi ve yan yana görünümde açılan boş taraf da bu adresi kullanır.'
      },
      {
        heading: 'Açılışta kaldığın yerden devam etmek',
        steps: [
          'Teneke kapanırken açık olan sekmeler, bir sonraki açılışta sırasıyla ve yan yana görünümüyle geri gelir.',
          'Yalnız en son baktığın sekme hemen yüklenir; diğerleri tıklayınca yüklenir.',
          'İstemiyorsan Ayarlar’daki “Yeni sekme ve ana sayfa” bölümünde “Açılışta kaldığım yerden devam et”i kapat.'
        ],
        setting: 'new-tab',
        note: 'Yalnız adresler saklanır; sayfalara yazdıkların (formlar) saklanmaz. Gizli pencere hiç saklanmaz.'
      },
      {
        heading: 'Bir siteyi “Sık kullanılanlar”a sabitlemek',
        steps: [
          'Yeni bir sekme aç (Ctrl+T).',
          'Başlangıç sayfasında siteye sağ tıkla.',
          '“Sık kullanılanlara sabitle”yi seç. Kaldırmak için yine sağ tıkla: “Sık kullanılanlardan kaldır”.'
        ]
      },
      {
        heading: 'Kendi siteni eklemek',
        steps: [
          'Başlangıç sayfasındaki “Kendi siteni ekle” bölümüne git.',
          'Site adını ve adresini yaz, ekle.',
          'Eklediğin siteyi silmek için üstüne sağ tıkla: “Siteyi kaldır”.'
        ]
      },
      {
        heading: 'Bir kategoriyi katlamak ya da gizlemek',
        steps: [
          'Katlamak / açmak için kategori başlığına tıkla.',
          'Gizlemek için başlığa sağ tıkla: “Kategoriyi gizle”.',
          'Geri getirmek için sayfanın altındaki “Gizlenen kategoriler” satırında adına tıkla.'
        ]
      }
    ]
  },
  {
    id: 'search',
    title: 'Arama',
    summary: 'Adres çubuğundan arama, arama motoru seçimi ve ikili arama.',
    recipes: [
      {
        heading: 'Arama yapmak',
        steps: [
          'Adres çubuğuna tıkla (ya da Ctrl+L), aradığını yaz, Enter’a bas. Bir adres yazarsan site açılır, başka bir şey yazarsan arama yapılır.'
        ]
      },
      {
        heading: 'Yazarken öneriler',
        steps: [
          'Adres çubuğuna yazmaya başla: altında daha önce gittiğin sayfalar (saat simgesi) ve arama önerileri (büyüteç) listelenir.',
          'Ok tuşlarıyla seç, Enter’a bas ya da fareyle tıkla. Esc listeyi kapatır.',
          'Arama önerilerini kapatmak için Ayarlar’daki “Arama” bölümünde “Yazarken arama önerileri göster”i kapat.'
        ],
        setting: 'search',
        note: 'Arama önerileri açıkken yazdığın her harf arama motoruna gider. Geçmişten gelen öneriler bilgisayarından çıkmaz. Başında “https://” olan tam adresler hiçbir zaman gönderilmez.'
      },
      {
        heading: 'Sesle arama yapmak ve siteye gitmek',
        steps: [
          'Adres çubuğuna tıkla (ya da Ctrl+L).',
          'Win+H’ye bas: Windows’un sesle yazması açılır. Mikrofon simgesi dinlerken konuş.',
          'Bir siteye gitmek için “gmail adresine git”, arama yapmak için “kuş ara” de.',
          'Adres çubuğunun sağında ne yapılacağı görünür (“mail.google.com açılır” ya da “Aranır: kuş”). Doğruysa Enter’a bas.'
        ],
        note: 'Sesi yazıya Windows çevirir; bu sırada sesin Microsoft’a gider. Teneke yalnız yazıya dökülen cümleyi anlar. Windows’ta sesle yazma kapalıysa önce Windows ayarlarından açman gerekir.'
      },
      {
        heading: 'Adres çubuğunun anladığı komutlar',
        steps: [
          'Siteye git: “youtube adresine git”, “vikipedi sitesini aç”, “sahibinden nokta com adresine git”, “go to gmail”.',
          'Kısa hali, yalnız bilinen siteler için: “youtube aç”, “gmail git”, “open github”.',
          'Arama: “kuş ara”, “istanbul hava durumu ara”, “search for birds”.',
          'Komutları yazarak da kullanabilirsin. Kapatmak için Ayarlar’daki “Arama” bölümünde “Adres çubuğunda komutları anla”yı kapat.'
        ],
        setting: 'search',
        note: 'Bilinen siteler: başlangıç sayfasındaki siteler ve kendi eklediklerin. Tanınmayan tek kelimelik bir adın sonuna “.com” eklenir; Enter’dan önce gösterilen adrese bak.'
      },
      {
        heading: 'Arama motorunu değiştirmek',
        steps: ['Ayarlar’da “Arama motoru” bölümünden birini seç.'],
        setting: 'search-engine'
      },
      {
        heading: 'İkili arama (DuckDuckGo ve Google yan yana)',
        steps: [
          'Araç çubuğundaki “İkili arama” düğmesine bas ya da Ayarlar’daki “Arama” bölümünden aç.',
          'Artık her arama solda DuckDuckGo, sağda Google ile açılır.'
        ],
        setting: 'search',
        note: 'İkili arama açıkken aramaların Google’a da gider.'
      },
      {
        heading: 'Google’da yapay zeka özetini gizlemek',
        steps: ['Ayarlar’daki “Arama” bölümünde “Google’da yapay zeka özetini gizle”yi aç.'],
        setting: 'search'
      }
    ]
  },
  {
    id: 'tabs',
    title: 'Sekmeler ve yan yana görünüm',
    summary: 'Sekme açma, kapatma, sıralama; iki siteyi yan yana görme; sekme uyutma.',
    recipes: [
      {
        heading: 'Sekmelerle çalışmak',
        steps: [
          'Yeni sekme: “+” düğmesi ya da Ctrl+T.',
          'Kapatmak: sekmedeki ✕, farenin orta tuşu ya da Ctrl+W.',
          'Yanlışlıkla kapattığın sekmeyi geri açmak: Ctrl+Shift+T.',
          'Sıralamak: sekmeyi tutup sürükle.'
        ]
      },
      {
        heading: 'İki siteyi yan yana görmek',
        steps: [
          'Araç çubuğundaki “Yan yana” düğmesine bas: etkin sekme ile yanındaki sekme yan yana gelir.',
          'Belirli bir sekmeyi yanına almak için o sekmeye sağ tıkla: “Yan yana göster”.',
          'Hangi taraf mavi çerçeveliyse adres çubuğu onu yönetir; öbür tarafa tıklayınca geçer.',
          'Çıkmak için “Yan yana” düğmesine yeniden bas.'
        ]
      },
      {
        heading: 'Bir sekmeyi gizlemek',
        steps: [
          'Sekmeye sağ tıkla ve “Sekmeyi gizle”yi seç. Sekme şeritten kalkar; Ctrl+Tab ve Ctrl+1…9 ile gezerken de çıkmaz. Sayfa açık kalır (ses çalıyorsa çalmaya devam eder).',
          'Geri getirmek için Ctrl+Shift+H’ye bas (ya da bir sekmeye sağ tıkla: “Gizli sekmeleri göster”). Listeden “Göster” ile tek tek, “Hepsini göster” ile hepsini geri getir; ✕ ile kapat.'
        ],
        note: 'Tek görünen sekme gizlenemez. Gizli sekmeler tarayıcıyı kapatıp açınca da gizli kalır.'
      },
      {
        heading: 'Sekme uyutma (bellek tasarrufu)',
        steps: [
          'Uzun süre bakmadığın sekmeler belleği boşaltır; tıklayınca kaldığı yerden yeniden yüklenir.',
          'Süreyi değiştirmek ya da kapatmak için Ayarlar’da “Sekme uyutma” bölümünü aç.'
        ],
        setting: 'tab-sleep',
        note: 'Ses çalan, içine yazı yazdığın ya da kamera / mikrofon izni verdiğin sekmeler uyutulmaz.'
      }
    ]
  },
  {
    id: 'history',
    title: 'Geçmiş',
    summary: 'Daha önce gittiğin sayfaları bulmak, açmak ve silmek.',
    recipes: [
      {
        heading: 'Okuduğun bir yazıyı bulmak',
        steps: [
          '“Geçmiş” panelini aç (Ctrl+H) ve aklında kalan birkaç kelimeyi yaz; Türkçe harfleri yazmasan da olur (“bakim” = “bakım”).',
          'Başlıklar yanında “Sayfa yazısında bulunanlar” bölümü çıkar: kelimenin geçtiği yerden bir parça gösterir.'
        ],
        note: 'Sayfa yazıları yalnız bu bilgisayarda tutulur ve geçmişle birlikte silinir. Giriş sayfaları, şifresi kayıtlı siteler, bankalar, e-posta ve devlet siteleri saklanmaz. Ayarlar’daki “Geçmiş” bölümünden kapatılır.',
        setting: 'history'
      },
      {
        heading: 'Geçmişi açmak',
        steps: [
          'Ctrl+H’ye bas ya da Ayarlar’daki “Geçmiş” bölümünde “Geçmişi aç”a tıkla.',
          'Sayfalar günlere göre, en yenisi üstte listelenir. Üstteki kutuya yazarak adres ya da başlıkta arayabilirsin.',
          'Bir satıra tıklayınca sayfa açılır; Ctrl ile tıklarsan ya da farenin orta tuşuyla yeni sekmede açılır.'
        ]
      },
      {
        heading: 'Geçmişi silmek',
        steps: [
          'Tek bir kaydı silmek için satırın üstüne gel ve ✕’e bas.',
          'Hepsini silmek için Geçmiş sayfasının üstündeki “Tüm geçmişi sil”e bas ve onayla.',
          'Ne kadar süre saklanacağını Ayarlar’daki “Geçmiş” bölümünden seçersin (30 gün, 90 gün, 1 yıl ya da sen silene kadar).'
        ],
        setting: 'history',
        note: 'Geçmiş yalnız bu bilgisayarda saklanır. Gizli pencerede hiçbir şey kaydedilmez.'
      }
    ]
  },
  {
    id: 'assistant',
    title: 'Claude (yapay zekâ)',
    summary: 'claude.ai’yi sayfanın yanında, kendi hesabınla kullanmak.',
    recipes: [
      {
        heading: 'Claude’u sayfanın yanında kullanmak',
        steps: [
          'Araç çubuğundaki Claude düğmesine (yıldız) bas: claude.ai sayfanın sağında açılır.',
          'İlk seferde claude.ai’ye kendi hesabınla gir; Teneke şifrene ve konuşmalarına dokunmaz.',
          'Bir sayfayı sormak için adres çubuğundan adresi kopyala, Claude’a yapıştır (ör. “Bu sayfayı özetle: …”).',
          'Düğmeye yeniden basınca panel kapanır; claude.ai sekmesi kalır, konuşman kaybolmaz.'
        ]
      }
    ]
  },
  {
    id: 'bookmarks',
    title: 'Yer imleri',
    summary: 'Sık açtığın sayfaları kaydetmek ve tek tıkla açmak.',
    recipes: [
      {
        heading: 'Sonra okumak için kaydetmek (okuma listesi)',
        steps: [
          'Okumak istediğin sayfadayken araç çubuğundaki kitap simgesine (Okuma listesi) bas.',
          '“+ Bu sayfayı ekle”ye bas. Simgenin üstündeki sayı, okunacak sayfa sayısıdır.',
          'Listeden bir sayfaya tıklayınca açılır ve “Okunanlar”a geçer. ✓ ile okundu, ↺ ile okunmadı yapabilir, ✕ ile listeden çıkarabilirsin.'
        ]
      },
      {
        heading: 'Yer imi eklemek ve çıkarmak',
        steps: [
          'Sayfadayken adres çubuğunun sağındaki yıldıza bas ya da Ctrl+D. Yıldız sarı olur.',
          'Çıkarmak için sarı yıldıza yeniden bas (ya da yine Ctrl+D).'
        ]
      },
      {
        heading: 'Yer imi çubuğu',
        steps: [
          'Yer imlerin adres çubuğunun altında ince bir şerit olarak dizilir; tıklayınca açılır, orta tuşla ya da Ctrl ile tıklayınca yeni sekmede açılır.',
          'Çubuk normalde yalnız yeni sekmede görünür. Her sayfada görmek için Ctrl+Shift+B’ye bas ya da Ayarlar’daki “Yer imleri” bölümünden seç.',
          '📁 ile başlayan düğmeler klasördür: tıklayınca içindekiler menü olarak açılır. Çubuğa sığmayanlar en sağdaki » düğmesindedir.'
        ],
        setting: 'bookmarks'
      },
      {
        heading: 'Chrome’dan yer imlerini almak',
        steps: [
          'Ctrl+Shift+O ile Yer imleri sayfasını aç ve “Chrome’dan al”a bas. Chrome’daki yer imlerin klasörleriyle gelir; Chrome’un çubuğundakiler Teneke’nin çubuğuna gelir.',
          'Bundan sonra Teneke her açıldığında Chrome’a (ve Google hesabına, örneğin telefondan) eklenen yeni yer imlerini de alır. İstemezsen aynı yerdeki kutunun işaretini kaldır.',
          'Edge, Firefox ya da başka bir tarayıcıdan: o tarayıcıda yer imlerini HTML dosyası olarak dışa aktar, sonra “HTML dosyasından al…”a bas.'
        ],
        note: 'Teneke Chrome’un dosyasını yalnızca okur, Chrome’a bir şey yazmaz; Teneke’de eklediğin yer imi Chrome’a gitmez. Burada sildiğin bir yer imi Chrome’da dursa da geri gelmez. Google oturumu ya da şifre gerekmez.'
      },
      {
        heading: 'Yer imlerini düzenlemek',
        steps: [
          'Ctrl+Shift+O’ya bas ya da Ayarlar’daki “Yer imleri” bölümünde “Yer imlerini aç”a tıkla.',
          'Arama kutusuyla bul; ✎ ile adını değiştir, ↑ ↓ ile sırasını değiştir, ✕ ile sil.'
        ],
        setting: 'bookmarks',
        note: 'Adres çubuğuna yazarken yer imlerin önerilerin en üstünde çıkar.'
      }
    ]
  },
  {
    id: 'page-tools',
    title: 'Sayfada bul, yakınlaştırma, yazdırma',
    summary: 'Sayfada kelime aramak, yazıyı büyütmek ve sayfayı yazdırmak ya da PDF yapmak.',
    recipes: [
      {
        heading: 'Okuma modu ve sesli okuma',
        steps: [
          'Bir haber ya da makale sayfasında F9’a bas (ya da sayfada boş bir yere sağ tıkla → “Okuma modu ve sesli okuma”).',
          'Yazı reklamsız, büyük harflerle açılır; A− / A+ ile büyüt, “Tema” ile açık, sepya ya da koyu yap.',
          '“▶ Sesli oku” yazıyı Windows’un sesiyle okur; “Hız” ile hızlandır. Kapatmak için Esc ya da F9.'
        ],
        note: 'Ses Windows’un kendi sesidir, bilgisayarında çalışır; yazı hiçbir yere gönderilmez. Yalnız Türkçe ses yüklüyse başka dillerdeki yazılar da Türkçe sesle okunur.'
      },
      {
        heading: 'Sayfada bul',
        steps: [
          'Ctrl+F’ye bas (ya da sayfada sağ tıkla: “Sayfada bul…”). Sayfanın üstünde bir arama şeridi açılır.',
          'Aradığını yaz: bulunanlar sarıyla işaretlenir, kaç tane olduğu yazar (“3/12”).',
          'Enter sonrakine, Shift+Enter öncekine gider. Esc şeridi kapatır.'
        ]
      },
      {
        heading: 'Yakınlaştırmak ve uzaklaştırmak',
        steps: [
          'Ctrl ile + (büyüt) ya da − (küçült) tuşuna bas; Ctrl’yi basılı tutup fare tekerleğini çevirmek de olur.',
          'Oran %100 değilse adres çubuğunun yanında yazar (ör. “%125”); ona tıklamak ya da Ctrl+0 %100’e döndürür.'
        ],
        note: 'Yakınlaştırma site başınadır: aynı sitenin diğer sekmeleri de büyür. Tarayıcı kapanınca %100’e döner.'
      },
      {
        heading: 'Yazdırmak ya da yazılı PDF yapmak',
        steps: [
          'Ctrl+P’ye bas (ya da sayfada sağ tıkla: “Yazdır…”). Windows’un yazdırma penceresi açılır.',
          'Yazıcını seç; PDF istiyorsan yazıcı olarak “Microsoft Print to PDF”i seç ve kaydet.'
        ],
        note: 'Bu PDF’te yazılar seçilebilir. Ekran görüntülerinden resim PDF’i yapmak için “Ekran görüntüsü ve video kaydı” konusuna bak.'
      },
      {
        heading: 'Yazım denetimi',
        steps: [
          'Sitelerdeki yazı kutularında yanlış yazılan kelimenin altı kırmızı çizilir.',
          'Kelimeye sağ tıkla: üstte doğru yazılışlar çıkar, birine tıklayınca düzelir. “Sözlüğe ekle” o kelimeyi bir daha işaretlemez.',
          'Dili ya da kapatmayı Ayarlar’daki “Yazım denetimi” bölümünden seç.'
        ],
        note: 'Türkçe denetim Windows’un kendisiyle bilgisayarında yapılır; yazdıkların hiçbir yere gönderilmez. Gizli pencerede “Sözlüğe ekle” yoktur.',
        setting: 'spellcheck'
      }
    ]
  },
  {
    id: 'layout',
    title: 'Görünüm',
    summary: 'Adres çubuğunun ve sekmelerin yeri.',
    recipes: [
      {
        heading: 'Açık ya da koyu tema',
        steps: [
          'Ayarlar’da “Görünüm” bölümünü aç.',
          '“Tema” için Koyu, Açık ya da “Windows’a uy”u seç; hemen değişir.',
          'Yalnız Teneke’nin kendi görünümü değişir; siteleri karanlık görmek için “Sitelerde karanlık mod”u aç.'
        ],
        setting: 'layout'
      },
      {
        heading: 'Siteleri karanlık görmek',
        steps: [
          'Ayarlar’da “Sitelerde karanlık mod”u aç: beyaz sayfalar koyulaşır, resimler ve videolar kendi renginde kalır.',
          'Zaten karanlık olan siteler olduğu gibi kalır.',
          'Tek bir site için sayfada boş bir yere sağ tıkla: “Bu sitede karanlık modu aç” ya da “kapat”. Hemen değişir.'
        ],
        note: 'Sayfaya yalnızca renk kuralı eklenir; hiçbir yere bir şey gönderilmez. Gizli pencerede genel ayar geçerlidir, siteye özel seçim yapılmaz.',
        setting: 'dark-pages'
      },
      {
        heading: 'Adres çubuğunu alta, sekmeleri sola almak',
        steps: [
          'Ayarlar’da “Görünüm” bölümünü aç.',
          '“Adres çubuğunun yeri” için Üstte / Altta, “Sekmelerin yeri” için Üstte / Solda seç.',
          'Sekmeler soldayken listeyi daraltıp yalnız simgeleri bırakabilirsin.'
        ],
        setting: 'layout'
      }
    ]
  },
  {
    id: 'downloads',
    title: 'İndirmeler',
    summary: 'İndirilen dosyaları görmek, duraklatmak ve kaydedilecek klasörü seçmek.',
    recipes: [
      {
        heading: 'İndirmeleri görmek',
        steps: [
          'Araç çubuğundaki “İndirmeler” düğmesine bas. İndirme sürerken düğmenin çevresinde ilerleme halkası döner.',
          'Listede bir indirmeyi duraklatabilir, sürdürebilir, iptal edebilir, dosyayı açabilir ya da “Klasörde göster” diyebilirsin.'
        ]
      },
      {
        heading: 'Dosyaların kaydedileceği klasörü seçmek',
        steps: [
          'Ayarlar’da “İndirmeler” bölümünü aç.',
          '“Klasör seç…” ile bir klasör belirle ya da “Her seferinde sor”u seç.'
        ],
        setting: 'downloads'
      },
      {
        heading: 'Hızlı indirme (deneysel)',
        steps: [
          'Ayarlar’daki “İndirmeler” bölümünde “Hızlı indirme”yi aç ve tarayıcıyı kapatıp yeniden aç.',
          'Büyük dosyalar aynı anda birkaç parçada iner. Yalnız sunucu buna izin veriyorsa ve her bağlantıya hız sınırı koyuyorsa hızlanır.'
        ],
        setting: 'downloads',
        note: 'Hattın kendisi yavaşsa fark etmez. Bir site indirmeyi yarıda keserse ya da engellerse bu ayarı kapat.'
      },
      {
        heading: 'Program dosyaları (.exe gibi)',
        steps: [
          'Program türündeki dosyalar inince saklamak isteyip istemediğin sorulur; sen onaylamadan dosya kullanılamaz.'
        ],
        note: 'Teneke dosyanın içeriğini taramaz, yalnızca türüne bakar. Tanımadığın yerden gelen programı açma.'
      }
    ]
  },
  {
    id: 'translation',
    title: 'Sayfa çevirisi',
    summary: 'İngilizce ve Türkçe sayfaları bilgisayarında çevirir.',
    recipes: [
      {
        heading: 'Bir sayfayı çevirmek',
        steps: [
          'Çevrilebilir bir sayfada adres çubuğunun yanında “Çevir” düğmesi çıkar; ona bas.',
          'İlk çeviride dil paketi bir kez indirilir (yaklaşık 15 MB); sonrakiler hemen başlar.',
          'Asıl metne dönmek için “Orijinali göster”e bas.'
        ],
        note: 'İngilizce ↔ Türkçe çeviri bilgisayarında yapılır; sayfa hiçbir yere gönderilmez.'
      },
      {
        heading: 'Başka dillerdeki sayfalar',
        steps: [
          'Düğme “Google ile çevir” olarak görünür. Basarsan sayfa Google Translate üzerinden açılır.'
        ],
        note: 'Bu durumda sayfanın adresi ve içeriği Google’dan geçer; giriş yaptığın sayfalarda çalışmayabilir.'
      },
      {
        heading: 'Hangi dile çevrilsin?',
        steps: ['Ayarlar’da “Çeviri” bölümünden Türkçe ya da İngilizce seç.'],
        setting: 'translation'
      }
    ]
  },
  {
    id: 'capture',
    title: 'Ekran görüntüsü ve video kaydı',
    summary: 'Sayfanın resmini al, kopyala ya da kaydet; sayfanın videosunu çek.',
    recipes: [
      {
        heading: 'Ekran görüntüsü almak',
        steps: [
          'Araç çubuğundaki “Ekran görüntüsü” (fotoğraf makinesi) düğmesine bas.',
          'İstediğin alanı fareyle sürükleyerek seç.',
          'Panoya kopyala (Ctrl+C) ya da kaydet (Enter). Sayfanın tamamını, aşağısı dahil, kaydetmek için tüm sayfa seçeneğini kullan.',
          'Vazgeçmek için Esc.'
        ],
        note: 'Kaydedilen resimler Resimler\\Teneke klasörüne gider.'
      },
      {
        heading: 'Görüntülerden PDF yapmak',
        steps: [
          '“Ekran görüntüsü” düğmesine bas; alan seç ya da seçmeden bırak.',
          '“PDF’e ekle”ye bas (sayfanın tamamı için “Tüm sayfayı PDF’e ekle”). Görüntü PDF sepetine girer; istediğin kadar görüntü ekleyebilirsin, başka sayfalardan da.',
          'Araç çubuğunda beliren “PDF” düğmesine bas: sepette görüntüleri ↑ ↓ ile sırala, ✕ ile çıkar.',
          '“A4 sayfalar” (yazdırmaya uygun) ya da “Kesintisiz” (her görüntü tek uzun sayfa) seç ve “PDF olarak kaydet”e bas.'
        ],
        note: 'PDF, Belgeler\\Teneke klasörüne kaydedilir. Sepet yalnız tarayıcı açıkken durur; kapatınca boşalır. Bu bir resim PDF’idir: içindeki yazı seçilemez. A4’te uzun görüntü sayfalara bölünürken yazı satırının ortasından kesilmemeye çalışılır.'
      },
      {
        heading: 'Video kaydetmek',
        steps: [
          '“Ekran görüntüsü” düğmesine bas, açılan ekranda video kaydını başlat.',
          'Ses de kaydedilsin istiyorsan “Sesli” kutusunu işaretle ve kayıt süresini seç.',
          'Kayıt sürerken araç çubuğunda kırmızı nokta ve süre görünür; “Durdur” ile bitir.'
        ],
        note: 'Videolar Videolar\\Teneke klasörüne WebM olarak kaydedilir. “Sesli” açıkken bilgisayarda çalan bütün sesler kayda girer.'
      }
    ]
  },
  {
    id: 'ad-blocker',
    title: 'Reklam ve izleyici engelleyici',
    summary: 'Reklamları ve seni siteden siteye izleyen takip kodlarını engeller.',
    recipes: [
      {
        heading: 'Çerez pencereleri',
        steps: [
          '“Çerezleri kabul ediyor musunuz?” pencerelerinde Teneke “Tümünü reddet” ya da “Yalnızca gerekli” düğmesine kendisi basar.',
          '“Kabul et”e asla basmaz: yalnız kabul düğmesi olan pencereler (birçok KVKK penceresi) olduğu gibi kalır.',
          'Kapatmak için Ayarlar’daki “Reklam ve izleyici engelleyici” bölümü; reklam engelleyiciyi kapattığın sitelerde de çalışmaz.'
        ],
        setting: 'ad-blocker'
      },
      {
        heading: 'Bu sayfada neyin engellendiğini görmek (gizlilik kalkanı)',
        steps: [
          'Adres çubuğunun solundaki yeşil kalkana bak: yanındaki sayı, bu sayfada engellenen reklam ve izleyici sayısıdır.',
          'Kalkana tıkla: hangi şirketlere (Google, Meta, Criteo…) ait oldukları listelenir. Tanınmayanlar adresleriyle görünür.',
          'Aynı menüden “Bu sitede engellemeyi kapat” ile o sitede engellemeyi kapatabilirsin; sayfa yenilenir. Kalkan griye döner.'
        ]
      },
      {
        heading: 'Engelleyiciyi açıp kapatmak',
        steps: ['Ayarlar’da “Reklam ve izleyici engelleyici” bölümündeki anahtarı kullan.'],
        setting: 'ad-blocker'
      },
      {
        heading: 'Bir site düzgün çalışmıyorsa',
        steps: [
          'Sayfada boş bir yere sağ tıkla.',
          '“Bu sitede reklam engelleyiciyi kapat”ı seç.',
          'Yeniden açmak için aynı menüyü ya da Ayarlar’da “Reklam ve izleyici engelleyici” bölümündeki “Engelleyicinin kapalı olduğu siteler” listesini kullan.'
        ],
        setting: 'ad-blocker'
      }
    ]
  },
  {
    id: 'permissions',
    title: 'Site izinleri ve açılır pencereler',
    summary:
      'Kamera, mikrofon, bildirim, pano okuma ve açılır pencereler için site site karar verirsin.',
    recipes: [
      {
        heading: 'Bir site izin istediğinde',
        steps: [
          'Sayfanın üstünde bir çubuk çıkar: “site adı kameranı kullanmak istiyor”.',
          '“Bu sefer izin ver”: yalnız bu sekme için, sekme kapanınca unutulur.',
          '“Her zaman izin ver” ya da “Reddet”: bu site için hatırlanır, bir daha sorulmaz.'
        ],
        note: 'Düğmeler çubuk çıktıktan yarım saniye sonra çalışır; yanlışlıkla tıklamayı önlemek içindir. Sorusunu üç kez cevapsız bıraktığın site, tarayıcıyı yeniden açana kadar sormaz.'
      },
      {
        heading: 'Site sormadan izin vermek ya da izni değiştirmek',
        steps: [
          'Siteyi aç.',
          'Adres çubuğunun sağındaki “Site izinleri” düğmesine bas.',
          'İlgili izin için “Sor”, “Her zaman izin ver” ya da “Reddet” seç.',
          'Değişiklik için menüdeki “Sayfayı yenile”ye bas.'
        ],
        note: 'Düğmedeki kırmızı nokta, sayfaya kamera ya da mikrofon izni verildiğini gösterir (o an açık olduğunu değil).'
      },
      {
        heading: 'Verdiğin kararları görmek ve silmek',
        steps: [
          'Ayarlar’da “Site izinleri” bölümünü aç.',
          'Silmek istediğin kararın yanındaki ✕’e bas; site bir dahaki sefere yeniden sorar.'
        ],
        setting: 'site-permissions',
        note: 'İzni silmek açık olan kamerayı hemen kesmez; sayfa yenilenince geçerli olur.'
      },
      {
        heading: 'Açılır pencere (pop-up) engellendiğinde',
        steps: [
          'Sen tıklamadan pencere açmaya çalışan sayfada araç çubuğunda “Açılır pencere engellendi” işareti çıkar.',
          'İşarete bas: “Engellenen pencereyi aç” ile o pencereyi yeni sekmede açabilirsin.',
          'Bu siteye hep izin vermek için aynı menüde “Açılır pencereler → Her zaman izin ver”i seç.',
          'Verdiğin izni geri almak için Ayarlar’da “Site izinleri” bölümündeki listede ✕’e bas.'
        ],
        setting: 'site-permissions',
        note: 'Açılır pencereler her zaman yeni sekme olarak açılır, ayrı pencere olarak değil.'
      },
      {
        heading: 'Sorulmayan izinler',
        steps: [
          'Konum, USB, Bluetooth ve ekran paylaşımı gibi izinler şu an hiçbir siteye verilmez; sorulmadan reddedilir.'
        ]
      }
    ]
  },
  {
    id: 'security',
    title: 'Güvenlik ve gizlilik',
    summary: 'Şifreli bağlantı, güvenli DNS, sertifika uyarıları ve adres çubuğundaki işaretler.',
    recipes: [
      {
        heading: 'Benzer adresli sahte siteler',
        steps: [
          'Adres, güvendiğin bir siteye benziyorsa (garanti-giris.com, paypa1.com, turkiye.gov.com gibi) araç çubuğunda kırmızı “Dikkat: bu site … değil” uyarısı çıkar.',
          'Uyarı çıktıysa o sayfaya şifre, kart ya da kimlik bilgisi girme; siteye kendin adresini yazarak git.',
          'Siteyi tanıyorsan uyarıdaki “Güveniyorum” düğmesine bas; kapatmak için Ayarlar’daki “Sahte ve zararlı site uyarısı” bölümü.'
        ],
        note: 'Güvenilen siteler: şifresini kaydettiklerin, yer imlerin ve bilinen bankalar, e-Devlet, alışveriş ve kargo siteleri. Karşılaştırma bilgisayarında yapılır.',
        setting: 'safe-browsing'
      },
      {
        heading: 'Adres çubuğundaki işaretler',
        steps: [
          'Yeşil kilit: bağlantı şifreli (HTTPS).',
          '“Güvenli değil”: bağlantı şifresiz (HTTP); bu sayfaya şifre ya da kart bilgisi yazma.',
          'Adres çubuğu sayfanın başlığını değil sitenin adını gösterir; hangi sitede olduğunu oradan kontrol et.'
        ]
      },
      {
        heading: 'Yalnızca HTTPS modu',
        steps: [
          'Açıkken şifresiz adresler şifreli açılır; site desteklemiyorsa önce uyarılırsın ve istersen devam edersin.',
          'Açıp kapatmak için Ayarlar’da “Yalnızca HTTPS” bölümünü kullan.'
        ],
        setting: 'https-only'
      },
      {
        heading: 'Gizlilik kalkanları',
        steps: [
          'Reklam ve e-posta bağlantılarındaki izleme etiketleri (utm_source, fbclid, gclid…) sayfa açılmadan silinir; adres çubuğunda temiz adresi görürsün.',
          'Sitelere her istekte “verilerimi satma, paylaşma” işareti (Global Privacy Control) gönderilir.',
          'İkisini de Ayarlar’daki “Gizlilik kalkanları” bölümünden ayrı ayrı kapatabilirsin.'
        ],
        setting: 'privacy-shields',
        note: 'Bir kampanya ya da indirim bağlantısı beklediğin gibi açılmazsa izleme etiketlerini silmeyi kapatıp yeniden dene.'
      },
      {
        heading: 'Yangın düğmesi: tarama verilerini silmek',
        steps: [
          'Araç çubuğundaki alev simgesine bas ya da Ctrl+Shift+Del’e bas.',
          'Süreyi seç: son 1 saat, bugün ya da tümü. Kaç sitenin verisinin silineceği altta yazar.',
          '“Yak”a bas. Çerezler, site verileri, geçmiş, önbellek ve indirme listesi silinir; açık sekmeler kalır ve yeniden yüklenir.',
          'Oturumunun açık kalmasını istediğin siteyi (ör. e-posta) önceden koru: o sitede sağ tıkla → “Bu siteyi yangından koru”. Korunan siteleri Ayarlar’daki “Yangın düğmesi” bölümünde görür, ✕ ile çıkarırsın.'
        ],
        setting: 'fireproof',
        note: '“Son 1 saat” ya da “Bugün” seçince, o sürede girdiğin sitelerin daha eski verileri de silinir (tarayıcı veriyi süreye göre değil siteye göre siler). Gizli pencereler etkilenmez; onlar zaten kapanınca her şeyi siler.'
      },
      {
        heading: 'Güvenli DNS',
        steps: [
          'Ziyaret ettiğin sitelerin adları şifreli sorulur; internet sağlayıcın ya da aynı ağdaki biri bunları göremez.',
          'Sağlayıcıyı Ayarlar’da “Güvenli DNS” bölümünden seçersin.'
        ],
        setting: 'secure-dns',
        note: 'Belirli bir sağlayıcı seçersen ve ona ulaşılamazsa siteler açılmaz; emin değilsen “Otomatik”te bırak.'
      },
      {
        heading: 'Sahte ya da zararlı site uyarısı',
        steps: [
          'Kimlik avı (sahte giriş sayfası) ya da zararlı yazılım dağıtan bir site olarak bilinen bir adrese gidersen sayfa açılmaz, kırmızı bir uyarı çıkar.',
          '“Güvenli yere dön”e bas. Siteye yine de gitmen gerekiyorsa “Ayrıntılar”ı aç; oradaki küçük bağlantı siteyi tarayıcı kapanana kadar açar.',
          'Uyarıyı kapatmak için Ayarlar’daki “Sahte ve zararlı site uyarısı” bölümünü kullan.'
        ],
        setting: 'safe-browsing',
        note: 'Listeler bu bilgisayarda karşılaştırılır; gittiğin adresler kimseye gönderilmez. Hiçbir liste her sahte siteyi bilmez: şifre girmeden önce adres çubuğundaki site adına bak.'
      },
      {
        heading: 'Sertifika uyarısı çıkarsa',
        steps: [
          'Bir sitenin güvenlik belgesi geçersizse Teneke siteyi açmaz ve bir uyarı sayfası gösterir.',
          'Adresi doğru yazdığını kontrol et; bilgisayarının saatinin doğru olduğuna bak. Emin değilsen siteye girme.'
        ]
      },
      {
        heading: 'Güncellemeler',
        steps: [
          'Teneke yeni sürümleri kendisi denetler ve sessizce indirir (GitHub’daki sürüm sayfasından).',
          'İndirme bitince araç çubuğunda yeşil “Güncelleme hazır” düğmesi çıkar. Tarayıcıyı kapattığında kendiliğinden kurulur; hemen kurmak için düğmeye bas.',
          'Kurulumdan önce indirilen dosyanın bozulmadığı parmak iziyle (SHA-512) doğrulanır.',
          'Hangi sürümü kullandığını Ayarlar → “Hakkında” bölümünde görürsün.'
        ],
        setting: 'about',
        note: 'Güvenlik düzeltmeleri böylece en hızlı ulaşır. Teneke güncelleme denetlerken GitHub’a yalnız sürüm bilgisini sorar; senin hakkında bir şey göndermez.'
      },
      {
        heading: 'Teneke senden ne toplar?',
        steps: [
          'Hiçbir şey. Kullanım verisi gönderilmez; ayarların ve izin kararların yalnız bu bilgisayarda durur.'
        ]
      }
    ]
  },
  {
    id: 'private',
    title: 'Gizli pencere',
    summary: 'Geçmişe ve çerezlere iz bırakmadan gezmek.',
    recipes: [
      {
        heading: 'Gizli pencere açmak',
        steps: [
          'Ctrl+Shift+N’ye bas. Mor renkli yeni bir pencere açılır; adres çubuğunun yanında “Gizli” yazar.',
          'Bu penceredeki her sekme gizlidir. Pencereyi kapatınca bütün izler silinir.'
        ]
      },
      {
        heading: 'Gizli pencerede ne saklanır, ne saklanmaz?',
        steps: [
          'Saklanmaz: gezdiğin sayfalar (geçmiş), çerezler ve site verileri, verdiğin izinler, açık sekmeler (kapatınca geri gelmez).',
          'Saklanır: eklediğin yer imleri ve indirdiğin dosyalar.',
          'Normal penceredeki girişlerin (oturumların) ve izinlerin gizli pencereye geçmez; her şey ilk kez açıyormuşsun gibi başlar.'
        ],
        note: 'Gizli pencere seni internette görünmez yapmaz: girdiğin siteler, iş yerin ya da internet sağlayıcın seni yine görebilir.'
      }
    ]
  },
  {
    id: 'passwords',
    title: 'Şifreler',
    summary: 'Giriş şifrelerini kaydetmek ve kendiliğinden doldurmak.',
    recipes: [
      {
        heading: 'Yeni bilgisayara taşınmak',
        steps: [
          'Eski bilgisayarda Ayarlar’daki “Yedekleme ve taşınma” bölümünde bir yedek şifresi seç; şifreleri de istiyorsan “Kayıtlı şifreleri de ekle” ve ana şifreni yaz.',
          '“Yedek dosyasını kaydet…” ile dosyayı USB belleğe kaydet.',
          'Yeni bilgisayarda önce “Şifreler” bölümünde kasayı kur, sonra “Yedekten geri yükle” ile dosyayı seç ve yedek şifresini yaz.'
        ],
        note: 'Dosya senin seçtiğin şifreyle kilitlidir; o şifre olmadan kimse açamaz, sen de. Geri yükleme hiçbir şeyi silmez, yalnız ekler. Geçmiş yedeğe konmaz.',
        setting: 'backup'
      },
      {
        heading: 'İlk kurulum: ana şifre',
        steps: [
          'Ayarlar’da “Şifreler” bölümünü aç; en az 12 karakterlik bir ana şifre seç ve iki kez yaz.',
          'Ekrana gelen kurtarma kodunu kâğıda yaz, güvenli bir yerde sakla; bir daha gösterilmez.'
        ],
        note: 'Ana şifre hiçbir yere kaydedilmez. Ana şifreyi de kurtarma kodunu da kaybedersen şifreler geri getirilemez.',
        setting: 'passwords'
      },
      {
        heading: 'Şifre kaydetmek ve doldurmak',
        steps: [
          'Bir siteye giriş yapınca araç çubuğunda “şifresi kaydedilsin mi?” çıkar: Kaydet, ya da o site için Asla.',
          'Sonraki girişte kullanıcı adı ve şifre kendiliğinden dolar; “Giriş” düğmesine sen basarsın.',
          'Kasa kilitliyse araç çubuğunda ana şifren sorulur (Teneke’yi açtıktan sonra bir kez).'
        ],
        note: 'Yalnız kaydedildiği adreste doldurulur: sahte (benzer adlı) sitede şifren önerilmez. Şifreler panoya kopyalanmaz.'
      },
      {
        heading: 'Kayıtlı şifreleri görmek, Google’dan aktarmak',
        steps: [
          'Ayarlar → “Şifreler” → “Kayıtlı şifreleri göster”: ana şifren her seferinde yeniden sorulur.',
          'Google’dan almak için passwords.google.com → Ayarlar → “Şifreleri dışa aktar” ile .csv dosyasını indir, sonra listede “Google / Chrome’dan aktar…”.',
          'Aktardıktan sonra o .csv dosyasını sil: içinde şifreler açık yazılı.'
        ],
        setting: 'passwords'
      },
      {
        heading: 'Kasa ne zaman kilitlenir',
        steps: [
          'Teneke kapanınca, Windows kilitlenince (Win+L) ya da uykuya geçince; istersen Ayarlar → “Şifreler” → “Şimdi kilitle”.'
        ],
        setting: 'passwords'
      }
    ]
  },
  {
    id: 'passkeys',
    title: 'Passkey ve Windows Hello',
    summary: 'Parmak izi, yüz ya da PIN ile şifresiz giriş.',
    recipes: [
      {
        heading: 'Passkey ile giriş yapmak',
        steps: [
          'Sitede passkey / parmak izi seçeneğine bir kez tıkla ve bekle.',
          '“Windows Güvenliği” penceresi birkaç saniye içinde kendiliğinden öne gelir; parmak izini okut ya da PIN’ini gir.'
        ],
        note: 'Pencere gelmeden ikinci kez tıklama; ilk istek yarıda kalabilir. Bazı sitelerde ilk deneme hemen hata verir, ikinci deneme çalışır.'
      },
      {
        heading: 'Çalışmayanlar',
        steps: [
          'Google Şifre Yöneticisi’nde saklanan passkey’ler yalnız Chrome’da çalışır; Teneke’de kullanılamaz. Windows Hello’ya kayıtlı passkey’ler kullanılabilir.'
        ]
      }
    ]
  },
  {
    id: 'weather',
    title: 'Hava durumu ve pencere başlığı',
    summary: 'Pencere başlığındaki saat ve hava durumu.',
    recipes: [
      {
        heading: 'Hava durumunun yerini değiştirmek ya da gizlemek',
        steps: [
          'Ayarlar’da “Hava durumu” bölümünü aç.',
          'Yer aramasına şehrini yaz ve listeden seç; göstermek istemiyorsan anahtarı kapat.'
        ],
        setting: 'weather'
      }
    ]
  },
  {
    id: 'shortcuts',
    title: 'Klavye kısayolları',
    summary: 'Sayfadayken de adres çubuğundayken de çalışır.',
    recipes: [],
    shortcuts: [
      ['F1', 'Yardım'],
      ['F9', 'Okuma modu ve sesli okuma'],
      ['Ctrl+H', 'Geçmiş'],
      ['Ctrl+Shift+N', 'Gizli pencere'],
      ['Ctrl+Shift+H', 'Gizli sekmeler'],
      ['Ctrl+Shift+Del', 'Yangın düğmesi (tarama verilerini sil)'],
      ['Ctrl+D', 'Sayfayı yer imlerine ekle / çıkar'],
      ['Ctrl+Shift+O', 'Yer imleri'],
      ['Ctrl+Shift+B', 'Yer imi çubuğu: her zaman / yalnız yeni sekmede'],
      ['Ctrl+F', 'Sayfada bul'],
      ['Ctrl+P', 'Yazdır'],
      ['Ctrl + / Ctrl − / Ctrl+0', 'Yakınlaştır / uzaklaştır / %100'],
      ['Ctrl+L, F6, Alt+D', 'Adres çubuğuna git'],
      ['Ctrl+Enter', 'Yazdığını “www.….com” yapıp aç'],
      ['Win+H', 'Sesle yaz (Windows); adres çubuğunda komut söylemek için'],
      ['Ctrl+T', 'Yeni sekme'],
      ['Ctrl+W, Ctrl+F4', 'Sekmeyi kapat'],
      ['Ctrl+Shift+T', 'Kapatılan sekmeyi geri aç'],
      ['Ctrl+Tab, Ctrl+PgDn', 'Sonraki sekme'],
      ['Ctrl+Shift+Tab, Ctrl+PgUp', 'Önceki sekme'],
      ['Ctrl+1 … Ctrl+8', 'O sıradaki sekme'],
      ['Ctrl+9', 'Son sekme'],
      ['Alt+←, Alt+→', 'Geri, ileri'],
      ['F5, Ctrl+R', 'Yenile'],
      ['Ctrl+Shift+R, Ctrl+F5', 'Önbelleksiz yenile'],
      ['Esc', 'Yüklemeyi durdur; açık paneli kapat']
    ]
  },
  {
    id: 'about',
    title: 'Hakkında',
    summary: 'Teneke’nin sürümü, geliştireni ve lisansı.',
    about: true,
    recipes: [
      {
        heading: 'Güncellemeler',
        steps: [
          'Teneke yeni sürümü kendisi indirir; araç çubuğunda “Güncelleme hazır” çıkınca tıkla ya da tarayıcıyı kapatıp aç.',
          'Hangi sürümde olduğunu Ayarlar → “Hakkında” bölümünde de görürsün.'
        ],
        setting: 'about'
      }
    ]
  }
]

/** Lower-cased the Turkish way, so "İndirme" finds "indirme" (and "I" finds "ı"). */
function fold(text: string): string {
  return text.toLocaleLowerCase('tr')
}

function topicText(topic: HelpTopic): string {
  const recipes = topic.recipes.flatMap((recipe) => [
    recipe.heading,
    ...recipe.steps,
    recipe.note ?? ''
  ])
  const shortcuts = (topic.shortcuts ?? []).flat()
  return fold([topic.title, topic.summary, ...recipes, ...shortcuts].join('\n'))
}

/** Topics containing every word of `query` (all topics for an empty query). */
export function searchHelp(query: string, topics: readonly HelpTopic[] = HELP_TOPICS): HelpTopic[] {
  const words = fold(query).split(/\s+/).filter(Boolean)
  if (words.length === 0) return [...topics]
  return topics.filter((topic) => {
    const text = topicText(topic)
    return words.every((word) => text.includes(word))
  })
}
