# Sürüm yayını ve geri alma

Teneke'nin yeni bir sürümünü kullanıcılara ulaştırma ve sorun çıkarsa geri alma
adımları. Bağımlılık ve Electron güncellemelerinin kendisi için
`.claude/skills/electron-guncelleme/SKILL.md` dosyasına bak.

## Nasıl çalışıyor

1. `package.json`'daki sürüm artırılır (ör. `0.1.0` → `0.2.0`) ve `v0.2.0` etiketi GitHub'a gönderilir.
2. GitHub'daki **Release** iş akışı (`.github/workflows/release.yml`) Windows'ta bütün testleri çalıştırır,
   etiketin `package.json` ile aynı olduğunu denetler, kurulum dosyasını derler ve **Releases** sayfasına koyar:
   `Teneke-Setup-0.2.0.exe`, `.blockmap` ve `latest.yml`.
3. Kurulu Teneke'ler `latest.yml`'yi açılıştan 30 sn sonra ve 4 saatte bir okur, yeni sürümü sessizce indirir,
   SHA-512 ile doğrular, araç çubuğunda **"Güncelleme hazır"** gösterir ve tarayıcı kapanınca kurar.

## Yeni sürüm yayınlamak (Claude yapar, kullanıcı onaylar)

```bash
git checkout main && git pull
git tag pre-release-0.2.0          # geri dönüş noktası
npm version 0.2.0 --no-git-tag-version
git commit -am "chore: release 0.2.0"
git tag v0.2.0
git push origin main v0.2.0
gh run watch                       # Release iş akışı bitene kadar izle
```

Sürüm numarası: hata düzeltmesi → son hane (`0.2.1`), yeni özellik → orta hane (`0.3.0`).

## Bir sürüm sorunlu çıkarsa (geri alma)

Otomatik güncelleme **eski sürüme inmez** (`allowDowngrade: false`). Bu yüzden geri almak için eski kod
**daha yüksek bir numarayla** yeniden yayınlanır:

1. Sorunlu sürüm GitHub'da hemen "Pre-release" yapılır ya da silinir, böylece yeni kurulumlara gitmez:
   `gh release edit v0.2.0 --prerelease`
2. Son sağlam koda dönülür: `git revert <sorunlu commit'ler>` (geçmiş silinmez).
3. Daha yüksek numarayla yayınlanır (`0.2.1`): kullanıcıların tarayıcıları bir sonraki denetimde ona geçer.
4. Sorun `SUREC.md` → "Bilinen Sorunlar"a yazılır.

## Bilinen sınırlar

- Kurulum dosyası ve güncellemeler **imzasız** (kullanıcı kararı 2026-11-15): ilk kurulumda Windows SmartScreen
  uyarı verir; güncellemenin yayıncısı imzayla doğrulanamaz, yalnız dosyanın bozulmadığı (SHA-512) denetlenir.
  GitHub hesabının güvenliği bu yüzden önemli: **iki adımlı doğrulama açık olmalı.**
- Kademeli dağıtım (önce kullanıcıların bir kısmına) mümkün: `latest.yml`'ye `stagingPercentage: 20` eklenir.
