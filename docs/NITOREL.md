# Nitorel entegrasyonu

Surf'te okuduğunu tek tuşla Nitorel hesabına gönderir.

## Ortak giriş

Sağ üstteki **Nitorel ile giriş** düğmesi (ya da `Nitorel` menüsü → "Nitorel ile giriş yap").

1. Surf içinde küçük bir pencerede auth.nitorel.com açılır. nitorel.com'da zaten oturum varsa
   yalnız onay ekranı gelir; yoksa Google ya da e-posta koduyla giriş yapılır.
2. Onaydan sonra sağ üstte avatar (baş harfler) ve senkron rozeti görünür.
3. Aynı pencere `.nitorel.com` çerezini de yazar: Dump/Marks gönderimi ayrı giriş istemez.
4. Avatar menüsü: şimdi senkronla, Profil, çıkış.

| Parça           | Nerede                                 | Not                                                                                                          |
| --------------- | -------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| OAuth istemcisi | `app/src/main/nitorelAccount.ts`       | Better Auth `mcp` eklentisi, PKCE, `prompt=consent`, kapsam `openid profile email offline_access sync:vault` |
| Yönlendirme     | `http://127.0.0.1:47824/surf-callback` | Port açılmaz: giriş penceresi yönlendirmeyi yakalar. Sunucu tam eşleşme ister, değiştirme                    |
| Token           | `userData/nitorel-account.bin`         | `safeStorage` ile şifreli (yoksa 0600 dosya). Erişim 1 sa, yenileme 30 gün. Arayüze hiç gitmez               |

## Not senkronu (ücretsiz hesapla)

Surf notları Nitorel kasasına Markdown olarak gider: `Surf/<defter>/<not>.md`, defteri olmayan
notlar `Surf/Taslaklar/`. Nitorel web ve Linux uygulamasında `Surf` klasörü olarak görünür.

- Açılıştan 15 sn sonra, sonra 5 dakikada bir; rozet ya da menüden elle.
- Yazmalar ETag'li (`If-Match` / `If-None-Match: *`): başka cihazdaki değişiklik ezilmez.
- Kasa vekili (`nitorelSync` IPC) yalnız ana pencereden ve yalnız `Surf/` altındaki `.md` dosyalarına izin verir.
- Motor: `app/src/renderer/Core/nitorel/nitorelSync.svelte.ts`. Durum `localStorage` `nitorel-sync-v1`, hesaba bağlı.

| Durum                               | Ne olur                                                                              |
| ----------------------------------- | ------------------------------------------------------------------------------------ |
| Yalnız Surf'te değişti              | Kasaya yazılır                                                                       |
| Yalnız kasada değişti               | Surf notuna alınır                                                                   |
| İkisinde de değişti                 | Surf metni `… (çakışma Surf <tarih>).md` olarak kasaya, kasa metni Surf'e. Kayıp yok |
| Kasada silindi, Surf'te değişmedi   | Not Surf'te kalır, bağı kopar, tekrar yüklenmez                                      |
| Surf'te silindi, kasada değişmedi   | Kasadan silinir                                                                      |
| Kasada yeni dosya (`Surf/` altında) | Surf'te not olur, klasör adındaki deftere girer                                      |
| Sunucu 402 döner (eski sunucu)      | Rozet "Senkron kapalı", tıklayınca yeniden dener                                     |

Sınırlar: not başına 2 MB (aşan notlar atlanır ve uyarı gösterir); resim gömmeleri Markdown'a çevrilen kadarıyla gider; sekme,
geçmiş, yer imi ve şifre senkronu yok. Defterlerdeki desteklenen web kaynakları, YouTube videoları ve PDF/belge kaynakları ayrıca tek yönlü (Surf → kasa) Markdown olarak dışa aktarılır; video transkripti yalnız erişilebildiğinde eklenir, ikili PDF dosyalarının kendisi yerelde kalırken metin/meta veri kaydı kasaya yazılır.

## Surf’e sor

Tarayıcı araç çubuğundaki **Sor** düğmesi, Surf'ün kendi asistanını
`https://nitorel.surf/sor` adresinde mevcut sağ panelde açar veya gizler.
Araştırma Masası özelleştirmesinden düğme kapatılabilir. Asistan yalnız sağ panelde açılır;
yenileme ve gizleme kontrolleri korunur, sekmeye taşıma veya yeni sekmede açma seçenekleri gösterilmez.

