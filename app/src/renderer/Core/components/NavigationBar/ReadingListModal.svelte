<svelte:options runes={true} />

<script lang="ts">
  import { onDestroy, tick } from 'svelte'
  import { fromStore } from 'svelte/store'
  import { appLanguage, pickLang } from '@deta/utils/i18n'
  import { Icon } from '@deta/icons'
  import { useTabs } from '@deta/services/tabs'
  import { useViewManager } from '@deta/services/views'
  import type { ReadingListEntryMeta, WebHighlightEntry } from '@deta/services/ipc'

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
  const tabsService = useTabs()

  let activeSection = $state<'reading' | 'highlights'>('reading')
  let query = $state('')
  let readingItems = $state<ReadingListEntryMeta[]>([])
  let highlights = $state<WebHighlightEntry[]>([])
  let savingCurrent = $state(false)
  let statusNote = $state('')
  let inputEl: HTMLInputElement | undefined = $state()
  let viewsHidden = false

  async function refreshAll() {
    try {
      const [r, h] = await Promise.all([
        window.api.listReadingList(),
        window.api.listWebHighlights()
      ])
      readingItems = r ?? []
      highlights = h ?? []
    } catch {
      readingItems = []
      highlights = []
    }
  }

  $effect(() => {
    if (open) {
      if (!viewsHidden) {
        viewsHidden = true
        void viewManager.hideAll()
      }
      statusNote = ''
      void refreshAll()
      void tick().then(() => {
        inputEl?.focus()
      })
    } else if (viewsHidden) {
      viewsHidden = false
      query = ''
      void viewManager.showViews()
    }
  })

  onDestroy(() => {
    if (viewsHidden) {
      viewsHidden = false
      void viewManager.showViews()
    }
  })

  const filteredReading = $derived.by(() => {
    const needle = query.trim().toLowerCase()
    if (!needle) return readingItems
    return readingItems.filter(
      (item) =>
        item.title.toLowerCase().includes(needle) ||
        item.site.toLowerCase().includes(needle) ||
        item.excerpt.toLowerCase().includes(needle)
    )
  })

  const filteredHighlights = $derived.by(() => {
    const needle = query.trim().toLowerCase()
    if (!needle) return highlights
    return highlights.filter(
      (h) =>
        h.text.toLowerCase().includes(needle) ||
        h.title.toLowerCase().includes(needle) ||
        h.url.toLowerCase().includes(needle)
    )
  })

  async function saveCurrentPageOffline() {
    if (savingCurrent) return
    savingCurrent = true
    statusNote = ''
    try {
      const saved = await window.api.saveActivePageOffline()
      if (saved) {
        await refreshAll()
        statusNote = L(
          'Aktif sayfa çevrimdışı kopyasıyla kaydedildi.',
          'Active page saved with an offline copy.'
        )
      } else {
        statusNote = L(
          'Bu sayfa çevrimdışı kaydedilemedi (yalnız web sayfaları desteklenir).',
          'Could not save this page offline (only web pages are supported).'
        )
      }
    } finally {
      savingCurrent = false
    }
  }

  async function openOffline(id: string) {
    await window.api.openReadingListOffline(id)
    onClose()
  }

  async function toggleRead(id: string) {
    readingItems = (await window.api.toggleReadingListRead(id)) ?? []
  }

  async function removeReading(id: string) {
    readingItems = (await window.api.deleteReadingListItem(id)) ?? []
  }

  async function removeHighlight(id: string) {
    highlights = (await window.api.deleteWebHighlight(id)) ?? []
  }

  async function copyUrlHighlightsMd(url: string) {
    const md = await window.api.exportHighlightsMarkdown(url)
    if (md) {
      window.api.copyToClipboard(md)
      statusNote = L(
        'Sayfanın vurguları Markdown olarak panoya kopyalandı.',
        'Page highlights copied to clipboard as Markdown.'
      )
    }
  }

  function openUrl(url: string) {
    void tabsService.create(url, { active: true, activate: true })
    onClose()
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
    aria-label={L('Okuma Listesi ve Kalıcı Vurgular', 'Reading List and Permanent Highlights')}
    tabindex="-1"
    onclick={(e) => {
      if (e.target === e.currentTarget) onClose()
    }}
    onkeydown={handleKeyDown}
  >
    <div class="modal-card">
      <header class="modal-head">
        <div class="tabs" role="tablist">
          <button
            type="button"
            role="tab"
            class="tab-btn"
            class:active={activeSection === 'reading'}
            aria-selected={activeSection === 'reading'}
            onclick={() => (activeSection = 'reading')}
          >
            {L('Çevrimdışı Okuma', 'Offline Reading')} ({readingItems.length})
          </button>
          <button
            type="button"
            role="tab"
            class="tab-btn"
            class:active={activeSection === 'highlights'}
            aria-selected={activeSection === 'highlights'}
            onclick={() => (activeSection = 'highlights')}
          >
            {L('Kalıcı Vurgular', 'Permanent Highlights')} ({highlights.length})
          </button>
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

      <div class="toolbar">
        <input
          bind:this={inputEl}
          type="text"
          class="search-input"
          placeholder={activeSection === 'reading'
            ? L('Makale ara…', 'Search articles…')
            : L('Vurgu veya site ara…', 'Search highlights or sites…')}
          bind:value={query}
        />
        {#if activeSection === 'reading'}
          <button
            type="button"
            class="save-btn"
            disabled={savingCurrent}
            onclick={saveCurrentPageOffline}
          >
            {savingCurrent
              ? L('Kaydediliyor…', 'Saving…')
              : L('+ Bu Sayfayı Kaydet', '+ Save This Page')}
          </button>
        {/if}
      </div>

      {#if statusNote}
        <div class="status-bar">{statusNote}</div>
      {/if}

      <div class="modal-list">
        {#if activeSection === 'reading'}
          {#if filteredReading.length === 0}
            <div class="empty-state">
              {L(
                'Henüz çevrimdışı makale yok. "+ Bu Sayfayı Kaydet" ile internetsiz okuyabileceğin kopyalar oluşturabilirsin.',
                'No offline articles yet. Use "+ Save This Page" to save copies you can read without internet.'
              )}
            </div>
          {:else}
            {#each filteredReading as item (item.id)}
              <div class="entry-row" class:read={item.read}>
                <div class="entry-main">
                  <strong class="entry-title">{item.title}</strong>
                  <span class="entry-meta">
                    {item.site} · {L(
                      `${item.readMinutes} dk okuma`,
                      `${item.readMinutes} min read`
                    )}
                    {item.read ? L('· Okundu', '· Read') : ''}
                  </span>
                  {#if item.excerpt}
                    <p class="entry-excerpt">{item.excerpt}</p>
                  {/if}
                </div>
                <div class="entry-actions">
                  <button
                    type="button"
                    class="row-btn primary"
                    onclick={() => openOffline(item.id)}
                  >
                    {L('Çevrimdışı Oku', 'Read Offline')}
                  </button>
                  <button type="button" class="row-btn" onclick={() => openUrl(item.url)}>
                    {L('Siteyi Aç', 'Open Site')}
                  </button>
                  <button type="button" class="row-btn" onclick={() => toggleRead(item.id)}>
                    {item.read ? L('Okunmadı', 'Unread') : L('Okundu', 'Read')}
                  </button>
                  <button
                    type="button"
                    class="row-btn danger"
                    onclick={() => removeReading(item.id)}
                  >
                    {L('Sil', 'Delete')}
                  </button>
                </div>
              </div>
            {/each}
          {/if}
        {:else if filteredHighlights.length === 0}
          <div class="empty-state">
            {L(
              'Henüz kalıcı vurgu yok. Herhangi bir web sayfasında metin seçip sağ tık → "Sayfada Kalıcı Vurgula" de; sayfaya geri döndüğünde vurguların otomatik görünür.',
              'No permanent highlights yet. Select text on any web page and right-click → "Highlight Permanently on Page"; your highlights reappear automatically when you return.'
            )}
          </div>
        {:else}
          {#each filteredHighlights as hl (hl.id)}
            <div class="entry-row">
              <div class="entry-main">
                <blockquote class="hl-quote">{hl.text}</blockquote>
                <span class="entry-meta">{hl.title}</span>
              </div>
              <div class="entry-actions">
                <button type="button" class="row-btn" onclick={() => openUrl(hl.url)}>
                  {L('Sayfaya Git', 'Go to Page')}
                </button>
                <button type="button" class="row-btn" onclick={() => copyUrlHighlightsMd(hl.url)}>
                  {L('.md Kopyala', 'Copy .md')}
                </button>
                <button type="button" class="row-btn danger" onclick={() => removeHighlight(hl.id)}>
                  {L('Sil', 'Delete')}
                </button>
              </div>
            </div>
          {/each}
        {/if}
      </div>

      <footer class="modal-foot">
        <span>
          {L(
            'Ctrl+Shift+B ile aç/kapat · Tüm veriler cihazında yerel saklanır',
            'Ctrl+Shift+B to toggle · All data is stored locally on your device'
          )}
        </span>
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
    width: min(740px, 100%);
    max-height: min(82vh, 680px);
    display: flex;
    flex-direction: column;
    overflow: hidden;
    border-radius: 14px;
    background: light-dark(var(--nt-paper, #fbf6ec), #1f1c19);
    color: light-dark(var(--nt-ink, #1b1712), #f4eee3);
    border: 1px solid light-dark(rgba(27, 23, 18, 0.16), rgba(255, 255, 255, 0.14));
    box-shadow: 0 22px 60px rgba(0, 0, 0, 0.3);
  }

  .modal-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 12px 16px;
    border-bottom: 1px solid light-dark(rgba(27, 23, 18, 0.1), rgba(255, 255, 255, 0.1));
  }

  .tabs {
    display: flex;
    gap: 6px;
  }

  .tab-btn {
    padding: 6px 12px;
    border-radius: 9px;
    border: 1px solid transparent;
    background: transparent;
    color: inherit;
    font-size: 0.84rem;
    font-weight: 600;
    opacity: 0.68;
    cursor: pointer;

    &.active {
      opacity: 1;
      background: light-dark(#fff, rgba(255, 255, 255, 0.08));
      border-color: light-dark(rgba(27, 23, 18, 0.16), rgba(255, 255, 255, 0.16));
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
  }

  .toolbar {
    display: flex;
    gap: 8px;
    padding: 10px 16px;
  }

  .search-input {
    flex: 1;
    min-width: 0;
    padding: 8px 12px;
    border-radius: 9px;
    border: 1px solid light-dark(rgba(27, 23, 18, 0.16), rgba(255, 255, 255, 0.16));
    background: light-dark(#fff, rgba(255, 255, 255, 0.05));
    color: inherit;
    font-size: 0.86rem;
    outline: none;

    &:focus {
      border-color: #c9853e;
    }
  }

  .save-btn {
    flex-shrink: 0;
    padding: 0 12px;
    border-radius: 9px;
    border: 1px solid #1b1712;
    background: #f2c48d;
    color: #1b1712;
    font-size: 0.82rem;
    font-weight: 650;
    cursor: pointer;
  }

  .status-bar {
    padding: 0 16px 8px;
    font-size: 0.8rem;
    color: #b86f28;
  }

  .modal-list {
    flex: 1;
    overflow-y: auto;
    padding: 4px 12px 14px;
    display: grid;
    gap: 8px;
    align-content: start;
  }

  .empty-state {
    padding: 36px 20px;
    text-align: center;
    font-size: 0.86rem;
    line-height: 1.5;
    opacity: 0.65;
  }

  .entry-row {
    display: grid;
    gap: 8px;
    padding: 12px;
    border-radius: 10px;
    border: 1px solid light-dark(rgba(27, 23, 18, 0.1), rgba(255, 255, 255, 0.1));
    background: light-dark(#fff, rgba(255, 255, 255, 0.04));

    &.read {
      opacity: 0.68;
    }
  }

  .entry-main {
    display: grid;
    gap: 4px;
  }

  .entry-title {
    font-size: 0.9rem;
  }

  .entry-meta {
    font-size: 0.76rem;
    opacity: 0.65;
  }

  .entry-excerpt {
    margin: 2px 0 0;
    font-size: 0.81rem;
    line-height: 1.45;
    opacity: 0.82;
  }

  .hl-quote {
    margin: 0;
    padding: 6px 10px;
    border-left: 3px solid #c9853e;
    background: light-dark(rgba(245, 194, 95, 0.18), rgba(245, 194, 95, 0.12));
    border-radius: 0 7px 7px 0;
    font-size: 0.86rem;
    line-height: 1.45;
  }

  .entry-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }

  .row-btn {
    padding: 4px 9px;
    border-radius: 7px;
    border: 1px solid light-dark(rgba(27, 23, 18, 0.16), rgba(255, 255, 255, 0.16));
    background: transparent;
    color: inherit;
    font-size: 0.77rem;
    font-weight: 600;
    cursor: pointer;

    &.primary {
      background: #f2c48d;
      color: #1b1712;
      border-color: #1b1712;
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
