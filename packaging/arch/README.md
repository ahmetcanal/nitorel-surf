# Arch / Omarchy paketi

`nitorel-surf` paketi, `nitorel` ile aynı imzalı Pacman deposunda yayınlanır:
`https://packages.nitorel.com/arch/x86_64` (R2 bucket `nitorel-packages`), anahtar
Nitorel Release `EE580BE2D108B1D70D12A7C57F626B84181AA3E1`.

| Dosya                           | Görev                                                                  |
| ------------------------------- | ---------------------------------------------------------------------- |
| `PKGBUILD`                      | Derler (`yarn build` + `electron-builder dir`), `/opt/nitorel-surf`'e paketler |
| `nitorel-surf`                  | `/usr/bin` başlatıcısı, `~/.config/nitorel-surf-flags.conf` okur       |
| `nitorel-surf.desktop`          | Uygulama başlatıcı kaydı                                              |
| `nitorel-surf-prefetch.service` | İsteğe bağlı kullanıcı servisi, ilk açılışı hızlandırır                |
| `publish`                       | Temiz checkout, `makepkg --cleanbuild`, sonra `publish-arch`           |
| `publish-arch`                  | `nitorel-qt/bin/publish-arch` kopyası: imzalar, canlı indeksi korur, yükler |

## Yeni sürüm

1. `PKGBUILD` içinde `pkgver` artır (aynı sürümü yeniden yayınlıyorsan `pkgrel`), commit et.
2. Omarchy makinesinde, Release anahtarı GPG'de ve `wrangler login` yapılmışken
   (`cargo-about` kurulu olmalı: `sudo pacman -S cargo-about`; Rust kütüphanelerinin lisans listesini
   üretir, liste üretilemezse derleme durur):

```bash
packaging/arch/publish --dry-run
```

```bash
packaging/arch/publish
```

Betik canlı `nitorel.db` ve `nitorel.files` indekslerinden başlar, imzalarını doğrular,
eski sürümden küçük ya da eşit sürümü reddeder ve `nitorel` dahil diğer paketlerin
indekste kaldığını kontrol eder. İndeks yükleme sırasında değişirse durur: `nitorel` ve
`nitorel-surf` yayınlarını aynı anda çalıştırma.

`publish-arch` değişirse aynı değişikliği `nitorel-qt/bin/publish-arch`'a da yap.