Asistan Nitorel.com'daki Nito, Nitorel arama dizini, hesap veya kişisel veri hizmetlerine
bağlı değildir. Surf'e özel ücretsiz Gemma 4 sohbeti (servis kesintisinde yedek ücretsiz
Gemini Flash-Lite modelleriyle), kendi Worker'ında ve ayrı bir Google
projesinde çalışır. Yalnızca kullanıcının gönderdiği mesaj ve sohbetin son iki soru/yanıt
çifti iletilir. Sağ paneldeki **Açık sekmeyi oku** ve **Seçili metin** düğmeleri, aktif web sayfasının okunabilir metnini veya seçili metni en çok 12.000 karakter olarak yerelde önizlemeye ekler. Sayfaya yönelik bir soru ek olmadan gönderilmeye çalışıldığında yerel bağlam önerisi gösterilir; kullanıcı isterse bağlamsız devam edebilir. Yalnız Gönder ile ve açık onay sonrası seçilen bağlam iletilir. Sekme URL'si, çerezler, dosya, hesap ve geçmiş aktarılmaz; sayfa metni otomatik olarak gönderilmez.
Sohbet sayfa belleğinde kalır; yeni sohbet ve sayfa yenileme temizler. Google ücretsiz API
girdi/çıktılarını ürün geliştirmede kullanabilir. Ücretli modele dönüş yoktur;
kota veya servis hatasında kullanıcı bilgilendirilir. API anahtarı yalnız Worker'dadır.
Yayın yapılandırması ve yerel testler: [site/README.md](../site/README.md).

## Görünüm

`app/src/renderer/assets/nitorel-theme.css`: kâğıt zemin, mürekkep çerçeve, şeftali vurgu,
Nitorel imleci (yalnız Surf arayüzünde, web sayfalarında değil). Core ve Resource renderer'ları
`<html data-nitorel>` koyar; öznitelik kaldırılırsa Surf'ün eski görünümü döner. Yeni sekmede
selamlama ve Dump / Marks / Day kısa yolları (`Resource/components/NitorelStrip.svelte`).
Sağdaki panelde en fazla üç sabit Dump listesi ve açık yer imi klasörü birer sekmedir
(`Resource/components/ResearchDeskLibrary.svelte`, `PinnedDumpList.svelte`).

Testler: `node --test app/scripts/test-nitorel-sync.mjs`.

## Marks'a ekle (web kırpıcı, .md)

defuddle.md mantığı: sayfanın ana içeriği bulunur, menü/reklam/yorum atılır, Markdown'a çevrilir.
Eklenti gibi çalışır: Defuddle sayfanın içinde, **izole dünyada** koşar (sayfanın kendi
betikleri onu görmez), ağa hiçbir şey göndermez.

Nereden: üst çubuktaki **Marks'a ekle** düğmesi · avatar menüsü · sağ tık "Sayfayı Marks'a ekle
(.md)" · `Ctrl+Shift+M`. Sonuç düğmede (✓/✗, üzerine gelince ayrıntı) ve masaüstü bildiriminde.

