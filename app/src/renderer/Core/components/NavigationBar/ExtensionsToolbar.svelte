<svelte:options runes={true} />

<script lang="ts">
  import { onMount } from 'svelte'
  import { fromStore } from 'svelte/store'
  import { appLanguage, pickLang } from '@deta/utils/i18n'
  import { useBrowser } from '@deta/services/browser'
  import Overlay from '../Overlays/Overlay.svelte'

  const langState = fromStore(appLanguage)
  const L = (tr: string, en: string) => pickLang(tr, en, langState.current)
  import {
    extractChromeWebStoreExtensionId,
    type BrowserExtensionSummary
  } from '../../../../main/chromeWebStorePolicy'

  let { currentUrl = '' }: { currentUrl?: string } = $props()

  const browser = useBrowser()

  let extensions = $state<BrowserExtensionSummary[]>([])
  let popoverOpen = $state(false)
  let popoverBounds = $state({ x: 300, y: 48, width: 344, height: 420 })
  let puzzleBtnEl = $state<HTMLButtonElement | null>(null)
  let storeInput = $state('')
  let busy = $state(false)
  let statusMessage = $state('')
  let errorMessage = $state('')

  const pinnedExtensions = $derived(extensions.filter((e) => e.enabled && e.pinned))
  const storePageExtensionId = $derived(extractChromeWebStoreExtensionId(currentUrl))
  const storePageAlreadyInstalled = $derived(
    Boolean(storePageExtensionId && extensions.some((e) => e.id === storePageExtensionId))
  )

  async function refreshList() {
    try {
      const list = await window.api?.browserExtensionsList?.()
      if (Array.isArray(list)) extensions = list as BrowserExtensionSummary[]
    } catch {
      // ignore startup race
    }
  }

  onMount(() => {
    void refreshList()
    const unsub = window.preloadEvents?.onBrowserExtensionsChanged?.((list) => {
      if (Array.isArray(list)) extensions = list as BrowserExtensionSummary[]
    })
    return () => {
      unsub?.()
    }
  })

  function syncPopoverBounds(el: HTMLElement | null) {
    if (!el) return
    const rect = el.getBoundingClientRect()
    const width = 348
    const height = 430
    const x = Math.max(8, Math.min(Math.round(rect.right - width), window.innerWidth - width - 8))
    const y = Math.max(40, Math.round(rect.bottom + 6))
    popoverBounds = { x, y, width, height }
  }

  function openPopover(event: MouseEvent) {
    event.stopPropagation()
    if (popoverOpen) {
      popoverOpen = false
      return
    }
    syncPopoverBounds((event.currentTarget as HTMLElement | null) ?? puzzleBtnEl)
    statusMessage = ''
    errorMessage = ''
    popoverOpen = true
    void refreshList()
  }

  async function installFromWebStore(rawUrlOrId: string, opts?: { revealOnError?: boolean }) {
    if (busy || !rawUrlOrId.trim()) return
    busy = true
    errorMessage = ''
    statusMessage = L(
      'CRX3 paketi indiriliyor ve imzası doğrulanıyor…',
      'Downloading CRX3 package and verifying signature…'
    )
    try {
      const res = await window.api?.browserExtensionsInstallWebStore?.(rawUrlOrId.trim())
      if (Array.isArray(res?.extensions)) extensions = res.extensions as BrowserExtensionSummary[]
      if (res?.ok) {
        storeInput = ''
        statusMessage = L(
          `${res.extension?.name || 'Eklenti'} kuruldu.`,
          `${res.extension?.name || 'Extension'} installed.`
        )
      } else if (res?.cancelled) {
        statusMessage = ''
      } else {
        statusMessage = ''
        errorMessage = res?.error || L('Eklenti kurulamadı.', 'Could not install extension.')
        if (opts?.revealOnError && !popoverOpen) {
          syncPopoverBounds(puzzleBtnEl)
          popoverOpen = true
        }
      }
    } catch (err) {
      statusMessage = ''
      errorMessage =
        err instanceof Error
          ? err.message
          : L('Eklenti kurulamadı.', 'Could not install extension.')
      if (opts?.revealOnError && !popoverOpen) {
        syncPopoverBounds(puzzleBtnEl)
        popoverOpen = true
      }
    } finally {
      busy = false
    }
  }

  async function installCrx() {
    if (busy) return
    busy = true
    errorMessage = ''
    statusMessage = L('CRX3 imzası doğrulanıyor…', 'Verifying CRX3 signature…')
    try {
      const res = await window.api?.browserExtensionsInstallCrx?.()
      if (Array.isArray(res?.extensions)) extensions = res.extensions as BrowserExtensionSummary[]
      if (res?.ok)
        statusMessage = L(
          `${res.extension?.name || 'Eklenti'} kuruldu.`,
          `${res.extension?.name || 'Extension'} installed.`
        )
      else if (res?.cancelled) statusMessage = ''
      else {
        statusMessage = ''
        errorMessage = res?.error || L('CRX dosyası kurulamadı.', 'Could not install CRX file.')
      }
    } finally {
      busy = false
    }
  }

  async function installUnpacked() {
    if (busy) return
    busy = true
    errorMessage = ''
    statusMessage = L('Eklenti klasörü doğrulanıyor…', 'Verifying extension folder…')
    try {
      const res = await window.api?.browserExtensionsInstallUnpacked?.()
      if (Array.isArray(res?.extensions)) extensions = res.extensions as BrowserExtensionSummary[]
      if (res?.ok)
        statusMessage = L(
          `${res.extension?.name || 'Eklenti'} kuruldu.`,
          `${res.extension?.name || 'Extension'} installed.`
        )
      else if (res?.cancelled) statusMessage = ''
      else {
        statusMessage = ''
        errorMessage =
          res?.error || L('Eklenti klasörü kurulamadı.', 'Could not install extension folder.')
      }
    } finally {
      busy = false
    }
  }

  async function handleActionClick(ext: BrowserExtensionSummary, event: MouseEvent) {
    event.stopPropagation()
    const el = event.currentTarget as HTMLElement | null
    const rect = el?.getBoundingClientRect()
    popoverOpen = false
    await window.api?.browserExtensionsOpenAction?.(
      ext.id,
      rect ? { x: rect.right, y: rect.bottom } : undefined
    )
  }

  async function toggleEnabled(ext: BrowserExtensionSummary) {
    const res = await window.api?.browserExtensionsSetEnabled?.(ext.id, !ext.enabled)
    if (Array.isArray(res?.extensions)) extensions = res.extensions as BrowserExtensionSummary[]
  }

  async function togglePinned(ext: BrowserExtensionSummary) {
    const res = await window.api?.browserExtensionsSetPinned?.(ext.id, !ext.pinned)
    if (Array.isArray(res?.extensions)) extensions = res.extensions as BrowserExtensionSummary[]
  }

  async function removeExt(ext: BrowserExtensionSummary) {
    const res = await window.api?.browserExtensionsRemove?.(ext.id)
    if (Array.isArray(res?.extensions)) extensions = res.extensions as BrowserExtensionSummary[]
  }

  function openChromeWebStore() {
    popoverOpen = false
    void browser.navigateToUrl('https://chromewebstore.google.com/', { target: 'tab' })
  }

  function openExtensionsSettings() {
    popoverOpen = false
    void window.api?.openSettings?.('extensions')
  }
