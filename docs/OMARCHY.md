# Nitorel Surf: Omarchy (Arch + Hyprland) kurulumu

Nitorel Surf, Nitorel ile entegre PKM tarayıcısıdır. Önerilen yol imzalı Pacman
paketidir; kaynaktan kurulum geliştirme içindir.

## İmzalı paket (önerilen)

```bash
curl -fsSL https://nitorel.com/linux/install.sh | sh -s nitorel-surf
```

| Adım        | Ne yapar                                                                                                  |
| ----------- | --------------------------------------------------------------------------------------------------------- |
| Anahtar     | Nitorel Release anahtarını (`EE580BE2D108B1D70D12A7C57F626B84181AA3E1`) `pacman-key` ile ekler ve imzalar |
| Depo        | `/etc/pacman.conf` içine `[nitorel]` (`SigLevel = Required TrustedOnly`) ekler                            |
| Paket       | `sudo pacman -S nitorel-surf`: `/opt/nitorel-surf`, `/usr/bin/nitorel-surf`, `.desktop` + ikon            |
| Güncelleme  | `sudo pacman -Syu` veya `omarchy update`                                                                  |

Elle: anahtar ve depo satırları nitorel.com/originals#linux sayfasında, sonra `sudo pacman -Syu nitorel-surf`.
Kaynaktan kurduysan önce `./scripts/omarchy/uninstall.sh` çalıştır: `~/.local/bin/nitorel-surf` paketi gölgeler.
Hızlı ilk açılış: `systemctl --user enable --now nitorel-surf-prefetch.service`.

Yayınlama (bakımcı): [packaging/arch/README.md](../packaging/arch/README.md).

## Kaynaktan kurulum

```bash
git clone https://github.com/ahmetcanal/nitorel-surf.git ~/src/nitorel-surf
cd ~/src/nitorel-surf
./scripts/omarchy/install.sh
```

| Adım       | Ne yapar                                                                                                                             |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| Bağımlılık | `base-devel git pkgconf openssl clang libnotify yarn rustup` eksikse `pacman` ile kurar; Node >= 22.18 ister (`mise use -g node@22`) |
| Derleme    | `yarn install` → `yarn build` (Rust backend + Electron) → `electron-builder --linux dir`                                             |
| Kurulum    | `~/.local/share/nitorel-surf/` uygulama, `~/.local/bin/nitorel-surf` başlatıcı, `.desktop` + ikon                                    |

Başlat: `Super + Space` → "Nitorel Surf".

| Seçenek         | Anlamı                                          |
| --------------- | ----------------------------------------------- |
| `--no-build`    | Son build'i yeniden kurar                       |
| `--default`     | Varsayılan tarayıcı yapar (`xdg-settings`)      |
| `--no-prefetch` | Oturum açılışındaki ön-yükleme servisini kurmaz |

İlk açılış hızı: kurulum `nitorel-surf-prefetch.service` (systemd kullanıcı servisi) ekler. Oturum açıldıktan 10 sn sonra, en düşük disk/CPU önceliğiyle uygulama dosyalarını ve profili belleğe okur. Böylece yeniden başlatma sonrası ilk açılış diskten okumayı beklemez. Başlatıcı, uygulama açıldıktan 20 sn sonra yüklediği sistem dosyalarını (ekran kartı sürücüsü, GTK, fontlar) `~/.cache/nitorel-surf/prefetch.list` dosyasına kaydeder; servis sonraki oturumlarda bunları da okur. Durum: `systemctl --user status nitorel-surf-prefetch`.

Güncelleme: `git pull && ./scripts/omarchy/install.sh`.
Kaldırma: `./scripts/omarchy/uninstall.sh` (tarama verisi `~/.config/` altında kalır).

## Wayland bayrakları

`~/.config/nitorel-surf-flags.conf` her açılışta okunur, script üzerine yazmaz.

