<p align="center">
  <img src="resources/icon.png" alt="Teneke logosu" width="128" height="128">
</p>

<h1 align="center">Teneke</h1>

<p align="center">Windows için güvenli, uyumlu ve hızlı bir web tarayıcısı.</p>

---

## İndir

En son sürüm: **[Releases sayfası](https://github.com/ataeyvaz/teneke/releases/latest)** → `Teneke-Setup-<sürüm>.exe`

- Kurulum tek tıkla yapılır; yönetici izni istemez (yalnız kendi kullanıcı hesabına kurulur).
- Teneke güncellemeleri kendisi indirir; tarayıcıyı kapatınca kurar.
- **Not:** Kurulum dosyası henüz dijital olarak imzalı değil. Windows ilk açılışta
  "Windows bilgisayarınızı korudu" uyarısı gösterebilir: **Ek bilgi → Yine de çalıştır**.

Sistem gereksinimi: Windows 10 veya 11, 64 bit.

## Öncelikler

1. **Güvenlik:** Siteler arayüzden ayrı, korumalı alanda (sandbox) çalışır; kamera, mikrofon, konum ve
   bildirim izinleri varsayılan olarak kapalıdır ve her site için ayrıca sorulur.
2. **Uyumluluk:** Chromium tabanlıdır; siteler Chrome'daki gibi açılır.
3. **Performans:** Kullanılmayan sekmeler uyutulur, bellek kontrol altında tutulur.

## Özellikler

- Sekmeler, yan yana görünüm, ikili arama (iki arama motoru yan yana), gizlenen sekmeler
- Reklam ve izleyici engelleme (site bazında kapatılabilir)
- Aldatıcı ve zararlı site uyarısı (listeler bilgisayarda karşılaştırılır, ziyaret edilen adresler dışarı gönderilmez)
- Yalnız HTTPS modu, şifreli DNS
- Gizli pencere (kapanınca her şey silinir)
- Geçmiş, yer imleri, oturumu kaldığı yerden açma
- Sayfada bulma, yakınlaştırma, yazdırma
- Ekran görüntüsü, ekran kaydı, görüntülerden PDF oluşturma
- Sayfa çevirisi (desteklenen dillerde bilgisayarda; diğer dillerde Google Çeviri ile)
- İndirme yöneticisi
- Yerleşik yardım (F1)

## Gizlilik

Teneke kullanım verisi (telemetri) toplamaz. Açtığınız sitelerin dışında bağlandığı yerler:

- seçtiğiniz arama motoru (ve açıksa arama önerileri),
- reklam engelleme ve güvenli gezinme listelerinin indirildiği adresler,
- hava durumu kutusu açıksa Open-Meteo,
- çeviri kullanılırsa dil modellerinin indirildiği adres, diğer dillerde Google Çeviri,
- güncelleme denetimi için bu GitHub deposu.

## Geliştiriciler için

Electron + TypeScript + React. Gereken: Node.js 22.12 veya üstü ve npm.

```bash
npm ci
npm run dev        # geliştirme modunda çalıştır
npm test           # birim testleri
npm run test:e2e   # uçtan uca testler
npm run dist       # Windows kurulum dosyası (release/)
```

Proje kuralları `CLAUDE.md`, yol haritası `SUREC.md`, sürüm yayınlama adımları `docs/SURUM-YAYINI.md` içindedir.

## Güvenlik açığı bildirimi

Bir güvenlik açığı bulduysanız lütfen herkese açık bir "issue" açmayın;
[Security → Report a vulnerability](https://github.com/ataeyvaz/teneke/security/advisories/new)
üzerinden özel olarak bildirin. Ayrıntılar: [SECURITY.md](SECURITY.md).

## Lisans

[MIT](LICENSE). Teneke'nin içinde kullanılan açık kaynak bileşenler kendi lisanslarıyla gelir.
