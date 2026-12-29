<script lang="ts">
  import { onDestroy, onMount } from 'svelte'
  import { Icon } from '@deta/icons'

  type BrowserExtensionView = {
    id: string
    path: string
    name: string
    version: string
    manifestVersion: 2 | 3
    source: 'webstore' | 'crx' | 'unpacked'
    sourceUrl?: string
    enabled: boolean
    pinned: boolean
    loaded: boolean
    iconDataUrl: string | null
    popupPath: string | null
    optionsPath: string | null
    permissions: string[]
    installedAt: string
  }

  const CHROME_WEB_STORE_URL = 'https://chromewebstore.google.com/'

  let extensions: BrowserExtensionView[] = []
  let loading = true
  let busy = false
  let storeInput = ''
  let statusNote = ''
  let errorNote = ''
  let unsubChanged: (() => void) | null = null

  async function refresh() {
    try {
      const list = await window.api.browserExtensionsList?.()
      extensions = Array.isArray(list) ? (list as BrowserExtensionView[]) : []
    } catch {
      extensions = []
    } finally {
      loading = false
    }
  }

  onMount(() => {
    void refresh()
    unsubChanged =
      window.preloadEvents?.onBrowserExtensionsChanged?.((next) => {
        if (Array.isArray(next)) {
          extensions = next as BrowserExtensionView[]
        }
      }) ?? null
  })

  onDestroy(() => {
    unsubChanged?.()
  })

  function clearFeedback() {
    statusNote = ''
    errorNote = ''
  }

  async function handleInstallFromStore() {
    const raw = storeInput.trim()
    if (!raw || busy) return
    clearFeedback()
    busy = true
    try {
      const res = await window.api.browserExtensionsInstallWebStore(raw)
      if (res?.ok && res.extension) {
        storeInput = ''
        statusNote = `${res.extension.name} (v${res.extension.version}) CRX3 doğrulamasıyla kuruldu.`
      } else if (res?.cancelled) {
        statusNote = 'Kurulum iptal edildi.'
      } else {
        errorNote = res?.error || 'Chrome Web Mağazası eklentisi kurulamadı.'
      }
    } catch (err) {
      errorNote = err instanceof Error ? err.message : 'Eklenti kurulamadı.'
    } finally {
      busy = false
      await refresh()
    }
  }

  async function handleInstallCrx() {
    if (busy) return
    clearFeedback()
    busy = true
    try {
      const res = await window.api.browserExtensionsInstallCrx()
      if (res?.ok && res.extension) {
        statusNote = `${res.extension.name} (.crx) doğrulandı ve kuruldu.`
      } else if (!res?.cancelled) {
        errorNote = res?.error || '.crx paketi kurulamadı.'
      }
    } catch (err) {
      errorNote = err instanceof Error ? err.message : '.crx paketi kurulamadı.'
    } finally {
      busy = false
      await refresh()
    }
  }

  async function handleInstallUnpacked() {
    if (busy) return
    clearFeedback()
    busy = true
    try {
      const res = await window.api.browserExtensionsInstallUnpacked()
      if (res?.ok && res.extension) {
        statusNote = `${res.extension.name} klasörden yüklendi.`
      } else if (!res?.cancelled) {
        errorNote = res?.error || 'Eklenti klasörü yüklenemedi.'
      }
    } catch (err) {
      errorNote = err instanceof Error ? err.message : 'Eklenti klasörü yüklenemedi.'
    } finally {
      busy = false
      await refresh()
    }
  }

  async function handleToggleEnabled(ext: BrowserExtensionView, enabled: boolean) {
    clearFeedback()
    const res = await window.api.browserExtensionsSetEnabled(ext.id, enabled)
    if (!res?.ok) {
      errorNote = res?.error || 'Eklenti durumu güncellenemedi.'
    }
    await refresh()
  }

  async function handleTogglePinned(ext: BrowserExtensionView) {
    clearFeedback()
    const res = await window.api.browserExtensionsSetPinned(ext.id, !ext.pinned)
    if (!res?.ok) {
      errorNote = res?.error || 'Araç çubuğu sabitleme güncellenemedi.'
    }
    await refresh()
  }

  async function handleOpenPopup(ext: BrowserExtensionView) {
    clearFeedback()
    const res = await window.api.browserExtensionsOpenAction(ext.id)
    if (!res?.ok) {
      errorNote = res?.error || 'Eklenti penceresi açılamadı.'
    }
  }

  async function handleOpenOptions(ext: BrowserExtensionView) {
    clearFeedback()
    const res = await window.api.browserExtensionsOpenOptions(ext.id)
    if (!res?.ok) {
      errorNote = res?.error || 'Eklenti ayarları açılamadı.'
    }
  }

  async function handleRemove(ext: BrowserExtensionView) {
    if (busy) return
    clearFeedback()
    busy = true
    try {
      const res = await window.api.browserExtensionsRemove(ext.id)
      if (res?.ok) {
        statusNote = `${ext.name} kaldırıldı.`
      } else {
        errorNote = res?.error || 'Eklenti kaldırılamadı.'
      }
    } finally {
      busy = false
      await refresh()
    }
  }

  function openChromeWebStore() {
    window.api.openURL(CHROME_WEB_STORE_URL, true)
  }

  function sourceLabel(source: BrowserExtensionView['source']): string {
    if (source === 'webstore') return 'Web Mağazası'
    if (source === 'crx') return 'CRX3 Paketi'
    return 'Yerel Klasör'
  }
