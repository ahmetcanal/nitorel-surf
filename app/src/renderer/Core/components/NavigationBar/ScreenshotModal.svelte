<svelte:options runes={true} />

<script lang="ts">
  import { onDestroy } from 'svelte'
  import { Icon } from '@deta/icons'
  import { useViewManager } from '@deta/services/views'

  let {
    open = false,
    onClose
  }: {
    open: boolean
    onClose: () => void
  } = $props()

  const viewManager = useViewManager()

  let mode = $state<'visible' | 'full'>('visible')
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
    if (busy) return
    busy = true
    const chosenMode = mode
    // Restore the WebContentsView before capturing so the actual page is painted.
    onClose()
    await new Promise((resolve) => setTimeout(resolve, 160))
    try {
      await window.api.capturePageScreenshot({ mode: chosenMode, action })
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
    aria-label="Ekran Görüntüsü Al"
    tabindex="-1"
    onclick={(e) => {
      if (e.target === e.currentTarget) onClose()
    }}
    onkeydown={handleKeyDown}
  >
    <div class="modal-card">
      <header class="modal-head">
        <div class="modal-title">
          <h2>Ekran Görüntüsü</h2>
        </div>
        <button
          type="button"
          class="close-btn"
          aria-label="Kapat"
          title="Kapat (Esc)"
          onclick={onClose}
        >
          <Icon name="close" size="16" />
        </button>
      </header>

      <div class="modal-body">
        <p class="prompt">Neyi yakalamak istersin?</p>

        <div class="mode-grid" role="radiogroup" aria-label="Yakalama alanı">
          <button
            type="button"
            class="mode-card"
            class:selected={mode === 'visible'}
            role="radio"
            aria-checked={mode === 'visible'}
            onclick={() => (mode = 'visible')}
          >
            <strong>Görünür Alan</strong>
            <small>Ekranda şu an gördüğün bölümü anında yakalar.</small>
          </button>

          <button
            type="button"
            class="mode-card"
            class:selected={mode === 'full'}
            role="radio"
            aria-checked={mode === 'full'}
            onclick={() => (mode = 'full')}
          >
            <strong>Tüm Sayfa</strong>
            <small>Sayfanın başından sonuna kadar tamamını tek PNG olarak çeker.</small>
          </button>
        </div>

        <div class="actions">
          <button
            type="button"
            class="action-btn"
            disabled={busy}
            onclick={() => runCapture('clipboard')}
          >
            Panoya Kopyala
          </button>
          <button
            type="button"
            class="action-btn primary"
            disabled={busy}
            onclick={() => runCapture('save')}
          >
            PNG Olarak Kaydet…
          </button>
        </div>
      </div>

      <footer class="modal-foot">
        <span>Kısayol: Ctrl+Shift+1 · Esc ile kapat</span>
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
    grid-template-columns: 1fr 1fr;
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
