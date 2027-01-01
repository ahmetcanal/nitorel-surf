# Nitorel Surf — Passkey / WebAuthn Destek Değerlendirmesi

**Tarih:** 2026-12-30 _(ilk değerlendirme: 2026-12-18)_  
**Kapsam:** Donanım/platform değerlendirmesi ve `select-webauthn-account` çoklu hesap seçici desteği.  
**Referans sürümler:**

- **Mevcut `main` tabanı:** `Electron 45.8.3` / `Chromium 156.0.8078.159` (aşağıdaki ölçümler `Electron 42.11.16` ile yapıldı; 45 ile tekrarlanmadı)
- **Paket 3 yükseltme hedefi:** `Electron 46` (2026-12-30 canlı kontrol: `46.0.0-beta.8` / `latest: 45.8.3`; kararlı GA hâlâ yayımlanmadı — bkz. [docs/CHROMIUM_STORE_EVALUATION.md](./CHROMIUM_STORE_EVALUATION.md))

> **Doğrulama ilkesi:** Resmî belge incelemesi hiçbir zaman cihaz testi olarak sunulmamıştır. Fiziksel FIDO2 güvenlik anahtarı veya Windows Hello donanımı bulunmayan tüm testler açıkça **BLOCKED** olarak işaretlenmiştir.

---

## 1. Özet Durum Matrisi

| Akış / Platform                                                                    | Electron 42 (`42.11.16` / Cr `148`)                                                                                                       | Electron 46 hedefi (`Cr 160`)                                                     | Durum                                               | Kanıt Türü                                                        |
| ---------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- | --------------------------------------------------- | ----------------------------------------------------------------- |
| Linux (Omarchy) — `window.PublicKeyCredential` API & `webauthn.io` çağrısı         | API var, `uvpaa: false`, kayıt çağrısı UI göstermeden beklemede kalıyor                                                                   | Kararlı GA bekleniyor; Electron Linux WebAuthn UI eksikliği mimari olarak sürüyor | **PARTIAL / FAIL (UI yok)**                         | Canlı izole profil testi (E42) + resmî doküman (E46)              |
| Linux (Omarchy) — Fiziksel FIDO2 USB güvenlik anahtarı ile kayıt/giriş             | Test edilemedi (bağlı FIDO2 donanımı yok)                                                                                                 | Test edilemedi (kararlı GA ve FIDO2 donanımı yok)                                 | **BLOCKED**                                         | Donanım envanteri (`/dev/hidraw*`)                                |
| Windows 10/11 x64 — Windows Hello & FIDO2 (`webauthn.dll`)                         | Cihazda test edilemedi (Windows ortamı yok)                                                                                               | Cihazda test edilemedi (Windows ortamı ve kararlı GA yok)                         | **BLOCKED**                                         | Yalnız resmî belge incelemesi (cihaz testi değil)                 |
| Surf kod tabanında çoklu keşfedilebilir passkey seçimi (`select-webauthn-account`) | `webAuthnAccountSelector.ts` + `permissionHandler.ts` ile tüm normal, izole çalışma alanı ve gizli oturumlarda yerel seçici diyalog bağlı | Aynı (Electron 46 GA sonrası da korunur)                                          | **Uygulandı (birim testli; donanım testi BLOCKED)** | Kod incelemesi + `app/scripts/test-webauthn-account-selector.mjs` |

---

## 2. Canlı İzole Test Sonuçları — Omarchy / Arch Linux (Electron 42.11.16)

**Test ortamı:**

- İşletim sistemi: `Omarchy` (`Linux 7.3.6-17-omarchy x86_64`, native Wayland)
- Çalışma zamanı: `Electron 42.11.16`, `Chromium 148.0.7778.280`, `Node 24.19.0`
- Profil: Geçici izole `userData` dizini (kişisel hesap, çerez veya mevcut Surf profili kullanılmadı)
- Donanım envanteri: `/dev/hidraw0`–`/dev/hidraw12` tarandı; tümü fare/dokunmatik yüzey (`Razer Pro Click V2`, `Razer DSV2 Pro`, `ELAN0412`). Bağlı fiziksel FIDO2 güvenlik anahtarı yok. Sistemde `fido2-token` kurulu değil; ancak Arch/Omarchy standart `systemd` kuralı `/usr/lib/udev/rules.d/60-fido-id.rules` mevcut.

### `https://webauthn.io/` üzerinde ölçülen davranış