</script>

<section class="card">
  <div class="card-head">
    <h3>Chrome Web Mağazası ve Yerel Kurulum</h3>
    <button type="button" class="btn small" on:click={openChromeWebStore}>
      Chrome Web Mağazası’nı Aç
    </button>
  </div>
  <p class="muted">
    Chrome Web Mağazası’nda bir eklenti sayfasını açtığında adres çubuğunda otomatik olarak
    <strong>+ Surf’e Ekle</strong> düğmesi çıkar. İstersen aşağıya doğrudan mağaza bağlantısı veya 32
    karakterli eklenti kimliği yapıştırarak da kurabilirsin.
  </p>

  <form class="install-row" on:submit|preventDefault={handleInstallFromStore}>
    <input
      type="text"
      class="input"
      bind:value={storeInput}
      placeholder="https://chromewebstore.google.com/detail/... veya 32 karakterli kimlik"
      disabled={busy}
    />
    <button type="submit" class="btn primary" disabled={busy || !storeInput.trim()}>
      {busy ? 'Kuruluyor…' : 'Mağazadan Kur'}
    </button>
  </form>

  <div class="action-row">
    <button type="button" class="btn" on:click={handleInstallCrx} disabled={busy}>
      .crx Dosyası Kur (CRX3 Doğrulamalı)
    </button>
    <button type="button" class="btn" on:click={handleInstallUnpacked} disabled={busy}>
      Klasörden Kur (Unpacked)
    </button>
  </div>

  {#if statusNote}
    <p class="ok-note">{statusNote}</p>
  {/if}
  {#if errorNote}
    <p class="error-note">{errorNote}</p>
  {/if}
</section>

<section class="card">
  <div class="card-head">
    <h3>Kurulu Eklentiler ({extensions.length})</h3>
    <span class="badge-soft">Normal Tarama Profili</span>
  </div>

  {#if loading}
    <p class="muted">Eklentiler yükleniyor…</p>
  {:else if extensions.length === 0}
    <p class="muted">
      Henüz kurulu Chrome eklentisi yok. Chrome Web Mağazası’ndan beğendiğin eklentiyi açıp
      <strong>+ Surf’e Ekle</strong> ile tek tıkla kurabilirsin.
    </p>
  {:else}
    <ul class="ext-list">
      {#each extensions as ext (ext.id)}
        <li class="ext-item" class:disabled={!ext.enabled}>
          <div class="ext-main">
            <div class="ext-icon">
              {#if ext.iconDataUrl}
                <img src={ext.iconDataUrl} alt="" width="28" height="28" />
              {:else}
                <Icon name="puzzle" size="20" />
              {/if}
            </div>
            <div class="ext-info">
              <div class="ext-title-row">
                <strong>{ext.name}</strong>
                <span class="pill">v{ext.version}</span>
                <span class="pill">MV{ext.manifestVersion}</span>
                <span class="pill">{sourceLabel(ext.source)}</span>
                <span class="pill safe" title="nitorel.com ve nitorel.surf alan adlarında engelli">
                  nitorel.com korumalı
                </span>
              </div>
              {#if ext.permissions.length > 0}
                <small class="ext-perms">
                  İzinler:
                  {ext.permissions.slice(0, 6).join(', ')}
                  {#if ext.permissions.length > 6}
                    +{ext.permissions.length - 6} daha
                  {/if}
                </small>
              {/if}
            </div>
          </div>

          <div class="ext-actions">
            {#if ext.enabled && ext.loaded && ext.popupPath}
              <button type="button" class="btn small" on:click={() => handleOpenPopup(ext)}>
                Açılır Pencere
              </button>
            {/if}
            {#if ext.enabled && ext.loaded && ext.optionsPath}
              <button type="button" class="btn small" on:click={() => handleOpenOptions(ext)}>
                Ayarlar
              </button>
            {/if}
            <button
              type="button"
              class="btn small"
              class:pinned={ext.pinned}
              on:click={() => handleTogglePinned(ext)}
              title={ext.pinned ? 'Araç çubuğundan kaldır' : 'Araç çubuğuna sabitle'}
            >
              {ext.pinned ? 'Sabitli' : 'Sabitle'}
            </button>
            <input
              type="checkbox"
              class="switch"
              aria-label={`${ext.name} etkinleştir`}
              checked={ext.enabled}
              on:change={(e) => handleToggleEnabled(ext, e.currentTarget.checked)}
            />
            <button
              type="button"
              class="btn small danger"
              on:click={() => handleRemove(ext)}
              disabled={busy}
            >
              Kaldır
            </button>
          </div>
        </li>
      {/each}
    </ul>
  {/if}
</section>

<section class="card">
  <h3>Güvenlik ve Uyumluluk Sınırları</h3>
  <ul class="notes-list">
    <li>
      <strong>CRX3 kriptografik doğrulama:</strong> Mağazadan indirilen veya yerel <code>.crx</code>
      paketleri açılmadan önce yayıncı imzası ve eklenti kimliği doğrulanır.
    </li>
    <li>
      <strong>Nitorel ve yerel dosya koruması:</strong> Eklentiler <code>*.nitorel.com</code>,
      <code>*.nitorel.surf</code> sayfalarına, yerel <code>file://</code> dosyalarına ve izole
      çalışma alanlarına erişemez. <code>nativeMessaging</code> ve <code>debugger</code> izinleri reddedilir.
    </li>
    <li>
      <strong>Desteklenen Chrome API’leri:</strong> İçerik betikleri, <code>storage</code>,
      <code>scripting</code>, <code>runtime</code>, <code>alarms</code>, <code>i18n</code>, araç
      çubuğu açılır pencereleri ve Nitorel köprüsüyle <code>tabs</code> / <code>windows</code>
      çağrıları çalışır.
    </li>
    <li>
      <strong>Bilinen Electron sınırları:</strong> <code>declarativeNetRequest</code> ağ tabanlı
      reklam engelleyicileri (Surf’ün yerleşik reklam engelleyicisini kullan),
      <code>sidePanel</code>, <code>cookies</code> ve <code>chrome.identity</code> API’leri Electron
      çekirdeğinde henüz desteklenmez.
    </li>
  </ul>
</section>

<style lang="scss">
  .card {
    display: grid;
    gap: 12px;
    padding: 16px 18px;
    border-radius: 14px;
    border: 1px solid var(--line);
    background: var(--card);

    h3 {
      margin: 0;
      font-size: 0.96rem;
      font-weight: 700;
    }
  }

  .card-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
  }

  .muted {
    margin: 0;
    color: var(--sub);
    font-size: 0.82rem;
    line-height: 1.5;
  }

  .install-row {
    display: flex;
    gap: 8px;
    align-items: center;
  }

  .action-row {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    align-items: center;
  }

  .input {
    width: 100%;
    min-width: 0;
    min-height: 36px;
    padding: 6px 11px;
    border-radius: 10px;
    border: 1px solid var(--line);
    background: transparent;
    color: inherit;
    font: inherit;
    font-size: 0.84rem;
  }

  .btn {
    flex-shrink: 0;
    min-height: 36px;
    padding: 0 13px;
    border-radius: 10px;
    border: 1px solid var(--line);
    background: transparent;
    color: inherit;
    font: inherit;
    font-size: 0.83rem;
    font-weight: 600;
    cursor: pointer;

    &:hover:not(:disabled) {
      background: color-mix(in srgb, currentColor 6%, transparent);
    }

    &:disabled {
      opacity: 0.5;
      cursor: not-allowed;
    }

    &.primary {
      background: var(--nt-peach, #f2c48d);
      color: #1b1712;
      border-color: var(--nt-line, #1b1712);
    }

    &.small {
      min-height: 28px;
      padding: 0 9px;
      font-size: 0.76rem;
    }

    &.pinned {
      background: color-mix(in srgb, var(--nt-peach, #f2c48d) 35%, transparent);
    }

    &.danger {
      color: #dc2626;
    }
  }

  .badge-soft {
    font-size: 0.72rem;
    font-weight: 600;
    color: var(--sub);
    padding: 3px 8px;
    border-radius: 999px;
    border: 1px solid var(--line);
  }

  .ext-list {
    margin: 0;
    padding: 0;
    list-style: none;
    border: 1px solid var(--line);
    border-radius: 10px;
    overflow: hidden;
  }

  .ext-item {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 12px;

    & + & {
      border-top: 1px solid var(--line);
    }

    &.disabled {
      opacity: 0.65;
    }
  }

  .ext-main {
    display: flex;
    align-items: flex-start;
    gap: 10px;
    min-width: 0;
    flex: 1;
  }

  .ext-icon {
    width: 34px;
    height: 34px;
    border-radius: 9px;
    border: 1px solid var(--line);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
    overflow: hidden;

    img {
      width: 24px;
      height: 24px;
      object-fit: contain;
    }
  }

  .ext-info {
    display: grid;
    gap: 3px;
    min-width: 0;
  }

  .ext-title-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;

    strong {
      font-size: 0.88rem;
    }
  }

  .pill {
    font-size: 0.68rem;
    font-weight: 600;
    padding: 1px 6px;
    border-radius: 999px;
    border: 1px solid var(--line);
    color: var(--sub);

    &.safe {
      color: #15803d;
      border-color: color-mix(in srgb, #15803d 35%, transparent);
    }
  }

  .ext-perms {
    color: var(--sub);
    font-size: 0.76rem;
    line-height: 1.4;
  }

  .ext-actions {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-shrink: 0;
    flex-wrap: wrap;
    justify-content: flex-end;
  }

  .switch {
    appearance: none;
    flex: none;
    position: relative;
    width: 38px;
    height: 22px;
    margin: 0;
    border-radius: 999px;
    border: 1.5px solid var(--nt-line, #1b1712);
    background: color-mix(in srgb, currentColor 12%, transparent);
    cursor: pointer;

    &::after {
      content: '';
      position: absolute;
      top: 2px;
      left: 2px;
      width: 15px;
      height: 15px;
      border-radius: 50%;
      background: var(--nt-card, #fff);
      border: 1.5px solid var(--nt-line, #1b1712);
      transition: transform 140ms ease-out;
    }

    &:checked {
      background: var(--nt-peach, #f2c48d);
    }

    &:checked::after {
      transform: translateX(16px);
    }
  }

  .notes-list {
    margin: 0;
    padding-left: 18px;
    display: grid;
    gap: 6px;
    font-size: 0.8rem;
    color: var(--sub);
    line-height: 1.48;

    code {
      font-size: 0.76rem;
      padding: 1px 4px;
      border-radius: 4px;
      border: 1px solid var(--line);
    }
  }

  .ok-note {
    margin: 0;
    font-size: 0.8rem;
    color: #15803d;
  }

  .error-note {
    margin: 0;
    font-size: 0.8rem;
    color: #dc2626;
  }
</style>
