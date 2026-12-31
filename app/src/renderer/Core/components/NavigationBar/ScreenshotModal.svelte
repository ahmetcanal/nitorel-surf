<svelte:options runes={true} />

<script lang="ts">
  import { onDestroy } from 'svelte'
  import { fromStore } from 'svelte/store'
  import { appLanguage, pickLang } from '@deta/utils/i18n'
  import { Icon } from '@deta/icons'
  import { useViewManager } from '@deta/services/views'

  const langState = fromStore(appLanguage)
  const L = (tr: string, en: string) => pickLang(tr, en, langState.current)

  let {
    open = false,
    capturePreview,
    onClose
  }: {
    open: boolean
    capturePreview: () => Promise<string | null>
    onClose: () => void
  } = $props()

  const viewManager = useViewManager()

  type Region = { x: number; y: number; width: number; height: number }
  let mode = $state<'visible' | 'full' | 'region'>('visible')
  let preview = $state<string | null>(null)
  let selection = $state<Region | undefined>()
  let origin: { x: number; y: number } | null = null
  let pointerId: number | null = null
  let previewBusy = $state(false)
  let previewError = $state('')
  let previewRequest = 0

  function resetRegion() {
    previewRequest++
    preview = null
    selection = undefined
    origin = null
    pointerId = null
    previewBusy = false
    previewError = ''
  }

  async function chooseRegion() {
    mode = 'region'
    resetRegion()
    previewBusy = true
    const request = previewRequest
    try {
      const image = await capturePreview()
      if (request !== previewRequest || !open || mode !== 'region') return
      if (!image?.startsWith('data:image/png;base64,')) {
        throw new Error(L('Önizleme alınamadı.', 'Could not capture preview.'))
      }
      preview = image
    } catch {
      if (request === previewRequest) {
        previewError = L(
          'Önizleme alınamadı. Tekrar dene.',
          'Could not capture preview. Try again.'
        )
      }
    } finally {
      if (request === previewRequest) previewBusy = false
    }
  }

  function point(e: PointerEvent) {
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect()
    const clamp = (n: number) => Math.min(1, Math.max(0, n))
    return {
      x: clamp((e.clientX - rect.left) / rect.width),
      y: clamp((e.clientY - rect.top) / rect.height)
    }
  }

  function startRegion(e: PointerEvent) {
    if (e.button !== 0 || pointerId !== null) return
    e.preventDefault()
    origin = point(e)
    pointerId = e.pointerId
    selection = undefined
    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
  }

  function updateRegion(e: PointerEvent) {
    if (!origin || pointerId !== e.pointerId) return
    const p = point(e)
    selection = {
      x: Math.min(origin.x, p.x),
      y: Math.min(origin.y, p.y),
      width: Math.abs(p.x - origin.x),
      height: Math.abs(p.y - origin.y)
    }
  }

  function finishRegion(e: PointerEvent) {
    if (pointerId !== e.pointerId) return
    updateRegion(e)
    if (!selection || selection.width < 0.002 || selection.height < 0.002) selection = undefined
    origin = null
    pointerId = null
  }

  function cancelRegion(e: PointerEvent) {
    if (pointerId !== e.pointerId) return
    origin = null
    pointerId = null
    selection = undefined
  }
  let busy = $state(false)
  let viewsHidden = false

  $effect(() => {
    if (open) {
      if (!viewsHidden) {
        viewsHidden = true
        void viewManager.hideAll()
      }
    } else if (viewsHidden) {
      viewsHidden = false
      resetRegion()
      mode = 'visible'
      void viewManager.showViews()
    }
  })

  onDestroy(() => {
    if (viewsHidden) {
      viewsHidden = false
      void viewManager.showViews()
    }
  })

  async function runCapture(action: 'clipboard' | 'save') {
    if (busy || (mode === 'region' && (!preview || !selection || pointerId !== null))) return
    busy = true
    const chosenMode = mode
    const regionPayload =
      mode === 'region' ? { region: selection, previewPng: preview ?? undefined } : {}
    // Restore the WebContentsView before capturing so the actual page is painted.
    onClose()
    await new Promise((resolve) => setTimeout(resolve, 160))
    try {
      await window.api.capturePageScreenshot({ mode: chosenMode, action, ...regionPayload })
    } finally {
      busy = false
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

{#if open}
  <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
  <div
    class="modal-backdrop"
    role="dialog"
    aria-modal="true"
    aria-label={L('Ekran Görüntüsü Al', 'Take Screenshot')}
    tabindex="-1"
    onclick={(e) => {
      if (e.target === e.currentTarget) onClose()
    }}
    onkeydown={handleKeyDown}
  >
    <div class="modal-card" class:region-mode={mode === 'region'}>
      <header class="modal-head">
        <div class="modal-title">
          <h2>{L('Ekran Görüntüsü', 'Screenshot')}</h2>
        </div>
        <button
          type="button"
          class="close-btn"
          aria-label={L('Kapat', 'Close')}
          title={L('Kapat (Esc)', 'Close (Esc)')}
          onclick={onClose}
        >
          <Icon name="close" size="16" />
        </button>
      </header>

      <div class="modal-body">
        <p class="prompt">{L('Neyi yakalamak istersin?', 'What would you like to capture?')}</p>

        <div class="mode-grid" role="radiogroup" aria-label={L('Yakalama alanı', 'Capture area')}>
          <button
            type="button"
            class="mode-card"
            class:selected={mode === 'visible'}
            role="radio"
            aria-checked={mode === 'visible'}
            onclick={() => {
              resetRegion()
              mode = 'visible'
            }}
          >
            <strong>{L('Görünür Alan', 'Visible Area')}</strong>
            <small>
              {L(
                'Ekranda şu an gördüğün bölümü anında yakalar.',
                'Instantly captures what is currently visible on screen.'
              )}
            </small>
          </button>

          <button
            type="button"
            class="mode-card"
            class:selected={mode === 'full'}
            role="radio"
            aria-checked={mode === 'full'}
            onclick={() => {
              resetRegion()
              mode = 'full'
            }}
          >
            <strong>{L('Tüm Sayfa', 'Full Page')}</strong>
            <small>
              {L(
                'Sayfanın başından sonuna kadar tamamını tek PNG olarak çeker.',
                'Captures the entire page from top to bottom as a single PNG.'
              )}
            </small>
          </button>
          <button
            type="button"
            class="mode-card"
            class:selected={mode === 'region'}
            role="radio"
            aria-checked={mode === 'region'}
            onclick={chooseRegion}
          >
            <strong>{L('Bölge Seç', 'Select Region')}</strong>
            <small
              >{L(
                'Önizlemede sürükleyerek alan seç.',
                'Drag on the preview to select an area.'
              )}</small
            >
          </button>
        </div>

        {#if mode === 'region'}
          {#if previewBusy}
            <p role="status">{L('Önizleme hazırlanıyor…', 'Preparing preview…')}</p>
          {:else if previewError}
            <p role="alert">{previewError}</p>
            <button type="button" class="action-btn" onclick={chooseRegion}>
              {L('Tekrar dene', 'Try again')}
            </button>
          {:else if preview}
            <div class="region-toolbar">
              <span>
                {L(
                  'Yakalamak istediğin alanı sürükleyerek seç.',
                  'Drag to select the area you want to capture.'
                )}
              </span>
              <button
                type="button"
                class="action-btn"
                onclick={() => {
                  selection = { x: 0, y: 0, width: 1, height: 1 }
                }}>{L('Tümünü seç', 'Select all')}</button
              >
            </div>
            <div
              class="region-preview"
              role="group"
              aria-label={L('Ekran görüntüsü seçim alanı', 'Screenshot selection area')}
              onpointerdown={startRegion}
              onpointermove={updateRegion}
              onpointerup={finishRegion}
              onpointercancel={cancelRegion}
              onlostpointercapture={cancelRegion}
            >
              <img
                src={preview}
                alt={L('Sayfanın yakalanmış önizlemesi', 'Captured page preview')}
                draggable="false"
              />
              {#if selection}
                <div
                  class="region-selection"
                  style:left={`${selection.x * 100}%`}
                  style:top={`${selection.y * 100}%`}
                  style:width={`${selection.width * 100}%`}
                  style:height={`${selection.height * 100}%`}
                ></div>
              {/if}
            </div>
          {/if}
        {/if}

        <div class="actions">
          <button
            type="button"
            class="action-btn"
            disabled={busy || (mode === 'region' && (!preview || !selection))}
            onclick={() => runCapture('clipboard')}
          >
            {L('Panoya Kopyala', 'Copy to Clipboard')}
          </button>
          <button
            type="button"
            class="action-btn primary"
            disabled={busy || (mode === 'region' && (!preview || !selection))}
            onclick={() => runCapture('save')}
          >
            {L('PNG Olarak Kaydet…', 'Save as PNG…')}
          </button>
        </div>
      </div>

      <footer class="modal-foot">
        <span
          >{L(
            'Kısayol: Ctrl+Shift+1 · Esc ile kapat',
            'Shortcut: Ctrl+Shift+1 · Esc to close'
          )}</span
        >
      </footer>
    </div>
  </div>
{/if}

<style lang="scss">
  .modal-backdrop {
    position: fixed;
    inset: 0;
    z-index: 10000;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 24px;
    background: light-dark(rgba(27, 23, 18, 0.32), rgba(0, 0, 0, 0.56));
    backdrop-filter: blur(4px);
  }

  .modal-card {
    width: min(460px, 100%);
    display: flex;
    flex-direction: column;
    overflow: hidden;
    border-radius: 14px;
    background: light-dark(var(--nt-paper, #fbf6ec), #1f1c19);
    color: light-dark(var(--nt-ink, #1b1712), #f4eee3);
    border: 1px solid light-dark(rgba(27, 23, 18, 0.16), rgba(255, 255, 255, 0.14));
    box-shadow: 0 20px 60px rgba(0, 0, 0, 0.3);
  }

  .modal-card.region-mode {
    width: min(860px, 100%);
    max-height: calc(100vh - 48px);
    overflow-y: auto;
  }

  .region-toolbar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    font-size: 0.8rem;
  }

  .region-preview {
    position: relative;
    margin: auto;
    width: fit-content;
    max-width: 100%;
    line-height: 0;
    overflow: hidden;
    touch-action: none;
    user-select: none;
    cursor: crosshair;
  }

  .region-preview img {
    display: block;
    max-width: 100%;
    max-height: 44vh;
    width: auto;
    height: auto;
    pointer-events: none;
  }

  .region-selection {
    position: absolute;
    outline: 2px solid #c9853e;
    box-shadow: 0 0 0 300vmax #0007;
    pointer-events: none;
  }

  .modal-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 14px 16px 10px;
    border-bottom: 1px solid light-dark(rgba(27, 23, 18, 0.1), rgba(255, 255, 255, 0.1));

    h2 {
      margin: 0;
      font-size: 0.98rem;
      font-weight: 650;
    }
  }

  .close-btn {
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

  .modal-body {
    padding: 16px;
    display: grid;
    gap: 14px;
  }

  .prompt {
    margin: 0;
    font-size: 0.86rem;
    color: light-dark(rgba(27, 23, 18, 0.72), rgba(244, 238, 227, 0.74));
  }

  .mode-grid {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 10px;
  }

  .mode-card {
    display: grid;
    gap: 5px;
    text-align: left;
    padding: 12px;
    border-radius: 11px;
    border: 1.5px solid light-dark(rgba(27, 23, 18, 0.16), rgba(255, 255, 255, 0.16));
    background: light-dark(#fff, rgba(255, 255, 255, 0.04));
    color: inherit;
    cursor: pointer;

    strong {
      font-size: 0.9rem;
      font-weight: 650;
    }

    small {
      font-size: 0.77rem;
      line-height: 1.4;
      color: light-dark(rgba(27, 23, 18, 0.64), rgba(244, 238, 227, 0.64));
    }

    &.selected {
      border-color: #c9853e;
      background: light-dark(rgba(201, 133, 62, 0.12), rgba(201, 133, 62, 0.2));
    }
  }

  .actions {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
    padding-top: 4px;
  }

  .action-btn {
    padding: 8px 14px;
    border-radius: 9px;
    border: 1px solid light-dark(rgba(27, 23, 18, 0.18), rgba(255, 255, 255, 0.18));
    background: transparent;
    color: inherit;
    font-size: 0.84rem;
    font-weight: 600;
    cursor: pointer;

    &:hover {
      border-color: #c9853e;
    }

    &.primary {
      background: #f2c48d;
      color: #1b1712;
      border-color: #1b1712;
    }
  }

  .modal-foot {
    padding: 9px 16px;
    font-size: 0.75rem;
    color: light-dark(rgba(27, 23, 18, 0.56), rgba(244, 238, 227, 0.56));
    border-top: 1px solid light-dark(rgba(27, 23, 18, 0.08), rgba(255, 255, 255, 0.08));
  }
</style>