- **Çalışanlar:**

  - `window.isSecureContext === true` ve `typeof window.PublicKeyCredential === 'function'`.
  - `PublicKeyCredential.getClientCapabilities()` çalıştı ve Chromium 148 yetenek haritasını döndürdü (`conditionalCreate: true`, `conditionalGet: true`, `hybridTransport: true`, `extension:prf: true`, `userVerifyingPlatformAuthenticator: false`).
  - `PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable()` beklendiği gibi `false` döndü (Linux'ta Windows Hello / Touch ID benzeri yerleşik platform doğrulayıcı yok).
  - Sentetik kullanıcı adı (`nitorel-isolated-probe-t924tv`) ile `Register` tetiklendiğinde sayfa `navigator.credentials.create()` çağrısını başarıyla başlattı.

- **Çalışmayanlar:**
  - `navigator.credentials.create()` çağrısı sonrasında **hiçbir kullanıcı arayüzü açılmadı** (ne güvenlik anahtarına dokunma istemi, ne PIN kutusu, ne de telefon/caBLE QR kodu).
  - Çağrı 8 saniye boyunca `pending` durumunda kaldı; paralel ikinci bir `navigator.credentials.create()` çağrısı `OperationError: A request is already pending.` ile reddedildi.
  - `PublicKeyCredential.isConditionalMediationAvailable()` Chromium tarafından `true` raporlansa da Electron içinde tarayıcı düzeyi passkey otomatik doldurma arayüzü bulunmadığı için koşullu (autofill) passkey seçimi son kullanıcıya sunulamıyor.
  - **Kayıt ve giriş uçtan uca doğrulanamadı (BLOCKED):** Fiziksel FIDO2 USB anahtarı olmadan Linux'ta donanım tabanlı WebAuthn akışı tamamlanamıyor.

---

## 3. Resmî Belge İncelemesi (Cihaz Testi Yerine Geçmez)

### 3.1. Windows 10/11 x64 — Windows Hello ve FIDO2 (`webauthn.dll`)

> **Durum: BLOCKED (cihaz testi yapılmadı).** Bu ortamda Windows 10/11 makinesi veya Windows Hello donanımı bulunmadığı için aşağıdaki bilgiler yalnızca resmî Microsoft ve Chromium/Electron belgelerine dayanır.

- **Mekanizma:** Windows 10 (1903+) ve Windows 11 üzerinde yerel WebAuthn API'si `webauthn.h` / `webauthn.dll` (`WebAuthNAuthenticatorMakeCredential`, `WebAuthNAuthenticatorGetAssertion`) üzerinden sunulur (Microsoft Learn — _Win32 WebAuthN API_).
- **Chromium entegrasyonu:** Chromium `//device/fido`, Windows'ta istekleri işletim sisteminin `webauthn.dll` katmanına devreder. Bu sayede **Windows Hello** (PIN, parmak izi, yüz tanıma) ve USB/NFC/BLE FIDO2 güvenlik anahtarları için tarayıcıdan bağımsız **yerel Windows iletişim kutusu** açılır.
- **Üçüncü parti passkey eklentileri:** Güncel Windows 11 sürümlerinde `webauthnplugin.h` ile üçüncü parti parola/passkey yöneticileri sistem düzeyinde platform doğrulayıcı olarak kayıt olabilir.
- **Bilinen dikkat noktaları:** Bazı gömülü oturum akışlarında veya eski/hatalı RP yüklerinde (`allowCredentials` biçimi, pencere odağı/sahibi `HWND`) Windows iletişim kutusu arka planda kalabilir veya zaman aşımına uğrayabilir. Bu nedenle gerçek Windows 10/11 x64 paketinde `webauthn.io` üzerinde canlı kayıt + giriş testi **zorunludur**.

### 3.2. Linux — FIDO2 Güvenlik Anahtarları ve Platform Passkey Eksikliği

- **Doğrudan HID erişimi (`//device/fido`):** Linux'ta Chromium, FIDO2 güvenlik anahtarlarıyla `/dev/hidraw*` düğümleri üzerinden doğrudan konuşur. Normal kullanıcı oturumunun bu düğümlere erişebilmesi için `udev` kuralları gerekir (`60-fido-id.rules` + `TAG+="uaccess"` — Omarchy'de mevcut).
- **Electron UI boşluğu (`electron/electron#24573`):** Google Chrome, Linux'ta kendi yerleşik modal WebAuthn arayüzünü (PIN girişi, birden çok hesap seçimi, hibrit/caBLE telefon QR eşleştirme) çizer. Electron bu Chrome UI katmanını içermez; dolayısıyla:
  - PIN gerektirmeyen basit bir U2F/FIDO2 dokunuşu dışında (ör. PIN sorma, telefonla QR eşleştirme, yerleşik platform passkey) kullanıcıya arayüz gösterilemez ve çağrı sessizce bekler.
  - Sandbox'lı paketlerde (Flatpak/Snap) ek olarak `hidraw` / `libfido2` erişimi de engellenebilir (Arch/Omarchy Pacman paketinde bu ek sandbox katmanı yoktur, ancak UI eksikliği aynıdır).
- **Çoklu keşfedilebilir kimlik (discoverable credentials):** Electron'un resmî `electron.d.ts` tanımına göre `session.on('select-webauthn-account', ...)` olayı, bir dolaşımlı (roaming) FIDO2 anahtarı aynı site için birden fazla keşfedilebilir passkey döndürdüğünde tetiklenir. Surf bu olayı `app/src/main/webAuthnAccountSelector.ts` (`attachWebAuthnAccountSelector`, `permissionHandler.ts` üzerinden) ile dinleyip yerel hesap seçici iletişim kutusu sunar; kullanıcı vazgeçerse `null` döndürerek temiz iptal eder. Fiziksel FIDO2 anahtarı veya Windows Hello cihaz testi donanım eksikliği nedeniyle hâlâ **BLOCKED** durumundadır.

