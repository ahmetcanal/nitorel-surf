<svelte:options runes={true} />

<script lang="ts">
  import { onDestroy, tick } from 'svelte'
  import { Icon } from '@deta/icons'
  import { useTabs } from '@deta/services/tabs'
  import { useViewManager } from '@deta/services/views'
  import type { SurfCollectionsSnapshot } from '@deta/services/ipc'
  import { getCleanHostname } from '@deta/utils'

  let {
    open = false,
    onClose
  }: {
    open: boolean
    onClose: () => void
  } = $props()

  const viewManager = useViewManager()
  const tabsService = useTabs()
  const historyStore = viewManager.historyEntriesManager.entriesStore

  type SearchItem = {
    key: string
    kind: 'tab' | 'collection' | 'history'
    title: string
    subtitle: string
    badge?: string
    tabId?: string
    url?: string
  }

  let query = $state('')
  let selectedIndex = $state(0)
  let collections = $state<SurfCollectionsSnapshot | null>(null)
  let inputEl: HTMLInputElement | undefined = $state()
  let viewsHidden = false

  async function loadCollections() {
    try {
      collections = await window.api.surfCollectionsGet()
    } catch {
      collections = null
    }
  }

  $effect(() => {
    if (open) {
      if (!viewsHidden) {
        viewsHidden = true
        void viewManager.hideAll()
      }
      selectedIndex = 0
      void loadCollections()
      void tick().then(() => {
        inputEl?.focus()
        inputEl?.select()
      })
    } else if (viewsHidden) {
      viewsHidden = false
      query = ''
      selectedIndex = 0
      void viewManager.showViews()
    }
  })

  onDestroy(() => {
    if (viewsHidden) {
      viewsHidden = false
      void viewManager.showViews()
    }
  })

  const results = $derived.by<SearchItem[]>(() => {
    const needle = query.trim().toLowerCase()
    const items: SearchItem[] = []
    const activeId = tabsService.activeTab?.id

    // 1. Open tabs
    for (const tab of tabsService.tabs) {
      const url = tab.view.urlValue || ''
      const title = tab.customTitle || tab.view.titleValue || getCleanHostname(url) || 'Yeni Sekme'
      const hay = `${title} ${url}`.toLowerCase()
      if (needle && !hay.includes(needle)) continue
      const badges: string[] = []
      if (tab.id === activeId) badges.push('Açık')
      if (tab.pinned) badges.push('Sabit')
      if (tab.sleeping) badges.push('Uyuyor')
      items.push({
        key: `tab:${tab.id}`,
        kind: 'tab',
        title,
        subtitle: getCleanHostname(url) || url || 'Sekme',
        badge: badges.join(' · ') || 'Sekme',
        tabId: tab.id,
        url
      })
    }

    // 2. Collection links
    if (collections) {
      const folderNames = new Map(collections.folders.map((f) => [f.id, f.name]))
      for (const link of collections.links) {
        const folderName = folderNames.get(link.folderId) ?? 'Koleksiyon'
        const hay = `${link.title} ${link.url} ${folderName}`.toLowerCase()
        if (needle && !hay.includes(needle)) continue
        items.push({
          key: `col:${link.id}`,
          kind: 'collection',
          title: link.title || getCleanHostname(link.url) || link.url,
          subtitle: `${folderName} · ${getCleanHostname(link.url) || link.url}`,
          badge: 'Koleksiyon',
          url: link.url
        })
      }
    }

    // 3. Recent history (when typing or to fill below tabs/collections)
    const map = $historyStore
    if (map && needle) {
      const histMatches: SearchItem[] = []
      for (const entry of map.values()) {
        if (!entry?.url || /^surf(-internal)?:/i.test(entry.url)) continue
        const hay = `${entry.title ?? ''} ${entry.url}`.toLowerCase()
        if (!hay.includes(needle)) continue
        histMatches.push({
          key: `hist:${entry.id}`,
          kind: 'history',
          title: entry.title || getCleanHostname(entry.url) || entry.url,
          subtitle: getCleanHostname(entry.url) || entry.url,
          badge: 'Geçmiş',
          url: entry.url
        })
        if (histMatches.length >= 16) break
      }
      items.push(...histMatches)
    }

    return items.slice(0, 60)
  })

  $effect(() => {
    if (selectedIndex >= results.length) {
      selectedIndex = Math.max(0, results.length - 1)
    }
  })

  function activateItem(item: SearchItem) {
    if (item.kind === 'tab' && item.tabId) {
      void tabsService.setActiveTab(item.tabId, true)
    } else if (item.url) {
      void tabsService.create(item.url, { active: true, activate: true })
    }
    onClose()
  }

  function closeTabItem(tabId: string, event: MouseEvent) {
    event.stopPropagation()
    tabsService.delete(tabId, true)
  }

  function handleKeyDown(event: KeyboardEvent) {
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      onClose()
    } else if (event.key === 'ArrowDown') {
      event.preventDefault()
      if (results.length > 0) selectedIndex = (selectedIndex + 1) % results.length
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      if (results.length > 0) selectedIndex = (selectedIndex - 1 + results.length) % results.length
    } else if (event.key === 'Enter') {
      event.preventDefault()
      const chosen = results[selectedIndex]
      if (chosen) activateItem(chosen)
    }
  }
</script>

