# nitorel.surf landing

Statik, bağımlılıksız tanıtım sitesi ve yasal/güvenlik/keşif sayfaları (`public/index.html`, `/gizlilik`, `/kullanim-sartlari`, `/cerez-politikasi`, `/guvenlik`, `/lisans`, `/destek`, `404.html`, `robots.txt`, `sitemap.xml`, `llms.txt`, `llms-full.txt`, `security.txt`, `manifest.webmanifest`, `og-image.png` + `fonts/` + `img/`). Derleme yok.

- Tasarım dili dump.nitorel.com ile aynı (koyu tuval, Fraunces/Inter/JetBrains Mono, glass kartlar); Surf rengi gökyüzü mavisi.
- Fontlar nitorel `public/fonts` kopyası, Google Fonts yok.
- Header (yüzen cam kapsül + menü) ve footer Nitorel uygulama standardı: Dump `SiteHeader` ve paylaşılan `NitorelFooter`. Aradaki gövde standart dışı, hareketli bir tanıtım: "Günlük taramayı değiştiriyoruz" hero'su (eski tarayıcı → Surf sürüklenebilir karşılaştırma), kaydırmayla deftere akan sekmeler, sabit boyutlu ve kutusuna ölçeklenen `.fit` sahneleri (Dump, .md kırpıcı, yan panel, kasa senkronu, sekme yönetimi ve koleksiyonlar, Araştırma Masası). `public/nitorel-footer.css` brain-dump `src/nitorel-footer.css` ile birebir aynı; orada değişirse buraya da kopyala.
- "Yolda" listesi plan; bir madde yayına girince "Bugün çalışan" tablosuna taşı ve `docs/NITOREL.md` ile eş tut.
- **Zorunlu çift dil kuralı (TR + EN):** `public/index.html` (`/`) ve `public/en.html` (`/en`) birebir görsel, yapısal ve içerik eşliğinde tutulur. Ana sayfaya eklenen her yeni bölüm, kart, sürüm, SSS veya stil değişikliği aynı PR içinde hem `index.html` hem `en.html` dosyasına eklenmelidir (`site/tests/landing.test.mjs` bunu otomatik doğrular).

Önizleme: `npx serve site/public` veya dosyayı tarayıcıda aç.

Yayın: Worker `nitorel-surf-web` (dosyalar `src/worker.js` içine gömülü; yeni dosya eklersen oraya da ekle), özel alan adı nitorel.surf:

```bash
cd site && npx wrangler deploy
```

## Surf asistanı

`/sor` bağımsız Surf sohbetidir; `/api/surf-assistant` yalnız aynı origin'den
isteğe bağlı, sınırlandırılmış sohbet mesajlarını kabul eder. Nitorel.com, Nito,
hesap veya içerik arama API'sine bağlanmaz.

Yalnız **faturalandırma hesabı bağlanmamış** ayrı bir Google AI Studio Free Tier
projesinde birincil `gemma-4-26b-a4b-it`, ikinci `gemma-4-31b-it` ve kesinti yedeği
`gemini-3.5-flash-lite` / `gemini-3.1-flash-lite` kotalarını doğrula. Ücretli proje kullanma.
Bir model 5xx, zaman aşımı (12 sn) veya ağ hatası verirse Worker aynı istekte sıradaki
ücretsiz yedeği dener; 429 (kota) ve 4xx hatalarında yedeğe geçmez.
Tüm modeller 5xx döndürürse 1,5 saniye bekleyip listeyi bir kez daha dener (zaman aşımında
ikinci tur yapılmaz). 503 sonrası Worker sonraki istekleri bekletmez; yalnız 429 beş dakika bekletir.
Surf Worker'ına (nitorel-surf-web) ayrı anahtarı secret olarak ekle:

```bash
cd site
npx wrangler secret put SURF_GEMMA_KEY
```

`SURF_FREE_TIER_CONFIRMED=true` metin değişkeni `wrangler.jsonc` içindeki `vars`
bloğunda tutulur; Cloudflare panelinden eklenen düz değişkenler her `wrangler deploy`
ile silinir. Değeri yalnız kota ve billing koşulu doğrulandıysa `"true"` bırak. Bu bayrak operatör onayıdır,
billing'i otomatik denetlemez. Yoksa asistan gönderimi kapatır. API anahtarını hiçbir
istemci dosyasına veya repoya koyma. Dakikada beş istek/Worker isolate sınırı ve
upstream 429 bekleme noktası, küresel güvenlik kotası değildir; gerçek sınır Google'ın
ücretsiz proje kotasıdır. API kamuya açık olduğundan kötüye kullanım kotayı tüketebilir.

Yerel doğrulama (gerçek API anahtarı gerekmez):

```bash
node --test app/scripts/test-nito-panel.mjs site/tests/assistant.test.mjs site/tests/landing.test.mjs
cd site && npx wrangler dev
```

Worker yerelde ya da canlıda açıldıktan sonra /sor görüntülenebilir; gerçek Gemma
istekleri için yukarıdaki iki ayrı ayar gerekir. Kullanıcı metinleri uygulama tarafından
kalıcı depolanmaz, Google'a giden veri yalnızca elle yazılan sohbet mesajları ve son
iki soru/yanıt çifti ile kullanıcı açıkça ekleyip gönderirse en çok 12.000 karakter sayfa/seçim metnidir. Bağlam yerelde önizlenir; kullanıcı önceden onay verir. Google ücretsiz API içeriğini
ürün geliştirmede kullanabilir. Bu nedenle özel bilgi gönderilmemelidir.

Surf’ün Köpük maskotu `public/img/surf-chat-mascot.svg` dosyasındadır. Worker SVG'yi
`/sor` belgesine tek örnek olarak yerleştirir; animasyonlar `assistant.css`,
bekleme/düşünme/yanıt durumları `assistant-client.js` üzerinden yönetilir.
Hareket azaltma tercihi etkin olduğunda animasyonlar çalışmaz.
