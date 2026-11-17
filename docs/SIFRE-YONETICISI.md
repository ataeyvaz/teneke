# Şifre yöneticisi — tasarım taslağı (istişare)

Durum: **uygulandı (2026-11-17, v0.3.0; plan §7'nin beş parçası) — kullanıcı elle testi bekliyor.** Karar (kullanıcı, 2026-11-17): kendi şifre yöneticimiz,
**kasa ana şifreyle kilitli** (seçenek 2), kurtarma koduyla. Windows Hello kullanılmaz
(kullanıcı güvenmiyor). Aşağıdaki açık sorular kararlaşınca uygulamaya geçilir.

## 0. Kararlar (kullanıcı, 2026-11-17 — beklemeden çıkıldı)

- Kullanıcı önce Google Şifre Yöneticisi'ni istedi; kullanılamıyor (Electron'da yok, Google 2021'de
  Chrome eşitlemesini diğer tarayıcılara kapattı, dışarıya açık bir erişim yolu yok). Google'dan
  geçiş: passwords.google.com → dışa aktar (CSV) → Teneke içe aktarır.
- Kullanıcı şartları: (1) kayıtlı şifreler, kullanıcının belirlediği şifre girilmeden **görülemez**;
  (2) giriş sayfasında **otomatik doldurulur**; (3) **panoya asla kopyalanmaz** (kopyala düğmesi yok);
  (4) tuş kaydedici okuyamamalı → doldurma klavyesiz (değer doğrudan alana konur); kayıt anındaki
  ilk yazış ve ana şifre yazımı tuş kaydediciye karşı korunamaz (kullanıcıya söylendi).
- **Seçenek B seçildi:** kasa ana şifreyle **gerçekten şifreli** (DPAPI ile "hep açık" değil).
  Ana şifre her açılışta değil, **gerektiği ilk anda** sorulur (kayıtlı şifresi olan giriş sayfası
  ya da Ayarlar → Şifreler); Teneke kapanana kadar açık kalır. Kilitliyken de kaydedilebilir (İ1).
  Kurtarma kodu var.
- Kilitlenme: Teneke kapanınca **ve Windows kilitlenince / uykuya geçince** (kullanıcı kararı).
- Varsayılanlar (itiraz gelmedi): ana şifre en az 12 karakter; gizli pencerede kayıt yok,
  doldurma var; yangın düğmesi şifrelere dokunmaz.
- Doldurma: yalnız tam aynı köken, yalnız HTTPS, yalnız görünen alanlar, yalnız ana çerçeve;
  form kendiliğinden gönderilmez.

## 1. Nasıl çalışır (sade anlatım)

- **Ana şifre hiçbir yere kaydedilmez.** Teneke ondan, bilerek yavaş çalışan bir
  hesapla (scrypt) bir anahtar türetir. Yavaşlık, şifreyi tahminle kırmaya çalışanı
  her denemede bekletir.
- **Kasa anahtarı:** rastgele üretilmiş, 256 bitlik bir anahtar. Tüm kayıtlar bununla
  şifrelenir (AES-256-GCM: hem gizler hem değiştirilirse fark eder).
- Kasa anahtarı diskte **iki kez kilitli** durur: biri ana şifreden, biri kurtarma
  kodundan türetilen anahtarla. Hangisini bilirsen kasayı o açar.
- **Kasayı açmak:** ana şifreyi girersin → kasa anahtarı yalnız bellekte açılır.
  Kapanınca, kilitlenince ya da Teneke kapanınca bellekten silinir.
- **Ana şifreyi değiştirmek:** kayıtlar yeniden şifrelenmez, yalnız kasa anahtarının
  kilidi değişir (hızlı, risksiz).
- **Kurtarma kodu:** kurulumda bir kez gösterilir (ör. `K7QM-2XRT-9PLA-…`, 128 bit
  rastgele). Kâğıda yazılır. Kullanılınca yeni ana şifre konur ve **yeni** kurtarma
  kodu verilir (eskisi geçersiz olur).
- Her şey Electron'a yerleşik `node:crypto` ile; **yeni paket yok**, kendi
  şifreleme yöntemi icat edilmez, yalnız standart yapı taşları kullanılır.

## 2. Günlük kullanım

