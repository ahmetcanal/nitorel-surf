# Sessiz hata denetimi (2026-12-14)

Kapsam: `app/`, `packages/`, `scripts/` altındaki tüm TS/JS/Svelte `catch` blokları ve `.catch()` işleyicileri (587 nokta) ile Rust tarafındaki `.ok()` / `let _ =` / varsayılan dönüşler.

## 1. Gizlenen ve düzeltilen hatalar

| # | Dosya | Gizlenen hata | Sonuç (önce) | Şimdi |
|---|---|---|---|---|
| 1 | `app/src/renderer/Core/nitorel/nitorelSync.svelte.ts` | `getResource(id).catch(() => null)` silme kontrolünde | Geçici bir DB okuma hatası notu "silinmiş" saydırıyor, **uzak vault dosyası siliniyordu** | Hata senkronu durdurur (`status = 'error'`) |
| 2 | `nitorelSync.svelte.ts` `loadState` | Bozuk senk durumu `catch {}` | Sessizce sıfırdan başlıyor, yerel-uzak eşleşme kayboluyordu (çift/yetim dosya) | Hata fırlatılır |
| 3 | `nitorelSync.svelte.ts` kaynak listesi / `getParsedData` | `.catch(() => null)` | Okunamayan kaynak atlanıyor ya da **boş içerikle** yükleniyordu | Hata senkronu durdurur |
| 4 | `nitorelSync.svelte.ts` `refreshAccount` | `log.warn` | Hesap hatası durumu eski haliyle bırakıyordu | `status = 'error'`, `lastError` dolu |
| 5 | `app/src/main/nitorelBridge.ts` `getNitorelAccount` | 200 dışı her yanıt `null` | Ağ hatası / 5xx "oturum yok" görünüyordu | Yalnız 401/403 = oturum yok; diğerleri hata |
| 6 | `nitorelBridge.ts` `response.json()` | `catch {}` (2 yer) | JSON olmayan yanıt `body: null` | Açık hata (`non_json_response_http_N`) |
| 7 | `nitorelBridge.ts` fixture origin | Geçersiz env `catch {}` | Yanlış yapılandırma sessizce gerçek sunucuya düşüyordu | Hata fırlatılır |
| 8 | `app/src/main/appMenu.ts`, `nitorelApps.ts` | `getNitorelAccount().catch(() => null)` | Ağ hatasında "Oturum yok" bildirimi | Hata mesajı gösterilir / loglanır |
| 9 | `appMenu.ts` seçim okuma | `.catch(() => '')` | Hata "Önce metin seç" diye görünüyordu | Hata yayılır |
| 10 | `packages/services/src/lib/sffs.ts` `parseData` | `catch` + yorum satırına alınmış log | Bozuk backend JSON'u "kayıt yok" (`null`) oluyordu | Hata fırlatılır |
| 11 | `app/src/main/sffs.ts`, `preload/helpers/backend.ts`, `services/lib/kv.ts` | `optimisticParseJSON` backend yanıtlarında | Aynı: bozuk veri = "bulunamadı" / `[]` | Katı `JSON.parse` |
| 12 | `app/src/main/surfCollectionsStore.ts` | Okuma/parse hatası `catch` → boş snapshot | Bozuk dosyada sonraki yazma **kullanıcının koleksiyonlarını silerdi** | Yalnız ENOENT boş başlar; diğerleri hata |
| 13 | `app/src/main/nitorelAccount.ts` `load` | Her hata `null` | Okunamayan kimlik bilgisi normal "çıkış" gibi görünüyordu | ENOENT dışı okuma hatası fırlar; çözme hatası loglanır |
| 14 | `nitorelAccount.ts` `claims` | Bozuk id_token `{}` | Sessiz boş claim | Hata fırlatılır |
| 15 | `app/src/main/pathPolicy.ts` `resolveContainedFile` | Her fs hatası `null` | EACCES/ELOOP/EIO "dosya yok" gibi | Yalnız ENOENT/ENOTDIR `null` |
| 16 | `app/src/main/surfProtocolHandlers.ts` | `fetchFilePath` catch-all `null`, `readResource().catch(() => null)`, iç hata = 404, `return` ile await'siz promise | Gerçek hatalar 404 "bulunamadı" görünüyordu; bazı redler try'dan kaçıyordu | 500 + log; `return await` |
| 17 | `surfProtocolHandlers.ts` önbellek `stat` | `.catch(() => null)` | Tüm stat hataları "önbellek yok" | Yalnız ENOENT |
| 18 | `app/src/main/downloadManager.ts` | `readResource().catch(() => null)`, `unlink().catch(() => {})` | DB hatası "Resource not found"; temp silinemiyor bilgisi yok | Hata yayılır; ENOENT dışı loglanır |
| 19 | `app/src/main/index.ts` temp temizliği | İç içe `catch {}` + `.catch(() => {})` | Temizlik hataları tamamen görünmez | ENOENT dışı loglanır |
| 20 | `app/src/main/utils.ts` `getPackageRelease` | `catch {}` | package.json okunamazsa sessiz `null` | Hata fırlatılır |
| 21 | `app/src/main/winState.ts` | "pencere kapandı" diye her hata yutuluyordu | Pencere durumu kaydı hataları görünmez | `isDestroyed()` açık kontrol; diğerleri fırlar |
| 22 | `app/src/main/surfBackend.ts` | `startPromise.catch(() => {})`, `pkill` her hata "süreç yok" | Backend başlatma ve süreç öldürme hataları görünmez | Loglanır; yalnız çıkış kodu 1/128 "süreç yok" |
| 23 | `app/src/main/ipcHandlers.ts` | `fileHandle.close().catch(() => {})`, `void openNitorelApp()` | Kapatma ve uygulama açma hataları yutuluyordu | Yayılır / loglanır |
| 24 | `packages/services/src/lib/views/webContentsView.svelte.ts` | `SET_LOCKED_TO_SITE ... .catch(() => {})` | **Sabit sekmenin site kilidi** sessizce başarısız olabiliyordu | Loglanır |
| 25 | `webContentsView.svelte.ts` kaynak yenileme | `// TODO: support error state` | Çıkarım hatası görünmez | Loglanır |
| 26 | `app/src/preload/core.ts` (37), `resource.ts` (4), `overlay.ts` (1) | `try { callback() } catch { // noop }` | Tüm IPC olay işleyici hataları yutuluyordu | Sarmalayıcı kaldırıldı |
| 27 | `packages/services/src/lib/ipc/messagePort.ts` (2) | `// noop` | MessagePort kurulum hataları görünmez | Sarmalayıcı kaldırıldı |
| 28 | `resources.svelte.ts` "İçeriği Yenile", `SelectDropdown.svelte` | `// no-op` | Menü eylemi ve scroll hatası görünmez | Sarmalayıcı kaldırıldı |
| 29 | `app/src/renderer/Resource/components/Surflet.svelte` `addSurfletToSpace` | Gövdesi yorum satırı olan sahte fonksiyon | "Alana kaydet" **başarılı görünüyor ama hiçbir şey yapmıyordu** | Açık "desteklenmiyor" hatası, UI hatayı gösterir |
| 30 | `packages/web-parser/src/sites/google_sheets.ts` | CSV'yi konsola döküp **sabit kodlu boş tablo** döndürüyordu; sütun = `null` stub; `set_table` `// TODO` | Sahte veri kaynak olarak kaydediliyordu | Açık "not implemented" hatası |
| 31 | `packages/web-parser/src/sites/youtube.ts` | `try { parseInt }` (asla fırlatmaz) | `NaN` görüntülenme sayısı | `NaN` → `null` |
| 32 | `MarksAgenda.svelte` | Bozuk önbellek `null`, `setItem` `catch {}` | Bozuk önbellek görünmez, kota hatası yutulur | Bozuk önbellek loglanıp silinir; `setItem` fırlar |
| 33 | `VerticalTabsList.svelte`, `sidebarCollectionsTree.ts`, `researchDeskState.ts` | `localStorage.setItem` `catch {}` | Kota hataları yutuluyordu | Fırlar; bozuk durum loglanır |
| 34 | `LocationBar.svelte` (2), `SidebarCollectionsTree.svelte`, `ResearchDeskLibrary.svelte`, `SelectionCaptureOverlay.svelte`, `tree.store.svelte.ts`, `SurfletRenderer.svelte` | `.catch(() => {})` / sessiz durum değişikliği | Yükleme hataları "boş liste" gibi | `console.error` ile raporlanır |
| 35 | `selectionCaptureController.ts`, `NitorelStrip.svelte`, `notebookOpenHandlers.ts` | `catch {}` | Overlay gizleme, hesap ve kaynak açma hataları | Yayılır |
| 36 | `notebookManager.svelte.ts` `getNotebook` | `rej()` hatasız | Red nedeni kayboluyordu | `rej(error)` |
| 37 | `packages/backend/src/store/ai_sessions.rs` | `to_string` hatası `""`, `from_str(...).ok()` | AI mesajlarının **kaynak/alıntıları sessizce kayboluyordu** | `?` ile hata; okumada `FromSqlConversionFailure` |
| 38 | `app/plugins/license.ts`, `merge-chunks.ts` | Her hata yutuluyordu | Bozuk package.json lisans metnini düşürürdü | Yalnız ENOENT atlanır |
| 39 | `app/src/main/bareProfile.ts`, `scripts/omarchy/measure.mjs` | `catch {}` | Kalan geçici dizin / ölçüm hataları görünmez | Loglanır; yalnız süreç-bitti yarışı (ENOENT/ESRCH) atlanır |

### Silinen sahte veri / ölü kod

| Dosya | Ne |
|---|---|
| `packages/services/src/lib/ai/helpers.ts` | `DUMMY_CHAT_RESPONSE` sabit kodlu sahte AI yanıtı (kullanılmıyordu) |
| `packages/services/src/lib/resources/resources.svelte.ts` | `createDummyResource` + `__dummy` yolu + tüm `dummy` dalları (kullanılmıyordu) |
| `packages/backend/src/ai/brain/agents/context.rs` | `MockContextManager` (boş context ve sahte `<sources>` dönen üretim kodu, kullanılmıyordu) |

## 2. Bilinçli bırakılanlar

