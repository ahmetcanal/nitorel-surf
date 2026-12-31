<svelte:options runes={true} />

<script lang="ts">
  import { onDestroy, untrack } from 'svelte'
  import { fromStore } from 'svelte/store'
  import { appLanguage, pickLang } from '@deta/utils/i18n'
  import { Icon } from '@deta/icons'
  import { useViewManager, type WebContentsView as ViewModel } from '@deta/services/views'
  import { ViewLocation } from '@deta/types'
  import { getCleanHostname, copyToClipboard } from '@deta/utils'
  import WebContentsView from '../WebContentsView.svelte'

  const langState = fromStore(appLanguage)
  const L = (tr: string, en: string) => pickLang(tr, en, langState.current)

  let {
    url = null,
    onClose,
    getPrimaryViewId,
    onPromoteToTab,
    onOpenInSplit,
    onRestored
  }: {
    url: string | null
    onClose: () => void
    getPrimaryViewId: () => string | undefined
    onPromoteToTab: (url: string) => void
    onOpenInSplit: (url: string) => void
    onRestored?: () => void
  } = $props()

  const viewManager = useViewManager()

  let glanceView = $state<ViewModel | null>(null)
  let currentUrl = $state('')
  let currentTitle = $state('')
  let copiedUrl = $state(false)
  let viewsHidden = false
  let requestGeneration = 0
  let requestedUrl: string | null = null
  let capturedPrimaryId: string | undefined

  export function isGlanceWebContentsId(webContentsId: number | undefined): boolean {
    if (!webContentsId || !glanceView?.webContents) return false
    return glanceView.webContents.webContentsId === webContentsId
  }

  export function navigateInGlance(targetUrl: string): boolean {
    if (!glanceView?.webContents || !/^https?:\/\//i.test(targetUrl)) return false
    currentUrl = targetUrl
    void glanceView.webContents.loadURL(targetUrl)
    return true
  }

  function restorePrimary() {
    if (!viewsHidden) return
    viewsHidden = false
    const id = getPrimaryViewId() ?? capturedPrimaryId
    capturedPrimaryId = undefined
    // The preview becomes the native active view while visible. Closing it clears
    // that ID. Restore the logical tab's view, not the just-destroyed preview.
    if (id && viewManager.getViewById(id)?.webContents) {
      viewManager.activeViewId.set(id)
    }
    void viewManager.showViews().then(() => {
      onRestored?.()
    })
  }
  let savedToMarks = $state(false)
  let unsubs: (() => void)[] = []

  function cleanupView() {
    for (const u of unsubs) u()
    unsubs = []
    if (glanceView) {
      const v = glanceView
      glanceView = null
      viewManager.releaseClosedTabView(v)
    }
  }

  async function openPreview(targetUrl: string, generation: number) {
    try {
      const activeBefore = viewManager.getActiveView()
      if (activeBefore?.webContents) {
        await Promise.race([
          activeBefore.webContents.refreshScreenshot().catch(() => {}),
          new Promise((resolve) => setTimeout(resolve, 90))
        ])
      }
      await viewManager.hideAll()
      if (generation !== requestGeneration || requestedUrl !== targetUrl) return
      currentUrl = targetUrl
      currentTitle = getCleanHostname(targetUrl) || targetUrl
      const created = viewManager.create(
        { url: targetUrl, title: currentTitle, permanentlyActive: true },
        true
      )
      unsubs.push(
        created.url.subscribe((val) => {
          if (val) currentUrl = val
        }),
        created.title.subscribe((val) => {
          if (val) currentTitle = val
        })
      )
      glanceView = created
    } catch (error) {
      if (generation !== requestGeneration) return
      console.error('Glance preview failed', error)
      onClose()
    }
  }

  $effect(() => {
    const targetUrl = url
    untrack(() => {
      const generation = ++requestGeneration
      requestedUrl = targetUrl
      cleanupView()
      if (!targetUrl) {
        restorePrimary()
        return
      }
      if (!viewsHidden) {
        capturedPrimaryId = getPrimaryViewId() ?? viewManager.activeViewIdValue ?? undefined
        viewsHidden = true
      }
      savedToMarks = false
      void openPreview(targetUrl, generation)
    })
  })

  onDestroy(() => {
    ++requestGeneration
    requestedUrl = null
    cleanupView()
    restorePrimary()
  })

  const effectiveUrl = $derived(currentUrl || url || '')
  const hostname = $derived(getCleanHostname(effectiveUrl) || effectiveUrl)

  function handlePromote() {
    const target = effectiveUrl
    onClose()
    if (target) onPromoteToTab(target)
  }

  function handleSplit() {
    const target = effectiveUrl
    onClose()
    if (target) onOpenInSplit(target)
  }

  function handleCopyUrl() {
    if (!effectiveUrl) return
    void copyToClipboard(effectiveUrl)
    copiedUrl = true
    setTimeout(() => {
      copiedUrl = false
    }, 1400)
  }

  async function handleSaveMarks() {
    if (!effectiveUrl) return
    try {
      const result = await window.api.nitorelCapture(
        'marks',
        `${currentTitle || hostname} ${effectiveUrl}`
      )
      if (!result?.ok) return
      savedToMarks = true
      setTimeout(() => {
        savedToMarks = false
      }, 2200)
    } catch {
      // handled by main process toast
    }
  }

  function handleKeyDown(event: KeyboardEvent) {
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      onClose()
    }
  }