- **Kaydetme:** bir siteye giriş yapınca adres çubuğunun altında "Şifre kaydedilsin
  mi? Kaydet / Bu sitede asla". Kasa kilitliyse bile kaydedebilmek için öneri:
  bkz. iyileştirme İ1.
- **Doldurma:** girişli bir sitede adres çubuğunda anahtar simgesi → hesabı seç →
  doldurulur. Kasa kilitliyse önce ana şifre sorulur. **Sayfa açılır açılmaz kendiliğinden
  doldurma yok** (gizli formla şifre çalma saldırısına karşı).
- **Yalnız tam aynı site:** `giris.banka.com.tr` için kaydedilen şifre yalnız oraya
  önerilir; `banka-com-tr.giris.xyz` gibi sahte adrese **asla**. Yalnız HTTPS.
- **Yönetim:** Ayarlar → Şifreler: liste, arama, düzenle, sil, kopyala, göster.

## 3. İyi senaryolar (neye karşı korur)

| Durum                                              | Sonuç                                                                                   |
| -------------------------------------------------- | --------------------------------------------------------------------------------------- |
| Dizüstü çalındı / disk kopyalandı                  | Ana şifre olmadan okunamaz (ana şifre güçlüyse).                                        |
| Teneke kapalıyken kötü yazılım dosyaları kopyaladı | Okunamaz; kırmak için ana şifreyi tahmin etmesi gerekir (yavaş hesap bunu zorlaştırır). |
| Sahte (oltalama) site                              | Adres tutmadığı için şifre önerilmez — kullanıcı farkında olmasa bile.                  |
| Sayfadaki görünmez form                            | Doldurulmaz (yalnız görünen alanlar, yalnız sen isteyince).                             |
| Biri Teneke açıkken bilgisayarına oturdu           | Kasa kilitliyse hiçbir şey göremez; açıksa bkz. kötü senaryo K4 ve İ3.                  |

## 4. Kötü senaryolar (dürüst liste)

- **K1. Ana şifre + kurtarma kodu ikisi de kayıp → şifreler kalıcı olarak gider.**
  Kimse kurtaramaz (ne ben ne Teneke — tasarım gereği). Tek yol kasayı sıfırlamak.
- **K2. Zayıf ana şifre** ("123456", "besiktas1903"): kasa dosyasını ele geçiren biri
  bilgisayarında milyonlarca tahmin dener. Yavaş hesap bunu yavaşlatır ama zayıf şifreyi
  kurtarmaz. → en az uzunluk + güç göstergesi.
- **K3. Kasa açıkken bilgisayarda kötü yazılım:** tuş kaydedici ana şifreyi, bellek okuyucu
  açık şifreleri alabilir. **Hiçbir şifre yöneticisi bundan tam korumaz** (Bitwarden dahil).
  Savunma: bilgisayarın kendisi temiz olmalı.
- **K4. Kasa açıkken başkası bilgisayara oturdu:** siteye giriş yapabilir. → otomatik kilit (İ2),
  "göster"de şifreyi yeniden sorma (İ3).
- **K5. Disk bozuldu / Windows yeniden kuruldu / profil silindi:** kasa dosyası da gider.
  → şifreli yedek dosyası (İ5).
- **K6. Başka bilgisayar:** eşitleme (senkron) yok. → şifreli dışa/içe aktarma (İ5);
  bulut eşitleme ileride ayrı karar.
- **K7. Kurtarma kodu kâğıdını başkası buldu:** kasayı açabilir. Kodu cüzdan/kasa gibi sakla;
  kullanınca yenisi verildiği için eski kâğıt geçersizleşir.
- **K8. Bizim kodumuzda hata:** kendi yazdığımız yönetici Bitwarden kadar yıllarca denenmiş
  değil. Azaltma: yalnız standart yapı taşları, kapsamlı testler (yanlış şifre, bozuk dosya,
  yarıda kesilen kayıt), her parçada güvenlik denetimi, kasa biçiminde sürüm numarası.
- **K9. Panoya kopyalanan şifre** başka programlarca okunabilir ve panoda kalır. → 30 sn sonra
  panoyu temizleme (İ4).
- **K10. Chrome'dan aktarma:** Chrome şifreleri **şifresiz CSV** dosyası olarak verir; dosya
  diskte kalırsa tehlikeli. → aktarım sonrası "bu dosyayı sil" uyarısı.