</script>

<div class="ext-toolbar" data-chrome-extensions-toolbar>
  {#if storePageExtensionId}
    <button
      type="button"
      class="cws-install-pill"
      class:installed={storePageAlreadyInstalled}
      disabled={busy || storePageAlreadyInstalled}
      data-cws-quick-install={storePageExtensionId}
      title={storePageAlreadyInstalled
        ? L(
            'Bu Chrome eklentisi Nitorel Surf’te kurulu',
            'This Chrome extension is installed in Nitorel Surf'
          )
        : L(
            'Bu Chrome eklentisini CRX3 imza doğrulamasıyla Nitorel Surf’e kur',
            'Install this Chrome extension in Nitorel Surf with CRX3 signature verification'
          )}
      onclick={() => {
        if (storePageExtensionId && !storePageAlreadyInstalled) {
          void installFromWebStore(storePageExtensionId, { revealOnError: true })
        }
      }}
    >
      {#if busy}
        {L('Kuruluyor…', 'Installing…')}
      {:else if storePageAlreadyInstalled}
        {L('✓ Kurulu', '✓ Installed')}
      {:else}
        {L('+ Surf’e Ekle', '+ Add to Surf')}
      {/if}
    </button>
  {/if}

  {#each pinnedExtensions as ext (ext.id)}
    <button
      type="button"
      class="ext-icon-btn"
      data-ext-toolbar-id={ext.id}
      title={`${ext.name} (${ext.version})`}
      aria-label={L(`${ext.name} eklentisini aç`, `Open ${ext.name} extension`)}
      onclick={(e) => void handleActionClick(ext, e)}
    >
      {#if ext.iconDataUrl}
        <img src={ext.iconDataUrl} alt="" width="16" height="16" draggable="false" />
      {:else}
        <span class="ext-fallback">{ext.name.slice(0, 1).toUpperCase()}</span>
      {/if}
    </button>
  {/each}

  <button
    type="button"
    bind:this={puzzleBtnEl}
    class="ext-icon-btn puzzle-btn ignore-click-outside"
    class:active={popoverOpen}
    data-ext-puzzle-trigger
    title={L('Chrome Eklentileri', 'Chrome Extensions')}
    aria-label={L('Chrome Eklentileri', 'Chrome Extensions')}
    aria-expanded={popoverOpen}
    onclick={openPopover}
  >
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="1.85"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      <path
        d="M19.4 13.5a2 2 0 1 1 0-3h.6V7a2 2 0 0 0-2-2h-3.5v-.6a2 2 0 1 0-3 0V5H8a2 2 0 0 0-2 2v3.5h-.6a2 2 0 1 0 0 3H6V17a2 2 0 0 0 2 2h3.5v.6a2 2 0 1 0 3 0V19H18a2 2 0 0 0 2-2v-3.5h-.6z"
      />
    </svg>
    {#if extensions.filter((e) => e.enabled).length > 0}
      <span class="ext-count-dot" aria-hidden="true"></span>
    {/if}
  </button>
</div>

{#if popoverOpen}
  <Overlay
    bounds={popoverBounds}
    dismissOnWindowClick={true}
    onDismiss={() => (popoverOpen = false)}
  >
    <div
      class="ext-popover"
      role="dialog"
      aria-label={L('Chrome Eklentileri', 'Chrome Extensions')}
      data-chrome-extensions-popover
      onkeydown={(e) => {
        if (e.key === 'Escape') popoverOpen = false
      }}
    >
      <header class="ext-pop-head">
        <div>
          <strong>{L('Chrome Eklentileri', 'Chrome Extensions')}</strong>
          <span class="ext-pop-badge">{extensions.length}</span>
        </div>
        <div class="ext-pop-head-actions">
          <button type="button" class="ext-link-btn" onclick={openExtensionsSettings}>
            {L('Ayarlar', 'Settings')}
          </button>
          <button
            type="button"
            class="ext-close-btn"
            aria-label={L('Kapat', 'Close')}
            onclick={() => (popoverOpen = false)}
          >
            ×
          </button>
        </div>
      </header>

      <div class="ext-pop-install">
        <form
          class="ext-store-form"
          onsubmit={(e) => {
            e.preventDefault()
            void installFromWebStore(storeInput)
          }}
        >
          <input
            type="text"
            bind:value={storeInput}
            placeholder={L('Chrome Web Mağazası URL veya ID…', 'Chrome Web Store URL or ID…')}
            disabled={busy}
            spellcheck="false"
          />
          <button type="submit" class="ext-primary-btn" disabled={busy || !storeInput.trim()}>
            {busy ? '…' : L('Kur', 'Install')}
          </button>
        </form>
        <div class="ext-quick-row">
          <button type="button" class="ext-mini-btn" onclick={openChromeWebStore}>
            {L('Mağazayı Aç ↗', 'Open Store ↗')}
          </button>
          <button
            type="button"
            class="ext-mini-btn"
            disabled={busy}
            onclick={() => void installCrx()}
          >
            {L('.crx Kur', 'Install .crx')}
          </button>
          <button
            type="button"
            class="ext-mini-btn"
            disabled={busy}
            onclick={() => void installUnpacked()}
          >
            {L('Klasör Kur', 'Load Unpacked')}
          </button>
        </div>
        {#if statusMessage}
          <p class="ext-msg ok" role="status">{statusMessage}</p>
        {/if}
        {#if errorMessage}
          <p class="ext-msg err" role="alert">{errorMessage}</p>
        {/if}
      </div>

      <div class="ext-pop-list">
        {#if extensions.length === 0}
          <div class="ext-empty">
            <p>{L('Henüz kurulu Chrome eklentisi yok.', 'No Chrome extensions installed yet.')}</p>
            <small>
              {#if langState.current === 'en'}
                Visit a Chrome Web Store page and click <strong>+ Add to Surf</strong> above, or paste
                a URL/ID.
              {:else}
                Chrome Web Mağazası sayfasına gidip üstteki <strong>+ Surf’e Ekle</strong> düğmesine
                basabilir veya URL/ID yapıştırabilirsin.
              {/if}
            </small>
          </div>
        {:else}
          {#each extensions as ext (ext.id)}
            <div class="ext-row" class:disabled={!ext.enabled}>
              <button
                type="button"
                class="ext-row-main"
                disabled={!ext.enabled}
                title={ext.popupPath
                  ? L(`${ext.name} penceresini aç`, `Open ${ext.name} popup`)
                  : ext.name}
                onclick={(e) => void handleActionClick(ext, e)}
              >
                <span class="ext-row-icon">
                  {#if ext.iconDataUrl}
                    <img src={ext.iconDataUrl} alt="" width="18" height="18" />
                  {:else}
                    <span>{ext.name.slice(0, 1).toUpperCase()}</span>
                  {/if}
                </span>
                <span class="ext-row-meta">
                  <span class="ext-row-name">{ext.name}</span>
                  <span class="ext-row-ver">
                    v{ext.version} · {ext.enabled ? L('Aktif', 'Enabled') : L('Kapalı', 'Disabled')}
                  </span>
                </span>
              </button>
              <div class="ext-row-actions">
                <button
                  type="button"
                  class="ext-act-btn"
                  class:active={ext.pinned}
                  title={ext.pinned
                    ? L('Araç çubuğundan kaldır', 'Unpin from toolbar')
                    : L('Araç çubuğuna sabitle', 'Pin to toolbar')}
                  onclick={() => void togglePinned(ext)}
                >
                  📌
                </button>
                {#if ext.optionsPath && ext.enabled}
                  <button
                    type="button"
                    class="ext-act-btn"
                    title={L('Eklenti ayarları', 'Extension options')}
                    onclick={() => {
                      popoverOpen = false
                      void window.api?.browserExtensionsOpenOptions?.(ext.id)
                    }}
                  >
                    ⚙
                  </button>
                {/if}
                <button
                  type="button"
                  class="ext-act-btn"
                  title={ext.enabled
                    ? L('Devre dışı bırak', 'Disable')
                    : L('Etkinleştir', 'Enable')}
                  onclick={() => void toggleEnabled(ext)}
                >
                  {ext.enabled ? '●' : '○'}
                </button>
                <button
                  type="button"
                  class="ext-act-btn danger"
                  title={L('Eklentiyi kaldır', 'Remove extension')}
                  onclick={() => void removeExt(ext)}
                >
                  ×
                </button>
              </div>
            </div>
          {/each}
        {/if}
      </div>

      <footer class="ext-pop-foot">
        {L('CRX3 imzası doğrulanır ·', 'CRX3 signature verified ·')} <code>*.nitorel.com</code>
        {L('korumalıdır', 'is protected')}
      </footer>
    </div>
  </Overlay>
{/if}

<style lang="scss">
  .ext-toolbar {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    flex-shrink: 0;
    app-region: no-drag;
  }

  .cws-install-pill {
    height: 26px;
    padding: 0 10px;
    border-radius: 999px;
    border: 1px solid light-dark(rgba(201, 133, 62, 0.55), rgba(240, 149, 89, 0.55));
    background: light-dark(#c9853e, #d4924d);
    color: #fffaf2;
    font-size: 11.5px;
    font-weight: 700;
    cursor: pointer;
    white-space: nowrap;

    &:hover:not(:disabled) {
      filter: brightness(1.06);
    }

    &.installed {
      background: light-dark(rgba(42, 125, 79, 0.14), rgba(122, 217, 164, 0.2));
      border-color: light-dark(rgba(42, 125, 79, 0.35), rgba(122, 217, 164, 0.35));
      color: light-dark(#22633e, #8ee4b3);
      cursor: default;
    }
  }

  .ext-icon-btn {
    position: relative;
    width: 28px;
    height: 28px;
    padding: 0;
    border: 1px solid transparent;
    border-radius: 8px;
    background: transparent;
    color: inherit;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;

    img {
      width: 16px;
      height: 16px;
      border-radius: 4px;
      object-fit: contain;
    }

    &:hover,
    &.active {
      background: light-dark(rgba(27, 23, 18, 0.08), rgba(255, 255, 255, 0.1));
      border-color: light-dark(rgba(27, 23, 18, 0.12), rgba(255, 255, 255, 0.14));
    }
  }

  .ext-fallback {
    font-size: 11px;
    font-weight: 700;
    width: 18px;
    height: 18px;
    border-radius: 5px;
    display: grid;
    place-items: center;
    background: light-dark(rgba(201, 133, 62, 0.18), rgba(201, 133, 62, 0.3));
    color: light-dark(#8b4f12, #f4c892);
  }

  .ext-count-dot {
    position: absolute;
    right: 4px;
    bottom: 4px;
    width: 5px;
    height: 5px;
    border-radius: 999px;
    background: light-dark(#c9853e, #f09559);
  }

  :global(.ext-popover) {
    width: 100%;
    height: 100%;
    box-sizing: border-box;
    display: flex;
    flex-direction: column;
    border-radius: 14px;
    border: 1px solid light-dark(rgba(27, 23, 18, 0.18), rgba(244, 238, 227, 0.18));
    background: light-dark(#fbf6ec, #1f1c19);
    color: light-dark(#1b1712, #f4eee3);
    box-shadow: 0 18px 42px rgba(0, 0, 0, 0.28);
    overflow: hidden;
    font-family: Inter, system-ui, sans-serif;
    font-size: 12.5px;
  }

  :global(.ext-pop-head) {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 10px 12px;
    border-bottom: 1px solid light-dark(rgba(27, 23, 18, 0.1), rgba(255, 255, 255, 0.1));
  }

  :global(.ext-pop-badge) {
    margin-left: 6px;
    padding: 1px 6px;
    border-radius: 999px;
    font-size: 11px;
    font-weight: 700;
    background: light-dark(rgba(201, 133, 62, 0.18), rgba(201, 133, 62, 0.3));
    color: light-dark(#8b4f12, #f4c892);
  }

  :global(.ext-pop-head-actions) {
    display: flex;
    align-items: center;
    gap: 6px;
  }

  :global(.ext-link-btn),
  :global(.ext-close-btn) {
    border: 0;
    background: transparent;
    color: inherit;
    font: inherit;
    font-size: 11.5px;
    font-weight: 600;
    padding: 3px 7px;
    border-radius: 6px;
    cursor: pointer;
  }

  :global(.ext-link-btn:hover),
  :global(.ext-close-btn:hover) {
    background: light-dark(rgba(27, 23, 18, 0.08), rgba(255, 255, 255, 0.1));
  }

  :global(.ext-pop-install) {
    padding: 10px 12px;
    border-bottom: 1px solid light-dark(rgba(27, 23, 18, 0.08), rgba(255, 255, 255, 0.08));
    display: flex;
    flex-direction: column;
    gap: 7px;
  }

  :global(.ext-store-form) {
    display: flex;
    gap: 6px;
  }

  :global(.ext-store-form input) {
    flex: 1;
    min-width: 0;
    height: 30px;
    padding: 0 9px;
    border-radius: 8px;
    border: 1px solid light-dark(rgba(27, 23, 18, 0.18), rgba(255, 255, 255, 0.2));
    background: light-dark(#fffdf8, #2a2520);
    color: inherit;
    font: inherit;
    font-size: 12px;
    outline: none;
  }

  :global(.ext-primary-btn) {
    height: 30px;
    padding: 0 11px;
    border: 0;
    border-radius: 8px;
    background: light-dark(#c9853e, #d4924d);
    color: #fffaf2;
    font: inherit;
    font-weight: 700;
    cursor: pointer;
  }

  :global(.ext-primary-btn:disabled) {
    opacity: 0.5;
    cursor: default;
  }

  :global(.ext-quick-row) {
    display: flex;
    gap: 6px;
  }

  :global(.ext-mini-btn) {
    flex: 1;
    height: 26px;
    border-radius: 7px;
    border: 1px solid light-dark(rgba(27, 23, 18, 0.14), rgba(255, 255, 255, 0.16));
    background: transparent;
    color: inherit;
    font: inherit;
    font-size: 11px;
    font-weight: 600;
    cursor: pointer;
    white-space: nowrap;
  }

  :global(.ext-mini-btn:hover:not(:disabled)) {
    background: light-dark(rgba(27, 23, 18, 0.06), rgba(255, 255, 255, 0.08));
  }

  :global(.ext-msg) {
    margin: 0;
    font-size: 11.5px;
    line-height: 1.35;
  }

  :global(.ext-msg.ok) {
    color: light-dark(#22633e, #8ee4b3);
  }

  :global(.ext-msg.err) {
    color: light-dark(#b42318, #ff9b93);
  }

  :global(.ext-pop-list) {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    padding: 8px;
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  :global(.ext-empty) {
    padding: 18px 12px;
    text-align: center;
    opacity: 0.8;
  }

  :global(.ext-empty p) {
    margin: 0 0 6px;
    font-weight: 600;
  }

  :global(.ext-empty small) {
    font-size: 11.5px;
    line-height: 1.45;
  }

  :global(.ext-row) {
    display: flex;
    align-items: center;
    gap: 4px;
    padding: 4px 6px;
    border-radius: 9px;
    border: 1px solid light-dark(rgba(27, 23, 18, 0.08), rgba(255, 255, 255, 0.08));
    background: light-dark(#fffdf8, #26211c);
  }

  :global(.ext-row.disabled) {
    opacity: 0.62;
  }

  :global(.ext-row-main) {
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: center;
    gap: 8px;
    border: 0;
    background: transparent;
    color: inherit;
    font: inherit;
    text-align: left;
    padding: 2px;
    cursor: pointer;
  }

  :global(.ext-row-icon) {
    width: 24px;
    height: 24px;
    border-radius: 6px;
    display: grid;
    place-items: center;
    flex-shrink: 0;
    background: light-dark(rgba(27, 23, 18, 0.05), rgba(255, 255, 255, 0.08));
    font-weight: 700;
    font-size: 11px;
  }

  :global(.ext-row-icon img) {
    width: 18px;
    height: 18px;
    border-radius: 4px;
    object-fit: contain;
  }

  :global(.ext-row-meta) {
    display: flex;
    flex-direction: column;
    min-width: 0;
  }

  :global(.ext-row-name) {
    font-weight: 600;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  :global(.ext-row-ver) {
    font-size: 10.5px;
    opacity: 0.68;
  }

  :global(.ext-row-actions) {
    display: flex;
    align-items: center;
    gap: 2px;
    flex-shrink: 0;
  }

  :global(.ext-act-btn) {
    width: 24px;
    height: 24px;
    border: 0;
    border-radius: 6px;
    background: transparent;
    color: inherit;
    font-size: 12px;
    cursor: pointer;
    opacity: 0.72;
  }

  :global(.ext-act-btn:hover),
  :global(.ext-act-btn.active) {
    opacity: 1;
    background: light-dark(rgba(27, 23, 18, 0.08), rgba(255, 255, 255, 0.12));
  }

  :global(.ext-act-btn.danger:hover) {
    color: light-dark(#b42318, #ff9b93);
  }

  :global(.ext-pop-foot) {
    padding: 7px 12px;
    font-size: 10.5px;
    opacity: 0.7;
    border-top: 1px solid light-dark(rgba(27, 23, 18, 0.08), rgba(255, 255, 255, 0.08));
    text-align: center;
  }
</style>