</script>

{#if url && glanceView}
  <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
  <div
    class="glance-backdrop"
    role="dialog"
    aria-modal="true"
    aria-label={L('Glance Bağlantı Önizleme', 'Glance Link Preview')}
    tabindex="-1"
    onclick={(e) => {
      if (e.target === e.currentTarget) onClose()
    }}
    onkeydown={handleKeyDown}
  >
    <div class="glance-card">
      <header class="glance-bar">
        <div class="glance-nav">
          <button
            type="button"
            class="icon-btn"
            title={L('Geri', 'Back')}
            aria-label={L('Geri', 'Back')}
            onclick={() => glanceView?.webContents?.goBack()}
          >
            <Icon name="arrow.left" size="15" />
          </button>
          <button
            type="button"
            class="icon-btn"
            title={L('İleri', 'Forward')}
            aria-label={L('İleri', 'Forward')}
            onclick={() => glanceView?.webContents?.goForward()}
          >
            <Icon name="arrow.right" size="15" />
          </button>
          <button
            type="button"
            class="icon-btn"
            title={L('Yenile', 'Reload')}
            aria-label={L('Yenile', 'Reload')}
            onclick={() => glanceView?.webContents?.reload()}
          >
            <Icon name="reload" size="14" />
          </button>
        </div>

        <div class="glance-url" title={effectiveUrl}>
          <span class="glance-pill">{L('Açılır Pencere', 'Peek')}</span>
          <span class="glance-title">{currentTitle || hostname}</span>
          <span class="glance-host">{hostname}</span>
        </div>

        <div class="glance-actions">
          <button
            type="button"
            class="icon-btn"
            title={copiedUrl
              ? L('Adres kopyalandı', 'URL copied')
              : L('Adresi kopyala', 'Copy URL')}
            aria-label={L('Adresi kopyala', 'Copy URL')}
            onclick={handleCopyUrl}
          >
            <Icon name={copiedUrl ? 'check' : 'copy'} size="14" />
          </button>
          <button
            type="button"
            class="action-btn"
            title={L("Nitorel Marks'a kaydet", 'Save to Nitorel Marks')}
            onclick={handleSaveMarks}
          >
            {savedToMarks ? 'Marks ✓' : 'Marks'}
          </button>
          <button
            type="button"
            class="action-btn"
            title={L('Yan yana bölünmüş görünümde aç', 'Open in side-by-side split view')}
            onclick={handleSplit}
          >
            {L('Yan Yana Böl', 'Split View')}
          </button>
          <button
            type="button"
            class="action-btn primary"
            title={L('Bu sayfayı yeni sekmeye taşı', 'Move this page to a new tab')}
            onclick={handlePromote}
          >
            {L('Yeni Sekmeye Taşı', 'Open in New Tab')}
          </button>
          <button
            type="button"
            class="icon-btn"
            title={L('Kapat (Esc)', 'Close (Esc)')}
            aria-label={L('Kapat', 'Close')}
            onclick={onClose}
          >
            <Icon name="close" size="16" />
          </button>
        </div>
      </header>

      <div class="glance-body">
        {#key glanceView.id}
          <WebContentsView view={glanceView} active={true} location={ViewLocation.Sidebar} />
        {/key}
      </div>
    </div>
  </div>
{/if}

<style lang="scss">
  .glance-backdrop {
    position: fixed;
    inset: 0;
    z-index: 9800;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 32px;
    background: light-dark(rgba(27, 23, 18, 0.36), rgba(0, 0, 0, 0.62));
    backdrop-filter: blur(5px);
  }

  .glance-card {
    width: min(1080px, 90vw);
    height: min(84vh, 800px);
    display: flex;
    flex-direction: column;
    overflow: hidden;
    border-radius: 16px;
    background: light-dark(var(--nt-paper, #fbf6ec), #1f1c19);
    color: light-dark(var(--nt-ink, #1b1712), #f4eee3);
    border: 1px solid light-dark(rgba(27, 23, 18, 0.18), rgba(255, 255, 255, 0.16));
    box-shadow: 0 28px 72px rgba(0, 0, 0, 0.38);
  }

  .glance-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    padding: 8px 12px;
    border-bottom: 1px solid light-dark(rgba(27, 23, 18, 0.12), rgba(255, 255, 255, 0.12));
    flex-shrink: 0;
  }

  .glance-nav,
  .glance-actions {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-shrink: 0;
  }

  .glance-url {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
    flex: 1;
    padding: 4px 10px;
    border-radius: 9px;
    background: light-dark(rgba(27, 23, 18, 0.05), rgba(255, 255, 255, 0.07));
  }

  .glance-pill {
    font-size: 0.7rem;
    font-weight: 700;
    letter-spacing: 0.02em;
    padding: 2px 7px;
    border-radius: 999px;
    background: light-dark(rgba(201, 133, 62, 0.2), rgba(201, 133, 62, 0.3));
    color: light-dark(#8b4f12, #f4c892);
    flex-shrink: 0;
  }

  .glance-title {
    font-size: 0.84rem;
    font-weight: 600;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .glance-host {
    font-size: 0.76rem;
    opacity: 0.6;
    white-space: nowrap;
    flex-shrink: 0;
  }

  .icon-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 28px;
    height: 28px;
    border-radius: 8px;
    border: none;
    background: transparent;
    color: inherit;
    cursor: pointer;

    &:hover {
      background: light-dark(rgba(27, 23, 18, 0.08), rgba(255, 255, 255, 0.1));
    }
  }

  .action-btn {
    padding: 5px 10px;
    border-radius: 8px;
    border: 1px solid light-dark(rgba(27, 23, 18, 0.14), rgba(255, 255, 255, 0.16));
    background: transparent;
    color: inherit;
    font-size: 0.78rem;
    font-weight: 600;
    cursor: pointer;
    white-space: nowrap;

    &:hover {
      background: light-dark(rgba(27, 23, 18, 0.06), rgba(255, 255, 255, 0.08));
    }

    &.primary {
      background: light-dark(#c9853e, #d4924d);
      border-color: transparent;
      color: #fffaf2;

      &:hover {
        filter: brightness(1.06);
      }
    }
  }

  .glance-body {
    flex: 1;
    min-height: 0;
    position: relative;
  }
</style>