| Hedef (Ayarlar → Nitorel'den aç/kapat) | Nereye                                                       | Koşul                                                                          |
| -------------------------------------- | ------------------------------------------------------------ | ------------------------------------------------------------------------------ |
| Nitorel kasası                         | `Marks/<başlık>.md`                                          | Surf'te ücretsiz Nitorel girişi. Ana süreç yazar; renderer'lar bu yolu göremez |
| Bilgisayar                             | `Belgeler/Nitorel Surf/Marks/<başlık>.md` (değiştirilebilir) | Yok                                                                            |
| Marks gelen kutusu                     | yer imi: URL + başlık + kısa özet + `.md` adı                | nitorel.com çerezi                                                             |

- Dosya biçimi: YAML özellikler (`title`, `source`, `author`, `published`, `created`,
  `description`, `site`, `image`, `tags`), `# Başlık`, içerik. Obsidian Web Clipper ile uyumlu.
- Hiçbir şey ezilmez: aynı ad varsa `Başlık (2).md` (yerelde `wx`, kasada `If-None-Match: *`).
- Sayfa okunamazsa (PDF görüntüleyici, boş sayfa) yalnız bağlantı ve başlık kaydedilir.
- Ayarlar: `userData/nitorel-clipper.json`.

| Parça                                  | Dosya                                                         |
| -------------------------------------- | ------------------------------------------------------------- |
| Çıkarma + kayıt                        | `app/src/main/nitorelClipper.ts`                              |
| Markdown biçimi (saf, testli)          | `app/src/main/nitorelClipFormat.ts`                           |
| Defuddle 0.19.13 tarayıcı paketi (MIT) | `app/src/main/vendor/defuddle.full.js`                        |
| Düğme + menü                           | `app/src/renderer/Core/nitorel/NitorelAccountButton.svelte`   |
| Ayarlar → Nitorel                      | `app/src/renderer/Settings/components/NitorelSettings.svelte` |

Testler: `node --test app/scripts/test-nitorel-clip.mjs`.

## Ayarlar penceresi

Nitorel görünümünde (kâğıt zemin, mürekkep çerçeveli sekmeler, nitorel.com/profil → Hesap'taki
kart düzeni). İlk sekme **Nitorel**: hesap, Marks'a ekle hedefleri, yerel klasör, Markdown
biçimi (özellikler, etiketler, canlı önizleme), kısayollar. Avatar menüsünde "Nitorel ayarları".

## Dump / Marks köprüsü (çerez)

## Komutlar

| Kısayol        | Sağ tık menüsü                    | Hedef                                                      |
| -------------- | --------------------------------- | ---------------------------------------------------------- |
| `Ctrl+Shift+M` | Sayfayı Marks'a ekle (.md)        | Kırpıcı: kasa + bilgisayar `.md`, Marks yer imi (yukarıda) |
|                | Bağlantıyı Nitorel Marks'a kaydet | Marks gelen kutusu (link + link metni)                     |
| `Ctrl+Shift+D` | Seçimi Nitorel Dump'a gönder      | Dump gelen kutusu (alıntı + "Kaynak: başlık · URL")        |
|                | Akademik kaynak ara (Marks)       | Marks Araştırma > Keşfet, seçim forma yazılı (aramaz)      |
| `Ctrl+Shift+N` |                                   | nitorel.com/profil'i yeni sekmede açar                     |

Sonuç masaüstü bildirimi olarak gelir (Omarchy'de mako). Oturum yoksa Profil sekmesi açılır.

## Nasıl çalışır

`app/src/main/nitorelBridge.ts`:

- Nitorel'in capture API'leri (`dump.nitorel.com/api/dump/capture`,
  `marks.nitorel.com/api/marks/capture`) yalnız `https://nitorel.com` kökenini kabul eder.
- Köprü, sekmelerle aynı oturumda (`persist:horizon`) gizli bir pencerede
  `nitorel.com/robots.txt` açar ve isteği oradan `credentials: 'include'` ile atar.
- Hesap kimliği `auth.nitorel.com/api/auth/get-session` ile okunur ve `?account=` olarak gider.
- Dump notları her gönderimde yeni `operation_id` (`surf-<uuid>`) taşır.

## Sınırlar ve çevrimdışı kuyruk

- **Çevrimdışı yakalama kuyruğu:** Ağ kesintisi veya geçici sunucu hatası (`http_0`, `502/503/504`, `429`) durumunda Dump, Marks ve Day gönderimleri `userData/nitorel-capture-queue.json` (0600, en fazla 200 öğe) içine kaydedilir ve `operation_id` korunarak uygulama açılışında, 60 sn aralıkla ve ilk başarılı gönderimde otomatik olarak iletilir. Oturum kapalıysa (`401`/`signed-out`) kuyruk beklemede kalır.
- Metin üst sınırı 2000 karakter (Nitorel ile aynı).
- Marks'a kaynaklı alıntı gönderirken yorum ve koleksiyon hedefi kullanılabilir; koleksiyon ataması başarısız olursa gelen kutusuna düşebilir. Bu özellik geçerli oturum ve Marks servisinin desteğine bağlıdır.
- Surf'ün yerel sekme koleksiyonları ile Marks koleksiyonları farklı veri alanlarıdır; otomatik eşitleme varsayılmamalıdır.
- Araştırma Masası'ndan arama, bağlantı ve metin yakalama; Dump, Marks, Day ve haftalık ajandaya yan panelden erişim ana dalda yer alır. Kurulu paket sürümü ana daldan geride olabilir.
