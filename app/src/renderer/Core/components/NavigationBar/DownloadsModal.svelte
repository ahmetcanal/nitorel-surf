<svelte:options runes={true} />

<script lang="ts">
  import { onDestroy, tick } from 'svelte'
  import { fromStore } from 'svelte/store'
  import { appLanguage, pickLang } from '@deta/utils/i18n'
  import { Icon } from '@deta/icons'
  import { useViewManager } from '@deta/services/views'
  import type { TrackedDownloadEntry } from '@deta/services/ipc'

  const langState = fromStore(appLanguage)
  const L = (tr: string, en: string) => pickLang(tr, en, langState.current)

  let {
    open = false,
    onClose
  }: {
    open: boolean
    onClose: () => void
  } = $props()

  const viewManager = useViewManager()

  let query = $state('')
  let downloads = $state<TrackedDownloadEntry[]>([])
  let inputEl: HTMLInputElement | undefined = $state()
  let viewsHidden = false
  let pollTimer: ReturnType<typeof setInterval> | null = null

  async function refresh() {
    try {
      downloads = (await window.api.listDownloads()) ?? []
    } catch {
      downloads = []
    }
  }

  function stopPolling() {
    if (pollTimer) {
      clearInterval(pollTimer)
      pollTimer = null
    }
  }

  $effect(() => {
    if (open) {
      if (!viewsHidden) {
        viewsHidden = true
        void viewManager.hideAll()
      }
      void refresh()
      stopPolling()
      pollTimer = setInterval(() => {
        void refresh()
      }, 900)
      void tick().then(() => {
        inputEl?.focus()
        inputEl?.select()
      })
    } else if (viewsHidden) {
      viewsHidden = false
      query = ''
      stopPolling()
      void viewManager.showViews()
    }
  })

  onDestroy(() => {
    stopPolling()
    if (viewsHidden) {
      viewsHidden = false
      void viewManager.showViews()
    }
  })

  const filtered = $derived.by(() => {
    const needle = query.trim().toLowerCase()
    if (!needle) return downloads
    return downloads.filter(
      (item) =>
        item.filename.toLowerCase().includes(needle) || item.url.toLowerCase().includes(needle)
    )
  })

  const hasFinished = $derived(downloads.some((item) => item.state !== 'progressing'))

  function formatBytes(bytes: number): string {
    if (!Number.isFinite(bytes) || bytes <= 0) return '0 B'
    const units = ['B', 'KB', 'MB', 'GB']
    let value = bytes
    let idx = 0
    while (value >= 1024 && idx < units.length - 1) {
      value /= 1024
      idx++
    }
    return `${value >= 10 || idx === 0 ? Math.round(value) : value.toFixed(1)} ${units[idx]}`
  }

  function stateLabel(item: TrackedDownloadEntry): string {
    switch (item.state) {
      case 'progressing': {
        const pct =
          item.totalBytes > 0
            ? Math.min(100, Math.round((item.receivedBytes / item.totalBytes) * 100))
            : 0
        const statusPrefix = item.isPaused
          ? L('Duraklatıldı', 'Paused')
          : L('İndiriliyor', 'Downloading')
        return item.totalBytes > 0
          ? L(
              `${statusPrefix} · %${pct} (${formatBytes(item.receivedBytes)} / ${formatBytes(item.totalBytes)})`,
              `${statusPrefix} · ${pct}% (${formatBytes(item.receivedBytes)} / ${formatBytes(item.totalBytes)})`
            )
          : `${statusPrefix} · ${formatBytes(item.receivedBytes)}`
      }
      case 'completed':
        return L(
          `Tamamlandı · ${formatBytes(item.totalBytes || item.receivedBytes)}`,
          `Completed · ${formatBytes(item.totalBytes || item.receivedBytes)}`
        )
      case 'cancelled':
        return L('İptal edildi', 'Cancelled')
      case 'interrupted':
        return L('Kesintiye uğradı', 'Interrupted')
    }
  }

  function progressPercent(item: TrackedDownloadEntry): number {
    if (item.state === 'completed') return 100
    if (!item.totalBytes || item.totalBytes <= 0) return 0
    return Math.min(100, Math.max(0, Math.round((item.receivedBytes / item.totalBytes) * 100)))
  }

  async function handleOpen(id: string) {
    await window.api.openDownloadFile(id)
  }

  async function handleShowInFolder(id: string) {
    await window.api.showDownloadInFolder(id)
  }

  async function handleCancel(id: string) {
    await window.api.cancelDownload(id)
    await refresh()
  }

  async function handlePause(id: string) {
    await window.api.pauseDownload?.(id)
    await refresh()
  }

  async function handleResume(id: string) {
    await window.api.resumeDownload?.(id)
    await refresh()
  }

  async function handleRetry(id: string) {
    await window.api.retryDownload?.(id)
    await refresh()
  }

  function handleDragStart(event: DragEvent, item: TrackedDownloadEntry) {
    if (item.state !== 'completed' || !item.savePath) return
    event.preventDefault()
    window.api.startDownloadDrag?.(item.id)
  }

  async function handleClearFinished() {
    downloads = (await window.api.clearFinishedDownloads()) ?? []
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
    aria-label={L('İndirilenler', 'Downloads')}
    tabindex="-1"
    onclick={(e) => {
      if (e.target === e.currentTarget) onClose()
    }}
    onkeydown={handleKeyDown}
  >
    <div class="modal-card">
      <header class="modal-head">
        <div class="modal-title">
          <Icon name="download" size="18" />
          <h2>{L('İndirilenler', 'Downloads')}</h2>
          <span class="modal-count">{filtered.length}</span>
        </div>
        <div class="head-actions">
          {#if hasFinished}
            <button type="button" class="text-btn" onclick={handleClearFinished}>
              {L('Tamamlananları Temizle', 'Clear Completed')}
            </button>
          {/if}
          <button
            type="button"
            class="close-btn"
            aria-label={L('Kapat', 'Close')}
            title={L('Kapat (Esc)', 'Close (Esc)')}
            onclick={onClose}
          >
            <Icon name="close" size="16" />
          </button>
        </div>
      </header>

      <div class="search-row">
        <input
          bind:this={inputEl}
          type="text"
          class="search-input"
          placeholder={L('Dosya adı veya kaynak ara…', 'Search file name or source…')}
          aria-label={L('İndirilenlerde ara', 'Search downloads')}
          bind:value={query}
        />
      </div>

      <div class="modal-list">
        {#if filtered.length === 0}
          <div class="empty-state">
            {query.trim()
              ? L('Eşleşen indirme bulunamadı.', 'No matching downloads found.')
              : L('Bu oturumda henüz indirme yok.', 'No downloads yet in this session.')}
          </div>
        {:else}
          {#each filtered as item (item.id)}
            <div
              class="dl-row"
              class:done={item.state === 'completed'}
              draggable={item.state === 'completed' && Boolean(item.savePath)}
              ondragstart={(e) => handleDragStart(e, item)}
              title={item.state === 'completed' && item.savePath
                ? L('Başka uygulamaya sürükleyebilirsiniz', 'You can drag this into another app')
                : undefined}
            >
              <div class="dl-main">
                <span class="dl-name" title={item.filename}>{item.filename}</span>
                <span class="dl-meta">{stateLabel(item)}</span>
                {#if item.state === 'progressing'}
                  <div class="progress-track">
                    <div class="progress-fill" style="width: {progressPercent(item)}%"></div>
                  </div>
                {/if}
              </div>

              <div class="dl-actions">
                {#if item.state === 'progressing'}
                  {#if item.isPaused && item.canResume}
                    <button type="button" class="row-btn" onclick={() => handleResume(item.id)}>
                      {L('Devam Et', 'Resume')}
                    </button>
                  {:else if !item.isPaused}
                    <button type="button" class="row-btn" onclick={() => handlePause(item.id)}>
                      {L('Duraklat', 'Pause')}
                    </button>
                  {/if}
                  <button
                    type="button"
                    class="row-btn danger"
                    onclick={() => handleCancel(item.id)}
                  >
                    {L('İptal', 'Cancel')}
                  </button>
                {:else if item.state === 'completed' && item.savePath}
                  <button type="button" class="row-btn" onclick={() => handleOpen(item.id)}>
                    {L('Aç', 'Open')}
                  </button>
                  <button
                    type="button"
                    class="row-btn"
                    title={L('Klasörde Göster', 'Show in Folder')}
                    onclick={() => handleShowInFolder(item.id)}
                  >
                    <Icon name="folder.open" size="14" />
                    {L('Klasör', 'Folder')}
                  </button>
                {:else if (item.state === 'cancelled' || item.state === 'interrupted') && /^https?:\/\//i.test(item.url)}
                  <button type="button" class="row-btn" onclick={() => handleRetry(item.id)}>
                    {L('Tekrar Dene', 'Retry')}
                  </button>
                {/if}
              </div>
            </div>
          {/each}
        {/if}
      </div>

      <footer class="modal-foot">
        <span>{L('Ctrl+J ile aç/kapat · Esc ile kapat', 'Ctrl+J to toggle · Esc to close')}</span>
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
    width: min(680px, 100%);
    max-height: min(76vh, 640px);
    display: flex;
    flex-direction: column;
    overflow: hidden;
    border-radius: 14px;
    background: light-dark(var(--nt-paper, #fbf6ec), #1f1c19);
    color: light-dark(var(--nt-ink, #1b1712), #f4eee3);
    border: 1px solid light-dark(rgba(27, 23, 18, 0.16), rgba(255, 255, 255, 0.14));
    box-shadow: 0 20px 60px rgba(0, 0, 0, 0.28);
  }

  .modal-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 14px 16px 10px;
    border-bottom: 1px solid light-dark(rgba(27, 23, 18, 0.1), rgba(255, 255, 255, 0.1));
  }

  .modal-title {
    display: flex;
    align-items: center;
    gap: 8px;

    h2 {
      margin: 0;
      font-size: 0.98rem;
      font-weight: 650;
    }
  }

  .modal-count {
    font-size: 0.75rem;
    padding: 2px 7px;
    border-radius: 999px;
    background: light-dark(rgba(27, 23, 18, 0.08), rgba(255, 255, 255, 0.1));
    color: light-dark(rgba(27, 23, 18, 0.65), rgba(244, 238, 227, 0.7));
  }

  .head-actions {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .text-btn {
    border: 1px solid light-dark(rgba(27, 23, 18, 0.16), rgba(255, 255, 255, 0.16));
    background: transparent;
    color: inherit;
    font-size: 0.78rem;
    font-weight: 600;
    padding: 5px 10px;
    border-radius: 8px;
    cursor: pointer;

    &:hover {
      background: light-dark(rgba(27, 23, 18, 0.06), rgba(255, 255, 255, 0.08));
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

  .search-row {
    padding: 10px 16px;
  }

  .search-input {
    width: 100%;
    padding: 8px 12px;
    border-radius: 9px;
    border: 1px solid light-dark(rgba(27, 23, 18, 0.16), rgba(255, 255, 255, 0.16));
    background: light-dark(#fff, rgba(255, 255, 255, 0.05));
    color: inherit;
    font-size: 0.88rem;
    outline: none;

    &:focus {
      border-color: #c9853e;
    }
  }

  .modal-list {
    flex: 1;
    overflow-y: auto;
    padding: 4px 10px 12px;
  }

  .empty-state {
    padding: 36px 16px;
    text-align: center;
    font-size: 0.88rem;
    color: light-dark(rgba(27, 23, 18, 0.58), rgba(244, 238, 227, 0.58));
  }

  .dl-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 10px 12px;
    border-radius: 10px;

    &:hover {
      background: light-dark(rgba(27, 23, 18, 0.05), rgba(255, 255, 255, 0.06));
    }
  }

  .dl-main {
    display: flex;
    flex-direction: column;
    gap: 3px;
    min-width: 0;
    flex: 1;
  }

  .dl-name {
    font-size: 0.88rem;
    font-weight: 600;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .dl-meta {
    font-size: 0.77rem;
    color: light-dark(rgba(27, 23, 18, 0.62), rgba(244, 238, 227, 0.62));
  }

  .progress-track {
    margin-top: 4px;
    height: 4px;
    border-radius: 999px;
    background: light-dark(rgba(27, 23, 18, 0.12), rgba(255, 255, 255, 0.12));
    overflow: hidden;
  }

  .progress-fill {
    height: 100%;
    background: #c9853e;
    transition: width 180ms ease-out;
  }

  .dl-actions {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-shrink: 0;
  }

  .row-btn {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 5px 9px;
    border-radius: 7px;
    border: 1px solid light-dark(rgba(27, 23, 18, 0.16), rgba(255, 255, 255, 0.16));
    background: light-dark(#fff, rgba(255, 255, 255, 0.06));
    color: inherit;
    font-size: 0.78rem;
    font-weight: 600;
    cursor: pointer;

    &:hover {
      border-color: #c9853e;
    }

    &.danger {
      color: #dc2626;
      border-color: rgba(220, 38, 38, 0.35);
    }
  }

  .modal-foot {
    padding: 9px 16px;
    font-size: 0.75rem;
    color: light-dark(rgba(27, 23, 18, 0.56), rgba(244, 238, 227, 0.56));
    border-top: 1px solid light-dark(rgba(27, 23, 18, 0.08), rgba(255, 255, 255, 0.08));
  }
</style>