| Bayrak                                                   | Neden                                     |
| -------------------------------------------------------- | ----------------------------------------- |
| `--ozone-platform-hint=auto`                             | Wayland'de yerel çalışır (XWayland değil) |
| `--enable-features=WaylandWindowDecorations`             | Hyprland dışı ortamlarda pencere kenarı   |
| `--enable-wayland-ime`, `--wayland-text-input-version=3` | fcitx5 ile Türkçe/IME girişi              |

Sorun olursa satırı `#` ile kapat ve uygulamayı yeniden aç.

## Alt süreç hatalarını inceleme

Kullanım sırasında `Network Service` veya `Audio Service` için `killed` / `15`
görülmesi, sürecin sonlandırıldığını bildirir; tek başına sinyali kimin gönderdiğini
göstermez. Bu olaylar normal kullanımda hata olarak görünür kalır. Aynı anda gelen
hatalar tek açık pencereyle bildirilir; uygulama kapanırken yeni pencere açılmaz.

Her anormal alt süreç çıkışı, Electron'un uygulama günlükleri dizinindeki
`child-process-exits.jsonl` dosyasına kaydedilir. Tam yol hata penceresinde görünür.
Dosya 512 KiB sınırında döndürülür; bir önceki dosya `.1` olarak tutulur. Kayıtlar
zaman, uygulama/Electron/Chromium sürümü, servis adı, çıkış nedeni ve kodunu içerir;
sayfa adresleri ve kullanıcı içeriği kaydedilmez. Disk yazılamıyorsa kayıt hatası
konsola bildirilir; hata penceresinin gösterilmesi engellenmez.

Tekrarlayan bir hatada bu dosyadaki olay zamanını sistem günlüğüyle karşılaştırın.
Bu kayıtlar kök neden teşhisi içindir; süreçleri sonlandıran etkenin düzeldiğini
göstermez. Uygulama açıkken ağ veya ses çalışmıyorsa çalışmanızı kaydedip uygulamayı
yeniden başlatın.

Regresyon kontrolü: `node --test app/scripts/test-child-process-errors.mjs`.

## Nitorel entegrasyonu

Bkz. [NITOREL.md](NITOREL.md).

## Proxy

Linux'ta Chromium sistem proxy'sini (`http_proxy`, `all_proxy`, gsettings) kullanır; ölü bir
proxy her sayfada `PROXY_CONNECTION_FAILED (-130)` verir. Nitorel Surf bu yüzden varsayılan
olarak **doğrudan** bağlanır.

| İstiyorsan               | Yap                                                              |
| ------------------------ | ---------------------------------------------------------------- |
| Sistem proxy'sini kullan | `--use-system-proxy` bayrağı ya da `NITOREL_SURF_SYSTEM_PROXY=1` |
| Belirli proxy            | flags dosyasına `--proxy-server=host:port`                       |

## Sorun giderme: çubukta eski ikon

Omarchy'nin alt çubuğu Waybar değil, `quickshell` kabuğudur (`/usr/share/omarchy/shell`) ve
uygulama ikonlarını bellekte tutar. İkon güncellendikten sonra kabuğu yeniden başlat:

```bash
pkill -x quickshell; sleep 1; pgrep -x quickshell >/dev/null || (setsid /usr/share/omarchy/bin/omarchy-launch-shell >/dev/null 2>&1 &)
```

## Measuring speed

Close Nitorel Surf, then:

```bash
scripts/omarchy/bench.sh
```

It opens a few sites in the full app and in a bare Electron window (same engine and
logins, none of the app's layers) and prints load time, time from launch and memory for
each. Pass your own URLs as arguments to test other sites. For a single page:

| Variable                    | Effect                                                                                           |
| --------------------------- | ------------------------------------------------------------------------------------------------ |
| `NITOREL_SURF_PERF_LOG=1`   | Print startup timings (`[perf] startup …`), page events, load times and slow or pending requests |
| `NITOREL_SURF_BARE=<url>`   | Open `<url>` in a bare window and print its load time                                            |
| `NITOREL_SURF_NO_PRELOAD=1` | Load web pages without the page preload script                                                   |