- **K11. Omuz üstünden bakma:** ana şifre yazılırken görülebilir (her şifrede olduğu gibi).

## 5. İyileştirme önerileri (birlikte seçelim)

- **İ1. Kilitliyken de kaydedebilme:** kasaya bir "yalnız kilitleyen" anahtar (açık anahtar)
  eklenir; yeni şifreler ana şifre sormadan kasaya **eklenebilir** ama **okunamaz**. Girişte
  kesinti olmaz. (Biraz daha karmaşık; önerim: evet.)
- **İ2. Otomatik kilit:** Teneke kapanınca + Windows kilitlenince/uykuya geçince + X dakika
  kullanılmayınca. Seçenekler: 5 / 15 / 60 dk / yalnız kapanınca. (Önerim: 15 dk + Windows
  kilidi.)
- **İ3. "Göster/kopyala" için ana şifreyi yeniden sorma** (kasa açık olsa bile). Önerim: evet.
- **İ4. Panoyu 30 sn sonra temizleme.** Önerim: evet.
- **İ5. Şifreli yedek:** Ayarlar → Şifreler → "Yedek al" — ana şifreyle şifreli tek dosya
  (USB'ye ya da başka diske). Başka bilgisayarda içe aktarılabilir. Önerim: evet.
- **İ6. Güçlü şifre üretici** (kayıt sırasında öneri). Önerim: evet.
- **İ7. Sızıntı denetimi** (Have I Been Pwned, yalnız düğmeyle; şifrenin özetinin ilk 5
  hanesi gider). Karar bekliyor.
- **İ8. Hızlı kilit kısayolu** (ör. Ctrl+Shift+L) ve araç çubuğunda kilit simgesi.
- **İ9. Yanlış ana şifre denemesinde artan bekleme** (5 yanlıştan sonra 30 sn …) — kasa
  dosyası çalınırsa işe yaramaz ama bilgisayar başındakini yavaşlatır.
- **İ10. Ana şifre ipucu** — önerim: **hayır** (ipucu genelde şifreyi ele verir; kurtarma kodu
  yeterli).

## 6. Açık sorular (karar gerekiyor)

1. İ1–İ10'dan hangileri?
2. Yangın düğmesi (🔥) şifrelere dokunsun mu? Önerim: **hayır** (şifreler ayrı, yalnız
   Ayarlar'dan silinir).
3. Gizli pencerede: kayıt yok (kesin); kayıtlı şifreyle **doldurma** olsun mu? Önerim: evet,
   yalnız sen isteyince.
4. Ana şifrenin en az uzunluğu: önerim **12 karakter** (ya da 4+ kelimelik cümle).
5. Kurtarma kodu kaybolunca kasayı sıfırlama: tüm şifreler silinir — iki kez onaylı.

## 7. Uygulama planı (2026-11-17, onay bekliyor)

Her parça ayrı commit, kendi birim + uçtan uca testleriyle; 1–4 güvenlik denetimli.

1. **Kasa çekirdeği** (`src/main/passwords/`, ekran yok): scrypt (ana şifre ve kurtarma kodu
   → anahtar), rastgele kasa anahtarı iki kilitle saklı, AES-256-GCM kayıtlar, kilitliyken
   ekleme için X25519 açık anahtar (kasa açılınca bekleyenler kasa anahtarına taşınır).
   Veritabanı göçü 8 (`vault`, `credentials`). Açıkta duran: site adresi (kilitliyken "bu
   sitede kayıtlı şifre var, sorayım" diyebilmek için — Chrome da böyle); kullanıcı adı ve
   şifre şifreli. Testler: yanlış şifre, bozuk/değiştirilmiş kayıt, kurtarma, şifre değiştirme,
   kilitli ekleme.
2. **Kurulum ve kilit** — Ayarlar → Şifreler: ana şifre oluştur (en az 12, güç göstergesi),
   kurtarma kodunu bir kez göster ("yazdım" onayı), kilit aç, şifre değiştir, kodla kurtar,
   kasayı sıfırla (iki onay). Yanlış denemede artan bekleme. Kilit: Teneke kapanınca +
   Windows kilitlenince/uykuda (`powerMonitor`). Ana şifre yalnız Teneke'nin kendi ekranında
   sorulur, asla sayfanın içinde.
3. **Kaydetme** — mevcut giriş algılayıcının (yangın düğmesi) üstüne: gerçek tık/Enter anında
   ayrık dünyada kullanıcı adı + şifre okunur, sayfa ilerlerse adres çubuğunun altında
   "Şifre kaydedilsin mi? Kaydet / Bu sitede asla" çıkar. Kilitliyken de kaydeder. Aynı
   hesap varsa "güncellensin mi?". Gizli pencerede hiç.
4. **Otomatik doldurma** — sayfa hazır olunca, yalnız tam aynı köken + HTTPS + ana çerçeve +
   görünen alanlar; form gönderilmez. Kasa kilitliyse adres çubuğu altında ana şifre çubuğu
   ("Bu sitede kayıtlı şifren var"). Birden çok hesapta seçim listesi. Klavye kullanılmaz.
5. **Şifreler listesi** — her açılışta ana şifre yeniden sorulur (kasa açık olsa da): arama,
   göster (yalnız tıklanan), düzenle, sil. **Kopyala yok.** Google/Chrome CSV içe aktarma
   (sonra "dosyayı sil" uyarısı).

Dürüst sınırlar: ilk girişte yazılan şifre ve ana şifre tuş kaydediciye karşı korunamaz; kasa
açıkken doldurulmuş alan sayfanın kendi araçlarıyla görülebilir (Windows kilidi bunu daraltır);
bilgisayar virüslüyse hiçbir tarayıcı tam koruyamaz.

## 8. Konuşulan fikirler (2026-11-17) — KONU BEKLEMEDE

Kullanıcı: "bu burada kalsın, biraz daha kafa yoralım" — tasarım **beklemede**, kod yok.

- **Telefon / ayrı cihazla açma** (kullanıcı fikri): ayrı bir uygulamada düğmeye basınca her
  seferinde farklı, kullanıcıya bile gösterilmeyen kodla kasa açılır. Değerlendirme: anahtar
  telefonda durursa güçlü (ezber yok, tuş kaydediciye karşı iyi); ama telefon kaybı = kurtarma
  kodu yine gerekir, telefonla bilgisayarın haberleşmesi (Wi-Fi / Bluetooth / sunucu) ve ayrı
  bir telefon uygulaması gerekir. Hazır standart karşılığı: passkey / güvenlik anahtarı ile
  kasa açma (WebAuthn PRF) — Windows güvenlik penceresinden geçer, Teneke'de çalıştığı
  doğrulanmadı.
- **Aynı bilgisayarda ikinci program ("cryp")** (kullanıcı fikri): Teneke değişken kod gönderir,
  cryp açılınca el sıkışır, girişi yapar, kapanır; cryp başkalarından gizlenir. Değerlendirme:
  cryp'in kod üretmek için bir sırrı diskte tutması gerekir; o sır ya açıktır (diski kopyalayan /
  virüs alır), ya Windows şifrelemesiyle korunur (= "Bu bilgisayarda hatırla" ile aynı güvenlik),
  ya da kullanıcıya bir şey sorar (= ana şifre). Aynı kullanıcıyla çalışan zararlı yazılım cryp'i
  çalıştırabilir ya da taklit edebilir; gizleme kalıcı koruma vermez. Kullanıcı görüşü: bazı
  şeyleri basitleştirip algoritmik olarak karmaşıklaştırmak daha güvenli olabilir — üzerinde
  düşünülecek.
- **Claude'un önerisi (karar değil):** ana şifre + kurtarma kodu + isteğe bağlı "Bu bilgisayarda
  hatırla" kilidi; kasa çekirdeği ayrı, başka uygulamalarda da kullanılabilir modül. İleride
  telefon / güvenlik anahtarı kilidi aynı kasaya eklenebilir (kasa anahtarı birden çok kilitle
  saklandığı için).
- Bir ilke (birlikte düşünürken akılda tutmak için): şifreleme dünyasında güvenlik yöntemin
  **gizliliğinden** değil **anahtarın** gizliliğinden gelmeli (Kerckhoffs ilkesi) — yöntem
  herkesçe bilinse de anahtar bilinmedikçe açılamamalı. Karmaşık ama gizli bir yöntem, biri
  çözünce bütünüyle çöker; bu yüzden standart, denenmiş yapı taşları tercih edilir.