---

## 4. Electron 42 (`42.11.16`) vs Paket 3 Hedefi (`Electron 46` / `Chromium 160`)

| Özellik / Değişiklik                    | Electron 42 (`42.11.16` / Cr `148`)                                 | Electron 46 (`46.0.0-beta.6` / Cr `160`)                                                                                          | Surf (Linux + Windows) Etkisi                                                                                                    |
| --------------------------------------- | ------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `app.configureWebAuthn(...)`            | Var (`@platform darwin` — yalnızca macOS Touch ID / Secure Enclave) | Electron 45+ ile `platformPasskeys` ve `select-webauthn-authenticator` eklendi (**yine yalnızca macOS `AuthenticationServices`**) | **Etki yok** (macOS kapsam dışı; Linux ve Windows'a yeni platform API'si getirmez)                                               |
| `session.on('select-webauthn-account')` | Var (`electron.d.ts` satır 12662)                                   | Var                                                                                                                               | Her iki sürümde de çoklu keşfedilebilir FIDO2 passkey seçimi için Surf'ün kendi dinleyicisini/seçici diyaloğunu eklemesi gerekir |
| Windows `webauthn.dll`                  | Chromium 148 entegrasyonu                                           | Chromium 160 entegrasyonu (güncel WebAuthn Level 3 / Windows passkey plugin iyileştirmeleri)                                      | İkisi de yerel Windows iletişim kutusuna dayanır; ikisinde de gerçek Windows cihaz testi gerekir (**BLOCKED**)                   |
| Linux WebAuthn modal UI / caBLE QR      | Yok (`pending` takılması gözlemlendi)                               | Yok (Electron hâlâ Chrome'un Linux WebAuthn UI'sini paketlemiyor)                                                                 | Electron 46'ya geçiş tek başına Linux'ta passkey deneyimini çözmez                                                               |

---

## 5. Önerilen Yol Haritası

1. **Dürüst ürün iletişimi (hemen):** Windows Hello ve Linux FIDO2 gerçek donanımla doğrulanana kadar landing veya sürüm notlarında "tam passkey desteği" iddiası yapılmamalı.
2. **Windows 11 gerçek donanım doğrulaması (Windows test makinesine erişim sağlandığında):**
   - Hem mevcut `Electron 42.11.16` hem de kararlı `Electron 46` GA derlemesi üzerinde, izole test profilinde `https://webauthn.io/` ile:
     - Windows Hello (PIN/biyometrik) kayıt + giriş,
     - Fiziksel USB FIDO2 güvenlik anahtarı kayıt + giriş,
     - Çalışma alanı izolasyonu (Workspace A'da oluşturulan passkey'in oturum sızdırmaması ve pencere odak/modal davranışı) doğrulanmalı.
3. **Linux fiziksel FIDO2 doğrulaması + `select-webauthn-account` desteği (ayrı geliştirme işi):**
   - Gerçek bir FIDO2 USB anahtarı (ör. YubiKey / SoloKey) ile Omarchy'de `webauthn.io` üzerinde PIN'siz ve PIN'li akışların davranışını ölç.
   - Ana oturum ve çalışma alanı oturumlarına (`persist:horizon`, `persist:nitorel-workspace-*`) `session.on('select-webauthn-account')` dinleyicisi ve basit bir hesap seçici iletişim kutusu ekleyerek çoklu keşfedilebilir kimliklerin `NotAllowedError` ile iptal olmasını önle.
   - Linux'ta yerleşik platform passkey desteği için sistem düzeyi `xdg-desktop-portal` / `credentialsd` + Electron üst akış (upstream) desteğini izle; tarayıcı içinde gayriresmî veya güvensiz passkey taklidi geliştirme.
4. **Harici parola yöneticileri:** Linux'ta tam passkey ihtiyacı olan kullanıcılar için gerçek tarayıcı eklenti/sistem desteği oturana kadar harici OAuth/tarayıcı açma akışı veya Windows'ta yerel `webauthn.dll` + sistem passkey sağlayıcısı yolu önerilebilir.

---

## 6. Kaynaklar

- Microsoft Learn — _WebAuthN API (`webauthn.h` / `webauthn.dll`)_: https://learn.microsoft.com/en-us/windows/win32/api/webauthn/
- Electron Resmî API Tanımları — `node_modules/electron/electron.d.ts` (`app.configureWebAuthn`, `session` `'select-webauthn-account'`)
- Electron Issue Takibi — Linux WebAuthn / FIDO2 UI desteği: `electron/electron#24573`
- Chromium `//device/fido` dokümantasyonu ve Linux `systemd` `60-fido-id.rules` (`uaccess` / `/dev/hidraw*`)