{#if open}
  <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
  <div
    class="modal-backdrop"
    role="dialog"
    aria-modal="true"
    aria-label="Sekmelerde ve Koleksiyonlarda Ara"
    tabindex="-1"
    onclick={(e) => {
      if (e.target === e.currentTarget) onClose()
    }}
    onkeydown={handleKeyDown}
  >
    <div class="modal-card">
      <div class="search-head">
        <Icon name="search" size="17" />
        <input
          bind:this={inputEl}
          type="text"
          class="search-input"
          placeholder="Açık sekmeler, koleksiyonlar veya geçmişte ara…"
          aria-label="Sekme veya koleksiyon ara"
          bind:value={query}
        />
        <button
          type="button"
          class="close-btn"
          aria-label="Kapat"
          title="Kapat (Esc)"
          onclick={onClose}
        >
          <Icon name="close" size="16" />
        </button>
      </div>

      <div class="results-list" role="listbox">
        {#if results.length === 0}
          <div class="empty-state">Eşleşen sekme, koleksiyon veya geçmiş kaydı yok.</div>
        {:else}
          {#each results as item, idx (item.key)}
            <div
              class="result-row"
              class:selected={idx === selectedIndex}
              role="option"
              aria-selected={idx === selectedIndex}
              tabindex="-1"
              onmouseenter={() => (selectedIndex = idx)}
              onclick={() => activateItem(item)}
            >
              <div class="row-text">
                <span class="row-title">{item.title}</span>
                <span class="row-sub">{item.subtitle}</span>
              </div>
              <div class="row-right">
                {#if item.badge}
                  <span class="badge" class:tab={item.kind === 'tab'}>{item.badge}</span>
                {/if}
                {#if item.kind === 'tab' && item.tabId}
                  <button
                    type="button"
                    class="row-close"
                    title="Sekmeyi kapat"
                    aria-label="Sekmeyi kapat"
                    onclick={(e) => closeTabItem(item.tabId!, e)}
                  >
                    <Icon name="close" size="13" />
                  </button>
                {/if}
              </div>
            </div>
          {/each}
        {/if}
      </div>

      <footer class="modal-foot">
        <span>↑/↓ seç · Enter aç · Ctrl+K kapat</span>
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
    align-items: flex-start;
    justify-content: center;
    padding: 72px 24px 24px;
    background: light-dark(rgba(27, 23, 18, 0.32), rgba(0, 0, 0, 0.56));
    backdrop-filter: blur(4px);
  }

  .modal-card {
    width: min(640px, 100%);
    max-height: min(72vh, 560px);
    display: flex;
    flex-direction: column;
    overflow: hidden;
    border-radius: 14px;
    background: light-dark(var(--nt-paper, #fbf6ec), #1f1c19);
    color: light-dark(var(--nt-ink, #1b1712), #f4eee3);
    border: 1px solid light-dark(rgba(27, 23, 18, 0.16), rgba(255, 255, 255, 0.14));
    box-shadow: 0 22px 60px rgba(0, 0, 0, 0.3);
  }

  .search-head {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 12px 14px;
    border-bottom: 1px solid light-dark(rgba(27, 23, 18, 0.1), rgba(255, 255, 255, 0.1));
  }

  .search-input {
    flex: 1;
    min-width: 0;
    border: none;
    outline: none;
    background: transparent;
    color: inherit;
    font-size: 0.94rem;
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

  .results-list {
    flex: 1;
    overflow-y: auto;
    padding: 6px 8px;
  }

  .empty-state {
    padding: 32px 16px;
    text-align: center;
    font-size: 0.88rem;
    color: light-dark(rgba(27, 23, 18, 0.56), rgba(244, 238, 227, 0.56));
  }

  .result-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    padding: 8px 10px;
    border-radius: 9px;
    cursor: pointer;

    &.selected {
      background: light-dark(rgba(201, 133, 62, 0.16), rgba(201, 133, 62, 0.24));
    }
  }

  .row-text {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
    flex: 1;
  }

  .row-title {
    font-size: 0.88rem;
    font-weight: 600;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .row-sub {
    font-size: 0.76rem;
    color: light-dark(rgba(27, 23, 18, 0.6), rgba(244, 238, 227, 0.6));
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .row-right {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-shrink: 0;
  }

  .badge {
    font-size: 0.72rem;
    font-weight: 600;
    padding: 2px 7px;
    border-radius: 999px;
    background: light-dark(rgba(27, 23, 18, 0.08), rgba(255, 255, 255, 0.1));
    color: light-dark(rgba(27, 23, 18, 0.72), rgba(244, 238, 227, 0.78));

    &.tab {
      background: light-dark(rgba(201, 133, 62, 0.18), rgba(201, 133, 62, 0.28));
      color: light-dark(#8b4f12, #f4c892);
    }
  }

  .row-close {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 22px;
    height: 22px;
    border-radius: 6px;
    border: none;
    background: transparent;
    color: inherit;
    opacity: 0.65;
    cursor: pointer;

    &:hover {
      opacity: 1;
      background: light-dark(rgba(27, 23, 18, 0.1), rgba(255, 255, 255, 0.12));
    }
  }

  .modal-foot {
    padding: 8px 14px;
    font-size: 0.75rem;
    color: light-dark(rgba(27, 23, 18, 0.56), rgba(244, 238, 227, 0.56));
    border-top: 1px solid light-dark(rgba(27, 23, 18, 0.08), rgba(255, 255, 255, 0.08));
  }
</style>