Aşağıdakiler hata **gizlemiyor**; ya hatayı loglayıp kullanıcıya gösteriyor ya da doğrulama yüklemi (predicate) olarak çalışıyor:

| Sınıf | Adet | Gerekçe |
|---|---|---|
| Yeniden fırlatan / reject eden | 54 | Sorun yok |
| Loglayıp devam eden | 322 | Hata görünür; çoğu UI/olay sınırında |
| Hata UI'da gösterilir (setError, banner) | 64 | Kullanıcı hatayı görür |
| Sessiz varsayılan dönüş | 70 | `new URL()` geçerlilik kontrolü (geçersiz girdi = `false`/`null`) ve güvenlik politikalarının fail-closed dalları (`return false`, `cancel: true`) |
| Boş | 3 | `surfCollectionsStore` yazma kuyruğu (red çağırana zaten dönüyor) + 2 yorum satırı bloğu |

Rust: `let _ = tx.send(...)` (alıcı kapanmış kanal, deyimsel) ve `Option::unwrap_or_default()` alan varsayılanları hata değil, bırakıldı.

## 3. Kalan tüm catch noktaları (otomatik envanter)

| Dosya:satır | Sınıf | Gövde (kısaltılmış) |
|---|---|---|
| `app/electron.vite.config.ts:68` | LOG_ONLY | console.error('vite-plugin-css-injected-by-js', e); |
| `app/plugins/concat.ts:66` | HANDLE_SILENT | this.warn('Error reading file "${file}": ${err}') |
| `app/plugins/merge-chunks.ts:117` | LOG_ONLY | console.warn('[esbuild-consolidate] cleanup failed:', err) |
| `app/plugins/rust-license.ts:47` | LOG_ONLY | console.warn('Could not search cargo registry for NOTICE file: ${error}') |
| `app/plugins/rust-license.ts:151` | LOG_AND_HANDLE | this.warn('Failed to generate Rust license info: ${error}') console.error(error) |
| `app/src/main/adblockAllowlist.ts:34` | RETURN_DEFAULT_SILENT | return '' |
| `app/src/main/adblocker.ts:55` | RETURN_DEFAULT_SILENT | return null |
| `app/src/main/adblocker.ts:86` | LOG_ONLY | log.warn('Could not write the adblocker cache:', err) |
| `app/src/main/adblocker.ts:112` | PROMISE_LOG_ONLY | log.warn('Adblocker list refresh failed:', err |
| `app/src/main/adblocker.ts:119` | LOG_ONLY | log.error('Failed to set up the adblocker:', err) |
| `app/src/main/adblocker.ts:167` | HANDLE_SILENT | pageUrl = undefined |
| `app/src/main/appMenu.ts:358` | RETURN_DEFAULT_SILENT | if (String(err).includes('cancelled')) return new Notification({ title: 'Nitorel', body: ' |
| `app/src/main/appMenu.ts:392` | LOG_AND_HANDLE | log.error('Nitorel session check failed', error) body = 'Oturum kontrol edilemedi: ${error |
| `app/src/main/authDiagnostics.ts:13` | RETURN_DEFAULT_SILENT | return '[invalid-url]' |
| `app/src/main/bareMode.ts:57` | LOG_ONLY | console.error('[bare] navigation failed:', err?.code ?? err?.name ?? 'unknown error') app. |
| `app/src/main/bareProfile.ts:13` | LOG_ONLY | // A platform may still have Chromium files open during process exit. // Leave the isolate |
| `app/src/main/config.ts:43` | LOG_AND_RETURN_DEFAULT | log.error('Error reading config file:', error) return {} as T |
| `app/src/main/config.ts:57` | LOG_ONLY | log.error('Error writing config file:', error) |
| `app/src/main/crashHandler.ts:54` | LOG_ONLY | this.log.warn('Could not write child process diagnostic log:', error) |
| `app/src/main/crashHandler.ts:271` | LOG_ONLY | this.log.warn('Could not show child process error:', error) |
| `app/src/main/downloadManager.ts:28` | LOG_AND_RETURN_DEFAULT | if ((error as NodeJS.ErrnoException).code === 'ENOENT') return log.error('Could not remove |
| `app/src/main/downloadManager.ts:111` | LOG_AND_RETURN_DEFAULT | log.error('Could not promote completed download:', error) return false |
| `app/src/main/downloadManager.ts:222` | LOG_ONLY | log.error('Error handling download destination:', error) await controller.onDestinationRej |
| `app/src/main/downloadManager.ts:323` | LOG_AND_RETURN_DEFAULT | log.error('Error opening resource as file:', err) return |
| `app/src/main/downloadManager.ts:381` | LOG_AND_RETURN_DEFAULT | log.error('Error exporting resource:', err) return |
| `app/src/main/downloadPolicy.ts:112` | RETURN_DEFAULT_SILENT | return (error as NodeJS.ErrnoException).code === 'ENOENT' |
| `app/src/main/downloadPolicy.ts:115` | RETURN_DEFAULT_SILENT | return false |
| `app/src/main/drag.ts:78` | LOG_ONLY | log.error('Error starting drag', error) |
| `app/src/main/guestPopupPolicy.ts:7` | RETURN_DEFAULT_SILENT | return true |
| `app/src/main/guestPopupPolicy.ts:18` | RETURN_DEFAULT_SILENT | return false |
| `app/src/main/httpsPolicy.ts:22` | RETURN_DEFAULT_SILENT | return { cancel: true } |
| `app/src/main/importer.ts:17` | LOG_ONLY | log.error('Error importing files:', error) |
| `app/src/main/importer.ts:25` | LOG_ONLY | log.error('Error importing browser history:', error) |
| `app/src/main/importer.ts:33` | LOG_ONLY | log.error('Error importing browser bookmarks:', error) |
| `app/src/main/index.ts:49` | LOG_AND_RETURN_DEFAULT | // No temp directory yet is the normal state, not a failure. if ((error as NodeJS.ErrnoExc |
| `app/src/main/index.ts:79` | LOG_ONLY | console.error('Could not move legacy Surf data folder', err) |
| `app/src/main/index.ts:158` | LOG_ONLY | log.error('Error handling open URL:', error) |
| `app/src/main/index.ts:244` | LOG_ONLY | log.error('failed to start the surf backend process: ${err}') |
| `app/src/main/ipcHandlers.ts:103` | RETURN_DEFAULT_SILENT | return false |
| `app/src/main/ipcHandlers.ts:135` | LOG_AND_RETURN_DEFAULT | log.log('failed to read resource file', error) return null |
| `app/src/main/ipcHandlers.ts:352` | LOG_AND_RETURN_DEFAULT | log.warn('Nitorel sign-in failed', err) return { error: String((err as Error)?.message ??  |
| `app/src/main/ipcHandlers.ts:376` | LOG_AND_RETURN_DEFAULT | log.warn('Nitorel sync request failed', err) return { status: 0, etag: null, body: String( |
| `app/src/main/ipcHandlers.ts:447` | LOG_ONLY | log.error('failed to open Nitorel app ${app}', error) |
| `app/src/main/ipcHandlers.ts:678` | LOG_ONLY | log.error('Error opening resource file:', error) |
| `app/src/main/ipcHandlers.ts:689` | LOG_ONLY | log.error('Error opening resource file:', error) |
| `app/src/main/ipcSenderPolicy.ts:27` | RETURN_DEFAULT_SILENT | return false |
| `app/src/main/ipcSenderPolicy.ts:39` | RETURN_DEFAULT_SILENT | return false |
| `app/src/main/ipcSenderPolicy.ts:55` | RETURN_DEFAULT_SILENT | return false |
| `app/src/main/ipcSenderPolicy.ts:71` | RETURN_DEFAULT_SILENT | return false |
| `app/src/main/listenerScope.ts:18` | HANDLE_SILENT | onError(error) |
| `app/src/main/mainWindow.ts:400` | HANDLE_SILENT | loadPDFViewer({ path: details.url, error: String(err), filename }) |
| `app/src/main/mainWindow.ts:418` | LOG_ONLY | log.error('possibly failed to register surf protocol: ', e) |
| `app/src/main/mainWindow.ts:685` | LOG_AND_RETURN_DEFAULT | log.error('Error in setWindowOpenHandler:', error) return { action: 'deny' } |
| `app/src/main/nitorelAccount.ts:82` | LOG_AND_HANDLE | // Unreadable credentials (keyring changed, corrupt file) sign the user out, // but the re |
| `app/src/main/nitorelAccount.ts:210` | RETURN_DEFAULT_SILENT | return |
| `app/src/main/nitorelAccount.ts:229` | RETURN_DEFAULT_SILENT | return { action: 'deny' } |
| `app/src/main/nitorelAccount.ts:254` | LOG_ONLY | log.error('failed to open external link', parsed.href, error) |
| `app/src/main/nitorelAccount.ts:261` | HANDLE_SILENT | if (!done && !String(err).includes(REDIRECT_URI)) finish(err) |
| `app/src/main/nitorelBridge.ts:148` | RETURN_DEFAULT_SILENT | return { status: 0, body: String(error) } |
| `app/src/main/nitorelBridge.ts:177` | RETURN_DEFAULT_SILENT | return { status: 0, body: 'non_json_response_http_' + response.status + ': ' + String(erro |
| `app/src/main/nitorelBridge.ts:180` | RETURN_DEFAULT_SILENT | return { status: 0, body: String(error) }; |
| `app/src/main/nitorelBridge.ts:229` | LOG_AND_RETURN_DEFAULT | log.error('saveToMarks failed', err) return { ok: false, reason: 'failed', detail: String( |
| `app/src/main/nitorelBridge.ts:249` | LOG_AND_RETURN_DEFAULT | log.error('sendToDump failed', err) return { ok: false, reason: 'failed', detail: String(e |
| `app/src/main/nitorelBridge.ts:272` | LOG_AND_RETURN_DEFAULT | log.error('sendToDay failed', err) return { ok: false, reason: 'failed', detail: String(er |
| `app/src/main/nitorelBridge.ts:347` | LOG_AND_RETURN_DEFAULT | log.error('getMarksAgenda failed', err) return { ok: false, reason: 'failed' } |
| `app/src/main/nitorelBridge.ts:380` | LOG_AND_RETURN_DEFAULT | log.error('setMarksTaskDone failed', err) return 'failed' |
| `app/src/main/nitorelBridge.ts:415` | LOG_AND_RETURN_DEFAULT | log.error('createMarksTask failed', err) return 'failed' |
| `app/src/main/nitorelBridge.ts:447` | LOG_AND_RETURN_DEFAULT | log.error('getMarksLibrary failed', err) return { ok: false, reason: 'failed', detail: Str |
| `app/src/main/nitorelBridge.ts:498` | LOG_AND_RETURN_DEFAULT | log.error('createMarksCollection failed', err) return { ok: false, reason: 'failed', detai |
| `app/src/main/nitorelBridge.ts:555` | LOG_AND_RETURN_DEFAULT | log.error('editMarksCollection failed', err) return { ok: false, reason: 'failed', detail: |
| `app/src/main/nitorelBridge.ts:577` | LOG_AND_RETURN_DEFAULT | log.error('sendSelectionToDump failed', err) return { ok: false, reason: 'failed', detail: |
| `app/src/main/nitorelBridge.ts:771` | LOG_AND_RETURN_DEFAULT | log.error('saveSelectionToMarks failed', err) return { ok: false, reason: 'failed', detail |
| `app/src/main/nitorelBridge.ts:899` | LOG_AND_RETURN_DEFAULT | log.error('saveLinkToMarksCollection failed', err) return { ok: false, reason: 'failed', d |
| `app/src/main/nitorelClipper.ts:204` | LOG_AND_HANDLE | // The link is still worth keeping when the page can't be read (PDF viewer, odd pages). lo |
| `app/src/main/nitorelClipper.ts:238` | HANDLE_SILENT | const reason = (err as Error).message results.push({ target: 'vault', ok: false, text: rea |
| `app/src/main/nitorelClipper.ts:259` | LOG_ONLY | log.error('local clip failed', err) results.push({ target: 'local', ok: false, text: 'Bilg |
| `app/src/main/permissionHandler.ts:101` | RETURN_DEFAULT_SILENT | return url |
| `app/src/main/permissionHandler.ts:140` | RETURN_DEFAULT_SILENT | return { valid: false } |
| `app/src/main/permissionPolicy.ts:6` | RETURN_DEFAULT_SILENT | return null |
| `app/src/main/requestPolicy.ts:25` | HANDLE_SILENT | finish({ cancel: true }) |
| `app/src/main/surfBackend.ts:74` | LOG_ONLY | console.error('[surf-backend] server failed to start', error) |
| `app/src/main/surfBackend.ts:183` | HANDLE_SILENT | // pkill exits 1 and taskkill 128 when nothing matched; any other failure // (tool missing |
| `app/src/main/surfCollectionsPolicy.ts:124` | RETURN_DEFAULT_SILENT | return null |
| `app/src/main/surfCollectionsPolicy.ts:141` | RETURN_DEFAULT_SILENT | return null |
| `app/src/main/surfCollectionsPolicy.ts:156` | RETURN_DEFAULT_SILENT | return stripTrailingSlashes(url.trim().toLowerCase()) |
| `app/src/main/surfCollectionsPolicy.ts:164` | RETURN_DEFAULT_SILENT | return url |
| `app/src/main/surfCollectionsStore.ts:66` | EMPTY |  |
| `app/src/main/surfProtocolHandlers.ts:96` | PROMISE_LOG_ONLY | log.error('Image processor worker failed to terminate:', error |
| `app/src/main/surfProtocolHandlers.ts:252` | LOG_AND_RETURN_DEFAULT | log.error('Image processing error:', err) return new Response('Internal Server Error', { s |
| `app/src/main/surfProtocolHandlers.ts:309` | LOG_AND_RETURN_DEFAULT | log.error('serve file:', err, req.url, targetPath) return new Response('Internal Server Er |
| `app/src/main/surfProtocolHandlers.ts:389` | LOG_AND_RETURN_DEFAULT | log.error('surf internal protocol error:', err, req.url) return new Response('Internal Ser |
| `app/src/main/surfProtocolHandlers.ts:470` | LOG_AND_RETURN_DEFAULT | // A failure here is not "not found": report it as a server error. log.error('Error fetchi |
| `app/src/main/surfProtocolHandlers.ts:515` | LOG_AND_RETURN_DEFAULT | log.error('surf protocol error:', err, req.url) return new Response('Internal Server Error |
| `app/src/main/surfProtocolHandlers.ts:557` | LOG_AND_RETURN_DEFAULT | log.error('surflet protocol error:', err, req.url) return new Response('Internal Server Er |
| `app/src/main/surfProtocolHandlers.ts:567` | RETURN_DEFAULT_SILENT | return false |
| `app/src/main/utils.ts:43` | LOG_AND_RETURN_DEFAULT | console.error('error checking default browser on Windows:', error) return false |
| `app/src/main/utils.ts:162` | RETURN_DEFAULT_SILENT | return false |
| `app/src/main/viewManager.ts:214` | LOG_ONLY | log.error('[main] Failed to load URL for WebContentsView ${this.id}:', error) |
| `app/src/main/viewManager.ts:454` | LOG_ONLY | log.warn('[main] Failed to inject color scheme into overlay view:', view.id, err) |
| `app/src/main/viewManager.ts:484` | LOG_ONLY | log.warn('[main] Failed to inject color scheme into view:', view.id, err) |
| `app/src/main/viewManager.ts:568` | LOG_ONLY | log.warn('[main] Navigation history restore failed for view:', view.id, error) |
| `app/src/main/viewManager.ts:571` | LOG_ONLY | log.warn('[main] Navigation history restore could not start for view:', view.id, error) |
| `app/src/main/viewManager.ts:581` | LOG_AND_RETURN_DEFAULT | log.error('[main] webcontentsview-create: error creating view', e) return null |
| `app/src/main/viewManager.ts:729` | LOG_AND_RETURN_DEFAULT | log.warn('[main] Could not activate WebContentsView', e) return false |
| `app/src/main/viewManager.ts:799` | LOG_ONLY | log.warn('[main] Could not hide WebContentsView', e) |
| `app/src/main/viewManager.ts:822` | LOG_ONLY | log.warn('[main] Could not hide WebContentsView', e) |
| `app/src/main/viewManager.ts:851` | LOG_ONLY | log.warn('[main] Could not remove child view', e) |
| `app/src/main/viewManager.ts:1005` | LOG_ONLY | log.warn('[main] Failed to inject color scheme into view:', view.id, err) |
| `app/src/main/viewManager.ts:1264` | LOG_AND_RETURN_DEFAULT | log.error('[main] webcontentsview-manager-action: error handling IPC event', error) return |
| `app/src/main/viewManager.ts:1373` | LOG_AND_RETURN_DEFAULT | log.error('[main] webcontentsview-create: error handling IPC event', error) return null |
| `app/src/main/viewNavigationPolicy.ts:12` | RETURN_DEFAULT_SILENT | return false |
| `app/src/main/viewNavigationPolicy.ts:35` | RETURN_DEFAULT_SILENT | return true |
| `app/src/main/workers/adblockEngine.ts:14` | PROMISE_HANDLE | parentPort?.postMessage({ error: String(err |
| `app/src/main/workers/imageProcessor.ts:59` | PROMISE_HANDLE | parentPort?.postMessage({ messageID, success: false, error: err.message } |
| `app/src/main/workers/imageProcessor.ts:66` | HANDLE_SILENT | parentPort?.postMessage({ messageID, success: false, error: error.message }) |
| `app/src/preload/core.ts:323` | LOG_ONLY | console.error('Failed to import files: ', err) |
| `app/src/preload/core.ts:333` | LOG_ONLY | console.error('Failed to import files: ', err) |
| `app/src/preload/core.ts:343` | LOG_ONLY | console.error('Failed to import files: ', err) |
| `app/src/preload/core.ts:422` | LOG_ONLY | console.error('Failed to import files: ', err) |
| `app/src/preload/core.ts:679` | LOG_ONLY | console.error('Failed to copy: ', err) |
| `app/src/preload/core.ts:755` | LOG_ONLY | console.error(error) |
| `app/src/preload/helpers/backend.ts:144` | LOG_AND_RETURN_DEFAULT | console.error('failed to parse event bus message', error, event) return |
| `app/src/preload/helpers/backend.ts:254` | HANDLE_SILENT | res.writeHead(500, { 'Content-Type': 'application/json' }) res.end(JSON.stringify({ error  |
| `app/src/preload/helpers/backend.ts:352` | LOG_ONLY | // If rename fails (e.g. newFilePath already exists), continue using the legacy path conso |
| `app/src/preload/overlay.ts:42` | LOG_ONLY | console.error(error) |
| `app/src/preload/overlay.ts:55` | LOG_ONLY | console.error(error) |
| `app/src/preload/overlay.ts:123` | LOG_ONLY | console.error(error) |
| `app/src/preload/resource.ts:170` | LOG_ONLY | console.error('Failed to import files: ', err) |
| `app/src/preload/resource.ts:221` | LOG_ONLY | console.error(error) |
| `app/src/preload/webcontents.ts:267` | LOG_ONLY | console.error('Could not use pip: ', e) |
| `app/src/preload/webcontents.ts:275` | LOG_ONLY | console.error('Could not exit pip: ', e) |
| `app/src/preload/webcontents.ts:408` | LOG_ONLY | console.error('error parsing drag metadata:', error) |
| `app/src/preload/webcontents.ts:545` | LOG_ONLY | console.error('error handling drop:', error) |
| `app/src/preload/webcontents.ts:603` | LOG_AND_RETURN_DEFAULT | console.error('error fetching file:', error) return null |
| `app/src/renderer/Core/Core.svelte:216` | LOG_ONLY | log.error('Failed to toggle tab orientation:', error) |
| `app/src/renderer/Core/Core.svelte:255` | LOG_ONLY | log.error('Error creating demo items:', err) |
| `app/src/renderer/Core/components/Layout/MarksAgenda.svelte:43` | LOG_AND_RETURN_DEFAULT | // Corrupt cache: report it and drop it so it cannot mask fresh data. console.error('[Mark |
| `app/src/renderer/Core/components/Layout/MarksAgenda.svelte:115` | PROMISE_HANDLE | ({ ok: false, reason: 'failed' } |
| `app/src/renderer/Core/components/Layout/MarksAgenda.svelte:169` | PROMISE_HANDLE | 'failed' as const |
| `app/src/renderer/Core/components/Layout/MarksAgenda.svelte:173` | PROMISE_HANDLE | 'failed' as const |
| `app/src/renderer/Core/components/Layout/MarksAgenda.svelte:202` | PROMISE_HANDLE | 'failed' as const |
| `app/src/renderer/Core/components/Layout/MarksAgenda.svelte:206` | PROMISE_HANDLE | 'failed' as const |
| `app/src/renderer/Core/components/NavigationBar/LocationBar.svelte:172` | LOG_ONLY | console.error('[LocationBar] history lookup for autocomplete failed', err) |
| `app/src/renderer/Core/components/NavigationBar/LocationBar.svelte:496` | LOG_ONLY | console.error('[LocationBar] loading collections for autocomplete failed', err) |
| `app/src/renderer/Core/components/NavigationBar/ResourceMenu.svelte:74` | LOG_ONLY | log.error('Failed to delete resource', err) |
| `app/src/renderer/Core/components/NavigationBar/addressAutocomplete.ts:85` | RETURN_DEFAULT_SILENT | return null |
| `app/src/renderer/Core/components/NavigationBar/addressAutocomplete.ts:95` | RETURN_DEFAULT_SILENT | return null |
| `app/src/renderer/Core/components/NavigationBar/breadcrumbs.ts:134` | LOG_AND_RETURN_DEFAULT | console.error('Error constructing breadcrumbs:', err) return [] |
| `app/src/renderer/Core/components/Tabs/SidebarCollectionsNode.svelte:160` | RETURN_DEFAULT_SILENT | return '' |
| `app/src/renderer/Core/components/Tabs/SidebarCollectionsTree.svelte:119` | LOG_AND_HANDLE | console.error('[collections] failed to load collections', err) loaded = true |
| `app/src/renderer/Core/components/Tabs/SidebarCollectionsTree.svelte:162` | HANDLE_SILENT | rootError = 'Oluşturulamadı.' |
| `app/src/renderer/Core/components/Tabs/SidebarCollectionsTree.svelte:225` | HANDLE_SILENT | flashBanner('! Bağlantı eklenemedi') |
| `app/src/renderer/Core/components/Tabs/SidebarCollectionsTree.svelte:322` | HANDLE_SILENT | inlineError = 'İşlem tamamlanamadı.' |
| `app/src/renderer/Core/components/Tabs/sidebarCollectionsTree.ts:47` | LOG_AND_RETURN_DEFAULT | console.error('[sidebar] stored sidebar UI state is corrupt, using defaults', err) return  |
| `app/src/renderer/Core/components/WebContentsView.svelte:52` | LOG_AND_RETURN_DEFAULT | if (!componentDestroyed && !view.isPermanentlyClosed) { log.error('Failed to mount web con |
| `app/src/renderer/Core/handlers/importerEvents.ts:16` | LOG_ONLY | log.error('Failed to import', err) |
| `app/src/renderer/Core/handlers/preloadEvents.ts:48` | LOG_ONLY | console.error('Failed to toggle tab orientation from menu:', error) |
| `app/src/renderer/Core/handlers/selectionCaptureController.ts:134` | RETURN_DEFAULT_SILENT | return false |
| `app/src/renderer/Core/nitorel/NitorelAccountButton.svelte:38` | HANDLE_SILENT | clipState = 'fail' clipNote = String(err) |
| `app/src/renderer/Core/nitorel/nitorelSync.svelte.ts:152` | LOG_AND_HANDLE | log.error('account check failed', err) this.status = 'error' this.lastError = 'Hesap kontr |
| `app/src/renderer/Core/nitorel/nitorelSync.svelte.ts:277` | LOG_ONLY | log.warn('transcript not available', r.id, err) |
| `app/src/renderer/Core/nitorel/nitorelSync.svelte.ts:294` | LOG_ONLY | log.warn('source has an unparseable URL, site name left empty', r.id, url, err) |
| `app/src/renderer/Core/nitorel/nitorelSync.svelte.ts:658` | LOG_AND_HANDLE | const status = err instanceof HttpStatusError ? err.status : -1 this.status = status === 4 |
| `app/src/renderer/Core/nitorel/sourceMarkdown.ts:88` | RETURN_DEFAULT_SILENT | return null |
| `app/src/renderer/Core/nitorel/sourceMarkdown.ts:106` | RETURN_DEFAULT_SILENT | return '' |
| `app/src/renderer/Overlay/Overlay.svelte:62` | LOG_ONLY | console.error('Failed to initialize theme:', error) |
| `app/src/renderer/Overlay/SelectionCaptureOverlay.svelte:78` | RETURN_DEFAULT_SILENT | return state.url |
| `app/src/renderer/Overlay/SelectionCaptureOverlay.svelte:111` | LOG_AND_HANDLE | console.error('[selection-capture] failed to load collections', err) collections = [] coll |
| `app/src/renderer/Overlay/SelectionCaptureOverlay.svelte:222` | RETURN_DEFAULT_SILENT | if (state?.token !== current.token) return feedback = { tone: 'warn', text: 'Gönderilemedi |
| `app/src/renderer/Overlay/SelectionCaptureOverlay.svelte:292` | RETURN_DEFAULT_SILENT | if (state?.token !== current.token) return feedback = { tone: 'warn', text: 'Marks’a kayde |
| `app/src/renderer/PDF/components/PDF.svelte:81` | LOG_ONLY | console.error('failed to go to page ${page}: ${err}') |
| `app/src/renderer/PDF/components/PDF.svelte:127` | LOG_ONLY | console.warn('failed to parse content-disposition:', e) resolve(null) |
| `app/src/renderer/PDF/components/PDF.svelte:138` | LOG_ONLY | console.warn('failed to make HEAD request:', e) resolve(null) |
| `app/src/renderer/Resource/Resource.svelte:132` | LOG_ONLY | console.error('Error navigating to URL:', error) |
| `app/src/renderer/Resource/Resource.svelte:140` | LOG_ONLY | console.error('Error handling viewMounted message:', error) |
| `app/src/renderer/Resource/components/CollapsableBlock.svelte:81` | LOG_AND_RETURN_DEFAULT | log.error('Failed to parse user preferences:', e) return null |
| `app/src/renderer/Resource/components/CollapsableBlock.svelte:148` | LOG_ONLY | log.error('Failed to update resource view preferences:', error) |
| `app/src/renderer/Resource/components/CollapsableResourceEmbed.svelte:127` | LOG_AND_HANDLE | log.error('Error saving app', error) if (!silent) { saveState.set('error') } |
| `app/src/renderer/Resource/components/EmbeddedResource.svelte:41` | LOG_ONLY | log.error('Error loading resource:', error) |
| `app/src/renderer/Resource/components/NitorelCapture.svelte:148` | HANDLE_SILENT | show({ tone: 'warn', text: 'Kaydedilemedi. Metnin duruyor.' }) |
| `app/src/renderer/Resource/components/ResearchDeskLibrary.svelte:115` | LOG_AND_HANDLE | console.error('[collections] failed to load collections', err) loaded = true |
| `app/src/renderer/Resource/components/ResearchDeskLibrary.svelte:358` | HANDLE_SILENT | createError = 'Koleksiyon oluşturulamadı.' |
| `app/src/renderer/Resource/components/ResearchDeskLibrary.svelte:397` | HANDLE_SILENT | linkError = 'Bağlantı eklenemedi.' |
| `app/src/renderer/Resource/components/Surflet.svelte:105` | LOG_ONLY | log.error('Error removing silent tag from resource', error) // Non-critical error, don't s |
| `app/src/renderer/Resource/components/Surflet.svelte:136` | LOG_ONLY | log.error('Error adding preview image to resource', error) // Non-critical error, don't sh |
| `app/src/renderer/Resource/components/Surflet.svelte:156` | LOG_ONLY | log.error('Error updating surflet name', error) // Non-critical error, continue operation |
| `app/src/renderer/Resource/components/Surflet.svelte:197` | LOG_ONLY | // Name update failure is not critical, log but don't show error to user log.error('Failed |
| `app/src/renderer/Resource/components/Surflet.svelte:225` | HANDLE_SILENT | setError( 'resource_saving', 'Failed to save to space: ${error?.message}', 'Uygulaman çalı |
| `app/src/renderer/Resource/components/Surflet.svelte:240` | LOG_ONLY | log.error('Failed to set preview image', error) |
| `app/src/renderer/Resource/components/Surflet.svelte:272` | LOG_ONLY | log.error('Error processing AI response chunk', error) |
| `app/src/renderer/Resource/components/Surflet.svelte:295` | LOG_ONLY | log.error('Error updating attributes:', error) |
| `app/src/renderer/Resource/components/Surflet.svelte:303` | HANDLE_SILENT | const errorMessage = error?.message \|\| 'Bilinmeyen bir hata oluştu' setError( 'resource_sa |
| `app/src/renderer/Resource/components/Surflet.svelte:374` | RETURN_DEFAULT_SILENT | const errorMessage = error?.message \|\| 'AI service unavailable' setError('ai_generation',  |
| `app/src/renderer/Resource/components/Surflet.svelte:398` | HANDLE_SILENT | const errorMessage = error?.message \|\| 'AI service unavailable' setError('ai_generation',  |
| `app/src/renderer/Resource/components/Surflet.svelte:435` | HANDLE_SILENT | const errorMessage = error?.message \|\| 'Kaynak yüklenemedi' setError( 'resource_loading',  |
| `app/src/renderer/Resource/components/Surflet.svelte:485` | HANDLE_SILENT | const errorMessage = error?.message \|\| 'Başlatma başarısız oldu' setError('initialization' |
| `app/src/renderer/Resource/components/SurfletRenderer.svelte:151` | LOG_AND_RETURN_DEFAULT | log.error('Failed to parse user preferences:', e) return null |
| `app/src/renderer/Resource/components/SurfletRenderer.svelte:207` | LOG_ONLY | // selection failed ignore error log.warn('Failed to restore selection after highlighting  |
| `app/src/renderer/Resource/components/SurfletRenderer.svelte:217` | HANDLE_SILENT | preElem.textContent = $codeContent if (!$doneGenerating) { scrollCodeToBottom() } |
| `app/src/renderer/Resource/components/SurfletRenderer.svelte:297` | LOG_ONLY | console.error('[surflet] failed to capture preview screenshot', error) resolve(null) |
| `app/src/renderer/Resource/components/SurfletRenderer.svelte:334` | LOG_ONLY | log.error('Failed to update resource height:', error) |
| `app/src/renderer/Resource/components/SurfletRenderer.svelte:360` | LOG_ONLY | log.error('Failed to save screenshot:', error) |
| `app/src/renderer/Resource/components/TextResource.svelte:260` | LOG_AND_RETURN_DEFAULT | log.error('Error generating title:', err) return null |
| `app/src/renderer/Resource/components/TextResource.svelte:310` | LOG_ONLY | log.error('Error checking for ask query param:', err) |
| `app/src/renderer/Resource/components/TextResource.svelte:825` | LOG_ONLY | log.error('Failed to fetch image:', img.src, err) |
| `app/src/renderer/Resource/components/TextResource.svelte:850` | LOG_ONLY | log.error('Failed to fetch image:', img.src, err) |
| `app/src/renderer/Resource/components/TextResource.svelte:869` | LOG_ONLY | log.error(err) |
| `app/src/renderer/Resource/components/TextResource.svelte:897` | LOG_ONLY | log.error(e) |
| `app/src/renderer/Resource/components/TextResource.svelte:942` | LOG_AND_RETURN_DEFAULT | log.error('Failed to embedd image: ', error) drag.abort() return |
| `app/src/renderer/Resource/components/TextResource.svelte:1044` | LOG_ONLY | log.error('Error handling drop', e) drag.abort() |
| `app/src/renderer/Resource/components/TextResource.svelte:1163` | LOG_AND_RETURN_DEFAULT | log.error('Error submitting chat message', err) return false |
| `app/src/renderer/Resource/components/TextResource.svelte:1378` | LOG_ONLY | log.error('Error generating title after AI generation:', err) // Don't fail the whole oper |
| `app/src/renderer/Resource/components/TextResource.svelte:1389` | LOG_ONLY | log.error('AI çıktısı oluşturulurken hata', err) aiGeneration?.updateStatus('failed') chat |
| `app/src/renderer/Resource/components/TextResource.svelte:1460` | LOG_ONLY | log.error('Error handling mention click', e) |
| `app/src/renderer/Resource/components/TextResource.svelte:1534` | LOG_ONLY | log.error('Error rewriting', e) showBubbleMenu.set(false) |
| `app/src/renderer/Resource/components/TextResource.svelte:1652` | LOG_ONLY | log.error('Error selecting context', e) |
| `app/src/renderer/Resource/components/TextResource.svelte:1699` | LOG_ONLY | log.error('Error handling web search completed', e) |
| `app/src/renderer/Resource/components/TextResource.svelte:1737` | LOG_ONLY | log.error('Error handling note button click', e) |
| `app/src/renderer/Resource/components/TextResource.svelte:1917` | LOG_ONLY | log.error('Error doing magic', e) |
| `app/src/renderer/Resource/components/TextResource.svelte:1962` | LOG_ONLY | log.error('Error generating prompts', e) |
| `app/src/renderer/Resource/components/TextResource.svelte:1973` | LOG_ONLY | log.error('Error doing magic', e) |
| `app/src/renderer/Resource/components/TextResource.svelte:1994` | LOG_ONLY | log.error('Error doing magic', e) |
| `app/src/renderer/Resource/components/TextResource.svelte:2069` | LOG_ONLY | log.error('Error inserting surflet', err) |
| `app/src/renderer/Resource/components/TextResource.svelte:2127` | LOG_ONLY | // Use debug level instead of error to avoid spamming console log.debug('Could not update  |
| `app/src/renderer/Resource/components/TextResource.svelte:2182` | LOG_ONLY | log.error('Error doing magic', e) |
| `app/src/renderer/Resource/components/TextResource.svelte:2284` | LOG_ONLY | log.error('Error inserting onboarding mention', error) |
| `app/src/renderer/Resource/components/TextResource.svelte:2317` | LOG_ONLY | log.error('Error inserting UseAsDefaultBrowser extension', err) |
| `app/src/renderer/Resource/components/TextResource.svelte:2366` | LOG_ONLY | log.error('Error inserting extension', err) |
| `app/src/renderer/Resource/components/TextResource.svelte:2429` | LOG_ONLY | log.error('Error inserting onboarding footer', err) |
| `app/src/renderer/Resource/components/TextResource.svelte:2442` | LOG_ONLY | log.error('Error inserting mention', error) |
| `app/src/renderer/Resource/components/WebSearch.svelte:113` | LOG_ONLY | log.error('Error updating attributes:', error) |
| `app/src/renderer/Resource/components/WebSearch.svelte:119` | HANDLE_SILENT | const errorMessage = error?.message \|\| 'Arama başarısız oldu' setError('search_error', err |
| `app/src/renderer/Resource/components/WebSearch.svelte:180` | HANDLE_SILENT | const errorMessage = error?.message \|\| 'Başlatma başarısız oldu' setError('initialization' |
| `app/src/renderer/Resource/components/notebook/NotebookContents.svelte:156` | LOG_ONLY | console.error('Failed to create notebook', e) |
| `app/src/renderer/Resource/components/notebook/NotebookTreeView.svelte:214` | LOG_ONLY | console.error('[NotebookTreeView] Failed to create note in notebook:', error) |
| `app/src/renderer/Resource/components/notebook/NotebookTreeView.svelte:287` | LOG_ONLY | console.warn('[NotebookTreeView] Failed to refresh notebook:', node.id, error) |
| `app/src/renderer/Resource/components/notebook/NotebookTreeView.svelte:459` | PROMISE_LOG_ONLY | console.error('[NotebookTreeView] Failed to load contents for:', notebook.nameValue, e |
| `app/src/renderer/Resource/components/notebook/NotebookTreeView.svelte:479` | PROMISE_LOG_ONLY | console.error( '[NotebookTreeView] Failed to load contents for:', notebook.nameValue, e |
| `app/src/renderer/Resource/components/researchDeskState.ts:129` | LOG_AND_RETURN_DEFAULT | console.error('[researchDesk] stored workspace state is corrupt, starting empty', err) ret |
| `app/src/renderer/Resource/components/researchDeskState.ts:367` | RETURN_DEFAULT_SILENT | return url |
| `app/src/renderer/Settings/Settings.svelte:112` | LOG_AND_HANDLE | console.error('Could not load licenses', err) licenseState = 'failed' |
| `packages/backend-server/scripts/build.js:59` | LOG_ONLY | console.error('error: ${err.message}') process.exit(1) |
| `packages/dragcula/src/lib/DragZone.ts:291` | LOG_AND_HANDLE | log.debug( '${this.prefix}:${drag.isNative ? ii_NATIVE : ii_CUSTOM}:Drop \x1B[43;30mreject |
| `packages/editor/src/lib/components/BubbleMenu.svelte:69` | LOG_ONLY | console.error(e) |
| `packages/editor/src/lib/components/BubbleMenu.svelte:92` | LOG_ONLY | console.error(e) |
| `packages/editor/src/lib/components/BubbleMenu.svelte:116` | LOG_ONLY | console.error(e) |
| `packages/editor/src/lib/components/BubbleMenu.svelte:141` | LOG_ONLY | console.error(e) |
| `packages/editor/src/lib/components/CodeBlock.svelte:110` | HANDLE_SILENT | jsOutput = 'Error: ${error.message}' |
| `packages/editor/src/lib/components/Editor.svelte:138` | LOG_ONLY | console.error('Error updating caret position:', error) |
| `packages/editor/src/lib/components/Editor.svelte:303` | LOG_ONLY | console.error('Error inserting mention', error) |
| `packages/editor/src/lib/extensions/CaretIndicator/CaretIndicatorExtension.ts:237` | LOG_AND_RETURN_DEFAULT | log.debug('Error in coordsAtPos:', coordsError) return null |
| `packages/editor/src/lib/extensions/CaretIndicator/CaretIndicatorExtension.ts:264` | LOG_AND_RETURN_DEFAULT | log.error('Error getting caret position:', error) return null |
| `packages/editor/src/lib/extensions/CaretIndicator/CaretIndicatorExtension.ts:294` | LOG_AND_RETURN_DEFAULT | log.debug('Error resolving current position:', resolveError) extension.storage.lastSelecti |
| `packages/editor/src/lib/extensions/CaretIndicator/CaretIndicatorExtension.ts:305` | LOG_AND_RETURN_DEFAULT | log.debug('Error resolving last position:', resolveError) extension.storage.lastSelectionF |
| `packages/editor/src/lib/extensions/CaretIndicator/CaretIndicatorExtension.ts:316` | LOG_AND_RETURN_DEFAULT | log.debug('Error in hasChangedLine:', error) // Update the stored position anyway if (exte |
| `packages/editor/src/lib/extensions/CaretIndicator/CaretIndicatorExtension.ts:369` | LOG_ONLY | log.debug('Error in timeout callback:', timeoutError) |
| `packages/editor/src/lib/extensions/CaretIndicator/CaretIndicatorExtension.ts:374` | LOG_ONLY | log.debug('Error in updateCaretPosition:', error) |
| `packages/editor/src/lib/extensions/CaretIndicator/utils.ts:58` | LOG_ONLY | // Handle potential errors when trying to access text outside of document range log.debug( |
| `packages/editor/src/lib/extensions/CaretIndicator/utils.ts:68` | LOG_AND_RETURN_DEFAULT | // Handle potential errors when accessing document content log.error('Error checking docum |
| `packages/editor/src/lib/extensions/CaretIndicator/utils.ts:101` | LOG_AND_RETURN_DEFAULT | log.debug('Error in isInNodeType:', error) return false |
| `packages/editor/src/lib/extensions/CaretIndicator/utils.ts:152` | LOG_AND_RETURN_DEFAULT | log.debug('Error in hasMinimumCharacters:', error) return false |
| `packages/editor/src/lib/extensions/CaretIndicator/utils.ts:207` | LOG_AND_RETURN_DEFAULT | log.debug('Error in isNodeEmpty:', error) return false |
| `packages/editor/src/lib/extensions/CaretIndicator/utils.ts:244` | LOG_AND_RETURN_DEFAULT | log.debug('Error in hasDisallowedFirstCharacter:', error) return false |
| `packages/editor/src/lib/extensions/CaretIndicator/utils.ts:272` | LOG_AND_RETURN_DEFAULT | log.debug('Error in isEditorIdle:', error) return false |
| `packages/editor/src/lib/extensions/CaretIndicator/utils.ts:341` | LOG_AND_RETURN_DEFAULT | log.debug('Error in shouldShowCaretPopover:', error) return false |
| `packages/editor/src/lib/extensions/CaretIndicator/utils.ts:447` | LOG_AND_HANDLE | log.error('Error in updateCaretPopoverVisibility:', error) setVisible(false) if (editor && |
| `packages/editor/src/lib/extensions/Surflet/surflet.ts:132` | LOG_ONLY | console.error('Error updating node attributes:', error) |
| `packages/editor/src/lib/extensions/TitleNode/titleNode.ts:181` | LOG_ONLY | console.warn('TitleNode updatePlaceholder error:', error) |
| `packages/editor/src/lib/extensions/UseAsDefaultBrowser/UseAsDefaultBrowser.svelte:17` | LOG_ONLY | console.error('Failed to check default browser status:', error) |
| `packages/editor/src/lib/extensions/UseAsDefaultBrowser/UseAsDefaultBrowser.svelte:32` | LOG_ONLY | console.error('Failed to set as default browser:', error) |
| `packages/editor/src/lib/extensions/WebSearch/websearch.ts:149` | LOG_ONLY | console.error('Error updating node attributes:', error) |
| `packages/editor/src/lib/extensions/Youtube/Youtube.ts:193` | LOG_AND_RETURN_DEFAULT | console.error('Failed to fetch redirect URL:', error) return null |
| `packages/editor/src/lib/extensions/Youtube/Youtube.ts:372` | LOG_AND_RETURN_DEFAULT | console.error('Error in YouTube renderHTML:', error) return [ 'div', { 'data-youtube-video |
| `packages/icons/src/lib/DynamicIcon.svelte:24` | RETURN_DEFAULT_SILENT | return '' |
| `packages/services/src/lib/ai/ai.ts:492` | LOG_AND_RETURN_DEFAULT | const parsedError = parseAIError(e) this.log.error('Parsed chat completion error', parsedE |
| `packages/services/src/lib/ai/ai.ts:606` | LOG_AND_RETURN_DEFAULT | this.log.error('Failed to create app:', error) this.activeAppStreams.delete(appId) return  |
| `packages/services/src/lib/ai/ai.ts:678` | LOG_ONLY | this.log.error('Error streaming app:', error) // TODO: have an error callback streamData.s |
| `packages/services/src/lib/ai/ai.ts:735` | LOG_AND_RETURN_DEFAULT | this.log.error('Failed to save custom tool:', error) return |
| `packages/services/src/lib/ai/ai.ts:745` | LOG_AND_RETURN_DEFAULT | this.log.error('Failed to delete custom tool:', error) return |
| `packages/services/src/lib/ai/chat.ts:469` | LOG_AND_RETURN_DEFAULT | this.log.error('Error determining if a screenshot is needed', e) return ChatMode.TextOnly |
| `packages/services/src/lib/ai/chat.ts:524` | LOG_AND_RETURN_DEFAULT | this.log.error('Error determining if a screenshot is needed', e) return ChatMode.TextOnly |
| `packages/services/src/lib/ai/chat.ts:636` | LOG_ONLY | this.log.error('Error preparing partial resource', resource.id, error) await this.resource |
| `packages/services/src/lib/ai/chat.ts:646` | LOG_ONLY | this.log.error('Error checking and preparing partial resources', error) |
| `packages/services/src/lib/ai/chat.ts:973` | LOG_AND_RETURN_DEFAULT | this.log.error('Error creating chat completion', e) return { chat: this, output: null, err |
| `packages/services/src/lib/ai/chat.ts:1071` | LOG_AND_RETURN_DEFAULT | this.log.error('Error generating title', e) return null |
| `packages/services/src/lib/ai/context/activeTab.ts:193` | LOG_AND_RETURN_DEFAULT | this.log.error('Error updating active tab', error) this.item.set(null) return null |
| `packages/services/src/lib/ai/context/history.ts:134` | LOG_AND_RETURN_DEFAULT | this.log.error('Error creating resource for history entry', entry, error) return null |
| `packages/services/src/lib/ai/context/resource.ts:183` | LOG_AND_RETURN_DEFAULT | this.log.error('Failed to get resource ids', error) return [] |
| `packages/services/src/lib/ai/context/resource.ts:298` | LOG_ONLY | this.log.error('Error generating prompts', e) resolve([]) |
| `packages/services/src/lib/ai/context/web.ts:43` | LOG_AND_RETURN_DEFAULT | this.log.error('Error creating resource for page', link, error) return null |
| `packages/services/src/lib/ai/contextManager.ts:969` | LOG_AND_RETURN_DEFAULT | this.log.error('Error generating simple prompts', error) return [] |
| `packages/services/src/lib/ai/contextManager.ts:1023` | LOG_AND_RETURN_DEFAULT | this.log.error('Error getting prompts for item', err) return [] |
| `packages/services/src/lib/ai/contextManagerWCV.ts:350` | LOG_AND_RETURN_DEFAULT | this.log.error('Error getting prompts for context manager', err) this.generatedPrompts.set |
| `packages/services/src/lib/ai/helpers.ts:531` | LOG_ONLY | log.error('Error creating code resource', e) |
| `packages/services/src/lib/browser/browser.svelte.ts:275` | LOG_ONLY | this.log.error('Failed to handle citation click event:', err) |
| `packages/services/src/lib/browser/browser.svelte.ts:356` | LOG_ONLY | this.log.error('Failed to trigger ask action:', error) |
| `packages/services/src/lib/browser/browser.svelte.ts:471` | LOG_ONLY | this.log.error('Error preparing new note view:', error) |
| `packages/services/src/lib/browser/browser.svelte.ts:517` | LOG_ONLY | this.log.error('Failed to update name of preloaded new note view resource', id, error) |
| `packages/services/src/lib/browser/browser.svelte.ts:527` | LOG_ONLY | this.log.error('Failed to update content of preloaded new note view resource', id, error) |
| `packages/services/src/lib/browser/browser.svelte.ts:548` | LOG_AND_RETURN_DEFAULT | this.log.error('Error reusing new note view:', error) return null |
| `packages/services/src/lib/browser/browser.svelte.ts:619` | LOG_ONLY | this.log.error('Failed to trigger ask action:', error) |
| `packages/services/src/lib/browser/browser.svelte.ts:657` | LOG_ONLY | this.log.error('Failed to trigger ask action:', error) |
| `packages/services/src/lib/browser/browser.svelte.ts:814` | LOG_AND_RETURN_DEFAULT | this.log.error('Error fetching search suggestions:', error) return [] |
| `packages/services/src/lib/browser/browser.svelte.ts:978` | LOG_ONLY | this.log.error('Failed to save link', err) |
| `packages/services/src/lib/downloads.svelte.ts:139` | LOG_AND_RETURN_DEFAULT | this.log.error('download path error', err) return { path: null, copyToDownloads: false } |
| `packages/services/src/lib/downloads.svelte.ts:186` | LOG_ONLY | this.log.error('download updated error', err) this.downloads.delete(data.id) |
| `packages/services/src/lib/downloads.svelte.ts:247` | LOG_ONLY | this.log.error('download done error', err) this.downloads.delete(data.id) |
| `packages/services/src/lib/history.ts:84` | RETURN_DEFAULT_SILENT | return '' |
| `packages/services/src/lib/history.ts:96` | RETURN_DEFAULT_SILENT | return '' |
| `packages/services/src/lib/history.ts:104` | RETURN_DEFAULT_SILENT | return '' |
| `packages/services/src/lib/history.ts:114` | RETURN_DEFAULT_SILENT | return '' |
| `packages/services/src/lib/ipc/ipc.ts:85` | HANDLE_SILENT | event.sender.send(responseName, { id, error: error.message }) |
| `packages/services/src/lib/ipc/ipc.ts:194` | HANDLE_SILENT | handleError( err instanceof Error ? err : new Error('Failed to send request to renderer')  |
| `packages/services/src/lib/mediaImporter.ts:77` | LOG_AND_RETURN_DEFAULT | log.debug('failed to create image card: ', { image: img, err: err }) return null |
| `packages/services/src/lib/mediaImporter.ts:104` | LOG_AND_RETURN_DEFAULT | log.debug('failed to parse rich text data', err) return false |
| `packages/services/src/lib/mediaImporter.ts:470` | LOG_ONLY | log.error('Error reading from navigator.clipboard:', error) |
| `packages/services/src/lib/mentions/mentionService.ts:248` | LOG_ONLY | this.log.error('Search failed:', error) this.searchState.update((state) => ({ ...state, is |
| `packages/services/src/lib/mentions/mentionService.ts:272` | LOG_ONLY | this.log.warn('Local provider ${provider.name} failed:', error) |
| `packages/services/src/lib/mentions/mentionService.ts:309` | LOG_AND_RETURN_DEFAULT | this.log.warn('Async provider ${provider.name} failed:', error) return [] |
| `packages/services/src/lib/mentions/providers/NotebookMentionProvider.ts:51` | LOG_AND_RETURN_DEFAULT | this.log.error('Error fetching tabs for mentions:', error) return [] |
| `packages/services/src/lib/mentions/providers/NotebookMentionProvider.ts:63` | LOG_AND_RETURN_DEFAULT | this.log.error('Error fetching Google suggestions:', error) return [] |
| `packages/services/src/lib/mentions/providers/ResourceMentionProvider.ts:64` | LOG_AND_RETURN_DEFAULT | this.log.error('Error fetching tabs for mentions:', error) return [] |
| `packages/services/src/lib/mentions/providers/ResourceMentionProvider.ts:92` | LOG_AND_RETURN_DEFAULT | this.log.error('Error fetching Google suggestions:', error) return [] |
| `packages/services/src/lib/mentions/providers/TabsMentionProvider.ts:114` | LOG_AND_RETURN_DEFAULT | this.log.error('Error fetching tabs for mentions:', error) return [] |
| `packages/services/src/lib/messagePort/messagePortService.ts:74` | LOG_ONLY | console.error('Error processing queued message of type ${type}:', error) |
| `packages/services/src/lib/messagePort/messagePortService.ts:160` | LOG_ONLY | console.error('Error handling message:', error) this.clientPostMessage?.({ type: '${payloa |
| `packages/services/src/lib/messagePort/messagePortService.ts:174` | LOG_ONLY | console.error('Error handling message:', error) this.clientPostMessage?.({ type: '${payloa |
| `packages/services/src/lib/messagePort/messagePortService.ts:340` | HANDLE_SILENT | this.primaryPostMessage?.(event.portId, { type: '${name}:error', data: error instanceof Er |
| `packages/services/src/lib/notebooks/notebookManager.svelte.ts:128` | LOG_ONLY | this.log.warn('Failed to refresh notebook contents:', notebook.id, error) |
| `packages/services/src/lib/notebooks/notebookManager.svelte.ts:209` | LOG_ONLY | this.log.warn('Failed to refresh resource metadata:', resourceId, error) |
| `packages/services/src/lib/notebooks/notebookManager.svelte.ts:218` | LOG_ONLY | this.log.warn('Failed to refresh notebook contents:', notebook.id, error) |
| `packages/services/src/lib/notebooks/notebookManager.svelte.ts:494` | PROMISE_LOG_ONLY | this.log.warn('Lock rejected @ getNotebook( |
| `packages/services/src/lib/notebooks/notebookManager.svelte.ts:517` | HANDLE_SILENT | rej(error) |
| `packages/services/src/lib/notebooks/notebookManager.svelte.ts:841` | EMPTY | // this.log.error('failed to move notebook:', error) // throw new Error('Failed to move no |
| `packages/services/src/lib/notebooks/notebookManager.svelte.ts:858` | LOG_AND_RETURN_DEFAULT | this.log.error('Failed to load notebook title:', error) return 'maxus notebook' |
| `packages/services/src/lib/notebooks/notebookManager.svelte.ts:889` | LOG_AND_RETURN_DEFAULT | this.log.error('Failed to get settings:', error) return undefined |
| `packages/services/src/lib/resources/resourcePreview.ts:536` | LOG_AND_HANDLE | log.error('Failed to load resource', e) previewData = { type: resource.type, title: resour |
| `packages/services/src/lib/resources/resources.svelte.ts:576` | LOG_ONLY | this.log.error('Failed to refresh resource', this.id, error) |
| `packages/services/src/lib/resources/resources.svelte.ts:663` | LOG_ONLY | this.log.error('failed to update resource data with parsed JSON', error) |
| `packages/services/src/lib/resources/resources.svelte.ts:1399` | LOG_ONLY | this.log.error('failed to unmark resource as empty', resourceId, error) // ignore |
| `packages/services/src/lib/resources/resources.svelte.ts:1968` | LOG_AND_HANDLE | console.error('failed to load snapshots from storage:', e) this.snapshots = [] |
| `packages/services/src/lib/resources/resources.svelte.ts:1984` | LOG_ONLY | console.error('failed to save snapshots to storage:', e) |
| `packages/services/src/lib/sync.ts:207` | LOG_AND_HANDLE | this.log.error('sync error', e) const message = e instanceof Error ? e.message : 'bilinmey |
| `packages/services/src/lib/tabs/tabs.svelte.ts:463` | LOG_AND_RETURN_DEFAULT | this.log.error('Error getting tab:', error) return null |
| `packages/services/src/lib/tabs/tabs.svelte.ts:487` | LOG_AND_RETURN_DEFAULT | this.log.error('Error updating tab:', error) return false |
| `packages/services/src/lib/tabs/tabs.svelte.ts:533` | LOG_ONLY | this.log.error('Error closing tab:', error) |
| `packages/services/src/lib/tabs/tabs.svelte.ts:595` | LOG_ONLY | this.log.error('Error deleting tab:', error) |
| `packages/services/src/lib/tabs/tabs.svelte.ts:637` | LOG_ONLY | this.log.error('Error activating tab:', err) |
| `packages/services/src/lib/tabs/tabs.svelte.ts:689` | LOG_ONLY | this.log.error('Error reordering tab:', error) |
| `packages/services/src/lib/tabs/tabs.svelte.ts:719` | LOG_ONLY | this.log.error('Error pinning tab:', error) |
| `packages/services/src/lib/tabs/tabs.svelte.ts:749` | LOG_ONLY | this.log.error('Error unpinning tab:', error) |
| `packages/services/src/lib/tabs/tabs.svelte.ts:762` | LOG_ONLY | this.log.error('Error opening new tab page:', error) |
| `packages/services/src/lib/tabs/tabs.svelte.ts:806` | LOG_ONLY | this.log.error('Error changing active tab URL:', error) |
| `packages/services/src/lib/tabs/tabs.svelte.ts:826` | LOG_ONLY | this.log.error('Error reopening last closed tab:', error) |
| `packages/services/src/lib/teletype/providers/AskProvider.ts:50` | LOG_ONLY | this.log.error('Failed to trigger ask action:', error) |
| `packages/services/src/lib/teletype/providers/HostnameProvider.ts:38` | LOG_ONLY | this.log.error('Failed to fetch search suggestions:', error) |
| `packages/services/src/lib/teletype/providers/HostnameProvider.ts:76` | LOG_AND_RETURN_DEFAULT | this.log.error('Error fetching Google suggestions:', error) return [] |
| `packages/services/src/lib/teletype/providers/NotebooksProvider.ts:45` | LOG_ONLY | this.log.error('Failed to fetch search suggestions:', error) |
| `packages/services/src/lib/teletype/providers/NotebooksProvider.ts:74` | LOG_AND_RETURN_DEFAULT | this.log.error('Error fetching Google suggestions:', error) return [] |
| `packages/services/src/lib/teletype/providers/SearchProvider.ts:35` | LOG_ONLY | this.log.error('Failed to fetch search suggestions:', error) |
| `packages/services/src/lib/teletype/providers/SearchProvider.ts:74` | LOG_AND_RETURN_DEFAULT | this.log.error('Error fetching Google suggestions:', error) return [] |
| `packages/services/src/lib/teletype/teletypeService.ts:305` | LOG_ONLY | this.log.error('Failed to navigate to URL:', error) |
| `packages/services/src/lib/teletype/teletypeService.ts:352` | LOG_ONLY | this.log.error('Local search failed:', error) |
| `packages/services/src/lib/teletype/teletypeService.ts:407` | LOG_ONLY | this.log.error('Remote search failed:', error) |
| `packages/services/src/lib/teletype/teletypeService.ts:530` | LOG_AND_RETURN_DEFAULT | this.log.error('Failed to get remote actions:', error) return [] |
| `packages/services/src/lib/teletype/teletypeServiceCore.ts:196` | LOG_ONLY | this.log.error('Provider ${provider.name} failed:', error) |
| `packages/services/src/lib/views/boundsDispatcher.ts:40` | HANDLE_SILENT | this.applied = undefined if (!this.disposed) this.onError(error) |
| `packages/services/src/lib/views/previewCapture.ts:33` | HANDLE_SILENT | onError(error) |
| `packages/services/src/lib/views/siteLock.ts:38` | RETURN_DEFAULT_SILENT | return false |
| `packages/services/src/lib/views/viewEventRouter.ts:33` | HANDLE_SILENT | this.onError(error) |
| `packages/services/src/lib/views/viewManager.svelte.ts:248` | LOG_ONLY | this.log.warn('View pool warm-up failed:', type, error) |
| `packages/services/src/lib/views/viewManager.svelte.ts:613` | LOG_ONLY | this.log.error('Error preparing notebook view:', error) |
| `packages/services/src/lib/views/viewManager.svelte.ts:638` | LOG_ONLY | this.log.error('Error opening new homepage:', error) |
| `packages/services/src/lib/views/webContentsView.svelte.ts:330` | LOG_ONLY | this.log.error('URL parsing error:', err) |
| `packages/services/src/lib/views/webContentsView.svelte.ts:667` | LOG_ONLY | this.log.warn('Failed to read navigation history:', error) |
| `packages/services/src/lib/views/webContentsView.svelte.ts:713` | LOG_ONLY | this.log.error('Failed to add history entry', error) |
| `packages/services/src/lib/views/webContentsView.svelte.ts:968` | LOG_ONLY | this.log.error('Error while refreshing background color:', error) this.view.backgroundColo |
| `packages/services/src/lib/views/webContentsView.svelte.ts:1351` | LOG_ONLY | this.log.error('error highlighting text', e) |
| `packages/services/src/lib/views/webContentsView.svelte.ts:1385` | LOG_ONLY | this.log.warn('Failed to clean up renderer subscriptions:', error) |
| `packages/services/src/lib/views/webContentsView.svelte.ts:1604` | PROMISE_LOG_ONLY | this.log.warn('Failed to update site lock:', error |
| `packages/services/src/lib/views/webContentsView.svelte.ts:1809` | LOG_ONLY | this.log.warn('Failed to release native renderer:', error) |
| `packages/services/src/lib/views/webContentsView.svelte.ts:1845` | LOG_ONLY | // A pinned tab that silently fails to lock would navigate off-site unnoticed. this.log.er |
| `packages/services/src/lib/views/webContentsView.svelte.ts:2248` | LOG_ONLY | this.log.error('failed to refresh resource with page', fetchedResource.id, e) fetchedResou |
| `packages/ui/src/lib/components/Dialog/Dialog.svelte:74` | HANDLE_SILENT | rej(e) |
| `packages/ui/src/lib/components/Importer/ImporterV2.svelte:115` | LOG_AND_HANDLE | log.error('Error importing history:', error) // Simulate a delay to show the error state a |
| `packages/ui/src/lib/components/Importer/ImporterV2.svelte:136` | LOG_AND_HANDLE | log.error('Error importing bookmarks:', error) // Simulate a delay to show the error state |
| `packages/ui/src/lib/components/Importer/ImporterV2.svelte:173` | LOG_ONLY | log.error('Error importing data:', error) |
| `packages/ui/src/lib/components/Note/Note.svelte:508` | LOG_AND_HANDLE | toast?.error('Yapıştırılan öğeler içe aktarılamadı!') log.error(e) |
| `packages/ui/src/lib/components/Note/Note.svelte:580` | LOG_AND_RETURN_DEFAULT | log.error('Error submitting chat message', err) return false |
| `packages/ui/src/lib/components/Note/Note.svelte:801` | LOG_ONLY | log.error('AI çıktısı oluşturulurken hata', err) toasts.error('AI çıktısı oluşturulurken b |
| `packages/ui/src/lib/components/Note/Note.svelte:890` | LOG_ONLY | log.error('Error handling mention click', e) toasts.error('Bahsetme tıklaması işlenemedi') |
| `packages/ui/src/lib/components/Note/Note.svelte:1067` | LOG_AND_RETURN_DEFAULT | // log.error('Error selecting context', e) // toasts.error('Failed to select context') //  |
| `packages/ui/src/lib/components/Note/Note.svelte:1119` | LOG_ONLY | log.error('Error handling web search completed', e) toasts.error('Web arama sonuçları işle |
| `packages/ui/src/lib/components/Note/Note.svelte:1154` | LOG_ONLY | log.error('Error handling note button click', e) toasts.error('Not düğmesi tıklaması işlen |
| `packages/ui/src/lib/components/Note/Note.svelte:1328` | LOG_ONLY | log.error('Error doing magic', e) toasts.error('Otomatik tamamlama başarısız') |
| `packages/ui/src/lib/components/Note/Note.svelte:1374` | LOG_ONLY | log.error('Error generating prompts', e) toasts.error('Öneriler oluşturulamadı') |
| `packages/ui/src/lib/components/Note/Note.svelte:1395` | LOG_ONLY | log.error('Error doing magic', e) |
| `packages/ui/src/lib/components/Note/Note.svelte:1417` | LOG_ONLY | log.error('Error doing magic', e) toasts.error('Öneri oluşturulamadı') |
| `packages/ui/src/lib/components/Note/Note.svelte:1493` | LOG_ONLY | log.error('Error inserting surflet', err) |
| `packages/ui/src/lib/components/Note/Note.svelte:1556` | LOG_ONLY | // Use debug level instead of error to avoid spamming console log.debug('Could not update  |
| `packages/ui/src/lib/components/Note/Note.svelte:1603` | LOG_ONLY | log.error('Error doing magic', e) |
| `packages/ui/src/lib/components/Note/Note.svelte:1704` | LOG_ONLY | log.error('Error inserting onboarding mention', error) toasts.error('Bahsetme eklenemedi') |
| `packages/ui/src/lib/components/Note/Note.svelte:1738` | LOG_ONLY | log.error('Error inserting UseAsDefaultBrowser extension', err) toasts.error('Varsayılan t |
| `packages/ui/src/lib/components/Note/Note.svelte:1788` | LOG_ONLY | log.error('Error inserting extension', err) toasts.error('İçerik eklenemedi') |
| `packages/ui/src/lib/components/Note/Note.svelte:1852` | LOG_ONLY | log.error('Error inserting onboarding footer', err) toasts.error('Kaynak bağlantıları ekle |
| `packages/ui/src/lib/components/Tree/TreeDragItem.svelte:71` | LOG_ONLY | console.error('[TreeDragItem] Error in onDragStart handler:', error) |
| `packages/ui/src/lib/components/Tree/TreeDragItem.svelte:100` | LOG_ONLY | console.error('[TreeDragItem] Error in onDragEnd handler:', error) |
| `packages/ui/src/lib/components/Tree/TreeDragZone.svelte:172` | LOG_ONLY | console.error('[TreeDragZone] Drop operation failed:', error) event.abort() |
| `packages/ui/src/lib/components/Tree/tree.select.svelte.ts:55` | EMPTY |  |
| `packages/ui/src/lib/components/Tree/tree.store.svelte.ts:52` | LOG_AND_HANDLE | log.warn('Failed to restore persisted state:', error) // Even if restore fails, enable sav |
| `packages/ui/src/lib/components/Tree/tree.store.svelte.ts:121` | LOG_ONLY | console.error('[tree] failed to load children for node', nodeId, error) state = treeUtils. |
| `packages/ui/src/lib/components/Utils/NotebookLoader.svelte:94` | LOG_ONLY | log.error('Error running notebook search', error) |
| `packages/ui/src/lib/components/Utils/NotebookLoader.svelte:127` | LOG_ONLY | log.error('Error loading notebook', error) |
| `packages/ui/src/lib/components/Utils/SurfLoader.svelte:102` | LOG_ONLY | console.error(e) |
| `packages/ui/src/lib/components/Utils/SurfLoader.svelte:154` | LOG_ONLY | console.error('Error loading resources', error) |
| `packages/ui/src/lib/components/Utils/SurfLoader.svelte:175` | LOG_ONLY | console.error('Error loading more resources', error) |
| `packages/ui/src/lib/components/legacy/Notifier/Notification.svelte:47` | HANDLE_SILENT | rej(e) |
| `packages/utils/src/browser/clipboard.ts:11` | LOG_ONLY | console.error(error) |
| `packages/utils/src/browser/clipboard.ts:30` | LOG_ONLY | console.error('Failed to copy: ', err) |
| `packages/utils/src/browser/favicon.ts:39` | RETURN_DEFAULT_SILENT | return '' |
| `packages/utils/src/data/text.ts:13` | RETURN_DEFAULT_SILENT | return null |
| `packages/utils/src/data/time.ts:126` | RETURN_DEFAULT_SILENT | return null |
| `packages/utils/src/formatting/html-parsers.ts:49` | RETURN_DEFAULT_SILENT | return (node.children[0] as any)?.value \|\| url |
| `packages/utils/src/formatting/html-parsers.ts:61` | LOG_ONLY | console.error('Error processing citation:', error) |
| `packages/utils/src/formatting/html-parsers.ts:134` | LOG_AND_RETURN_DEFAULT | console.error('Error processing websearch:', error) // Fallback to original HTML if parsin |
| `packages/utils/src/formatting/html-parsers.ts:172` | LOG_AND_RETURN_DEFAULT | console.error('Error processing surflet:', error) // Fallback to original HTML if parsing  |
| `packages/utils/src/formatting/html-parsers.ts:220` | LOG_AND_RETURN_DEFAULT | console.error('Error processing mention span:', error) return defaultHandlers.span(state,  |
| `packages/utils/src/formatting/html-parsers.ts:248` | LOG_AND_RETURN_DEFAULT | console.error('Error processing title div:', error) return defaultHandlers.div(state, node |
| `packages/utils/src/formatting/url.ts:17` | RETURN_DEFAULT_SILENT | return url |
| `packages/utils/src/formatting/url.ts:28` | RETURN_DEFAULT_SILENT | return null |
| `packages/utils/src/formatting/url.ts:36` | RETURN_DEFAULT_SILENT | return null |
| `packages/utils/src/formatting/url.ts:45` | RETURN_DEFAULT_SILENT | return false |
| `packages/utils/src/formatting/url.ts:58` | RETURN_DEFAULT_SILENT | try { const probe = new URL('https://${url}', base?.origin) if (probe.hostname === 'localh |
| `packages/utils/src/formatting/url.ts:70` | RETURN_DEFAULT_SILENT | return null |
| `packages/utils/src/formatting/url.ts:114` | RETURN_DEFAULT_SILENT | return null |
| `packages/utils/src/formatting/url.ts:173` | LOG_AND_RETURN_DEFAULT | console.error('Error parsing URL:', error) return '' // or return some default error indic |
| `packages/utils/src/formatting/url.ts:191` | RETURN_DEFAULT_SILENT | return false |
| `packages/utils/src/formatting/url.ts:262` | RETURN_DEFAULT_SILENT | return '' |
| `packages/utils/src/formatting/url.ts:271` | RETURN_DEFAULT_SILENT | return null |
| `packages/utils/src/formatting/url.ts:280` | RETURN_DEFAULT_SILENT | return null |
| `packages/utils/src/formatting/url.ts:289` | RETURN_DEFAULT_SILENT | return null |
| `packages/utils/src/formatting/url.ts:305` | RETURN_DEFAULT_SILENT | return false |
| `packages/utils/src/formatting/url.ts:371` | RETURN_DEFAULT_SILENT | return a === b |
| `packages/utils/src/formatting/url.ts:422` | RETURN_DEFAULT_SILENT | return url |
| `packages/utils/src/formatting/url.ts:500` | RETURN_DEFAULT_SILENT | return null |
| `packages/utils/src/formatting/url.ts:546` | RETURN_DEFAULT_SILENT | return url |
| `packages/utils/src/formatting/url.ts:567` | RETURN_DEFAULT_SILENT | return title |
| `packages/web-parser/src/sites/notion.ts:205` | LOG_AND_RETURN_DEFAULT | console.error('Error getting post data', e) return null |
| `packages/web-parser/src/sites/reddit.ts:134` | LOG_AND_RETURN_DEFAULT | console.error('Error getting post data', e) return null |
| `packages/web-parser/src/sites/slack.ts:126` | LOG_AND_RETURN_DEFAULT | console.error('Error parsing timestamp', id, e) return null |
| `packages/web-parser/src/sites/slack.ts:138` | LOG_AND_RETURN_DEFAULT | console.error('Error parsing author URL', messageURL, userId, e) return null |
| `packages/web-parser/src/sites/twitter.ts:153` | LOG_AND_RETURN_DEFAULT | console.error('Error getting post data', e) return null |
| `packages/web-parser/src/sites/twitter.ts:346` | LOG_AND_RETURN_DEFAULT | console.error('Error getting bookmarks', e) return null |
| `packages/web-parser/src/sites/typeform.ts:149` | LOG_AND_RETURN_DEFAULT | console.error('Error getting table data', e) return null |
| `packages/web-parser/src/sites/typeform.ts:172` | LOG_AND_RETURN_DEFAULT | console.error('Error getting table data', e) return null |
| `packages/web-parser/src/sites/youtube.ts:437` | LOG_AND_RETURN_DEFAULT | console.error('Error getting post data', e) return null |
| `packages/web-parser/src/utils.ts:16` | RETURN_DEFAULT_SILENT | return null |
| `scripts/omarchy/benchmark.mjs:97` | LOG_AND_HANDLE | console.error(error.message); process.exitCode = 1 |
| `scripts/omarchy/measure.mjs:104` | LOG_AND_HANDLE | console.error(error.message); process.exitCode = 1 |
