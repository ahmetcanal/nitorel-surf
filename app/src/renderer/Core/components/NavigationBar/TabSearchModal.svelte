<svelte:options runes={true} />

<script lang="ts">
  import { onDestroy, tick } from 'svelte'
  import { fromStore } from 'svelte/store'
  import { appLanguage, pickLang } from '@deta/utils/i18n'
  import { Icon } from '@deta/icons'
  import { useTabs } from '@deta/services/tabs'
  import { useViewManager } from '@deta/services/views'
  import type { SurfCollectionsSnapshot } from '@deta/services/ipc'
  import { getCleanHostname } from '@deta/utils'
  import {
    createPointerSelectGuard,
    filterPaletteCommands,
    localizePaletteCategory,
    parsePaletteQuery,
    type PaletteCommand
  } from './commandPalette'

  const langState = fromStore(appLanguage)
  const L = (tr: string, en: string) => pickLang(tr, en, langState.current)

  let {
    open = false,
    initialQuery = '',
    commands = [],
    onClose
  }: {
    open: boolean
    initialQuery?: string
    commands?: PaletteCommand[]
    onClose: () => void
  } = $props()

  const viewManager = useViewManager()
  const tabsService = useTabs()
  const historyStore = viewManager.historyEntriesManager.entriesStore

  type SearchItem = {
    key: string
    kind:
      | 'command'
      | 'tab'
      | 'closed-tab'
      | 'mobile-tab'
      | 'collection'
      | 'highlight'
      | 'reading-list'
      | 'history'
    title: string
    subtitle: string
    badge?: string
    shortcut?: string
    tabId?: string
    closedIndex?: number
    mobileTabId?: string
    url?: string
    readingListId?: string
    run?: () => unknown
  }

  let query = $state('')
  let selectedIndex = $state(0)
  // Rows move under a still cursor while typing; only a real pointer move selects a row.
  const pointerGuard = createPointerSelectGuard()
  let collections = $state<SurfCollectionsSnapshot | null>(null)
  let highlights = $state<{ id: string; text: string; url: string; title?: string }[]>([])
  let readingList = $state<
    { id: string; title: string; url: string; excerpt?: string; read?: boolean }[]
  >([])
  let readingFullTextHits = $state<
    {
      id: string
      title: string
      url: string
      site: string
      snippet: string
      matchedBody: boolean
      read: boolean
    }[]
  >([])
  let mobileTabs = $state<{ id: string; url: string; title: string; sentAt: string }[]>([])
  let fullTextSeq = 0
  let inputEl: HTMLInputElement | undefined = $state()
  let viewsHidden = false

  async function loadArchiveSources() {
    try {
      const [col, hl, rl, mt] = await Promise.all([
        window.api.surfCollectionsGet().catch(() => null),
        window.api.listWebHighlights?.().catch(() => []),
        window.api.listReadingList?.().catch(() => []),
        window.api.listMobileTabs?.().catch(() => [])
      ])
      collections = col
      highlights = Array.isArray(hl) ? hl : []
      readingList = Array.isArray(rl) ? rl : []
      mobileTabs = Array.isArray(mt) ? mt : []
    } catch {
      collections = null
      highlights = []
      readingList = []
      mobileTabs = []
    }
  }

  $effect(() => {
    if (!open) {
      readingFullTextHits = []
      return
    }
    const needle = parsed.commandsOnly ? '' : parsed.needle
    if (needle.length < 2) {
      readingFullTextHits = []
      return
    }
    const seq = ++fullTextSeq
    const timer = setTimeout(() => {
      void window.api
        ?.searchReadingList?.(needle)
        .then((hits) => {
          if (seq === fullTextSeq && Array.isArray(hits)) {
            readingFullTextHits = hits
          }
        })
        .catch(() => {
          if (seq === fullTextSeq) readingFullTextHits = []
        })
    }, 120)
    return () => clearTimeout(timer)
  })

  $effect(() => {
    if (open) {
      if (!viewsHidden) {
        viewsHidden = true
        void viewManager.hideAll()
      }
      query = initialQuery
      selectedIndex = 0
      pointerGuard.reset()
      void loadArchiveSources()
      void tick().then(() => {
        inputEl?.focus()
        if (!initialQuery) {
          inputEl?.select()
        } else {
          const len = inputEl?.value.length ?? 0
          inputEl?.setSelectionRange(len, len)
        }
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

  const parsed = $derived(parsePaletteQuery(query))

  const results = $derived.by<SearchItem[]>(() => {
    const { commandsOnly, needle } = parsed
    const items: SearchItem[] = []
    const activeId = tabsService.activeTab?.id

    // 0. Commands (always first when starting with `>`, or matched alongside search results)
    if (commands.length > 0 && (commandsOnly || needle.length > 0)) {
      const matchedCmds = filterPaletteCommands(commands, needle)
      const cap = commandsOnly ? 40 : 6
      for (const cmd of matchedCmds.slice(0, cap)) {
        items.push({
          key: `cmd:${cmd.id}`,
          kind: 'command',
          title: cmd.title,
          subtitle: cmd.subtitle,
          badge: localizePaletteCategory(cmd.category, langState.current),
          shortcut: cmd.shortcut,
          run: cmd.run
        })
      }
    }

    if (commandsOnly) {
      return items.slice(0, 60)
    }

    // 1. Open tabs
    for (const tab of tabsService.tabs) {
      const url = tab.view.urlValue || ''
      const title =
        tab.customTitle ||
        tab.view.titleValue ||
        getCleanHostname(url) ||
        L('Yeni Sekme', 'New Tab')
      const hay = `${title} ${url}`.toLocaleLowerCase('tr')
      if (needle && !hay.includes(needle)) continue
      const badges: string[] = []
      if (tab.id === activeId) badges.push(L('Açık', 'Active'))
      if (tab.pinned) badges.push(L('Sabit', 'Pinned'))
      if (tab.sleeping) badges.push(L('Uyuyor', 'Sleeping'))
      items.push({
        key: `tab:${tab.id}`,
        kind: 'tab',
        title,
        subtitle: getCleanHostname(url) || url || L('Sekme', 'Tab'),
        badge: badges.join(' · ') || L('Sekme', 'Tab'),
        tabId: tab.id,
        url
      })
    }

    // 1b. Tabs sent from Android (E2EE surf-state)
    for (const mt of mobileTabs) {
      const hay = `${mt.title} ${mt.url}`.toLocaleLowerCase('tr')
      if (needle && !hay.includes(needle)) continue
      items.push({
        key: `mob:${mt.id}`,
        kind: 'mobile-tab',
        title: mt.title || getCleanHostname(mt.url) || mt.url,
        subtitle: `${L('Telefondan gönderildi', 'Sent from phone')} · ${getCleanHostname(mt.url) || mt.url}`,
        badge: 'Android',
        mobileTabId: mt.id,
        url: mt.url
      })
    }

    // 1c. Recently closed tabs
    const closed = tabsService.recentlyClosedTabsValue
    for (let idx = 0; idx < Math.min(closed.length, needle ? 10 : 5); idx++) {
      const ct = closed[idx]
      const url = ct.url || ''
      const title = ct.title || getCleanHostname(url) || url || L('Kapatılan Sekme', 'Closed Tab')
      const hay = `${title} ${url}`.toLocaleLowerCase('tr')
      if (needle && !hay.includes(needle)) continue
      items.push({
        key: `closed:${ct.id}:${idx}`,
        kind: 'closed-tab',
        title,
        subtitle: getCleanHostname(url) || url,
        badge: L('Son kapatılan', 'Recently closed'),
        closedIndex: idx,
        url
      })
    }

    // 2. Collection links
    if (collections) {
      const folderNames = new Map(collections.folders.map((f) => [f.id, f.name]))
      for (const link of collections.links) {
        const folderName = folderNames.get(link.folderId) ?? L('Koleksiyon', 'Collection')
        const hay = `${link.title} ${link.url} ${folderName}`.toLocaleLowerCase('tr')
        if (needle && !hay.includes(needle)) continue
        items.push({
          key: `col:${link.id}`,
          kind: 'collection',
          title: link.title || getCleanHostname(link.url) || link.url,
          subtitle: `${folderName} · ${getCleanHostname(link.url) || link.url}`,
          badge: L('Koleksiyon', 'Collection'),
          url: link.url
        })
      }
    }

    // 2b. Saved Reading List items (local full-text research archive)
    if (needle) {
      const seenRl: string[] = []
      for (const hit of readingFullTextHits) {
        seenRl.push(hit.id)
        items.push({
          key: `rl:${hit.id}`,
          kind: 'reading-list',
          title: hit.title || getCleanHostname(hit.url) || hit.url,
          subtitle: hit.snippet || getCleanHostname(hit.url) || hit.url,
          badge: hit.matchedBody
            ? L('Çevrimdışı tam metin', 'Offline full text')
            : hit.read
              ? L('Okuma · Okundu', 'Reading · Read')
              : L('Okuma listesi', 'Reading list'),
          readingListId: hit.id,
          url: hit.url
        })
      }
      let rlCount = seenRl.length
      for (const entry of readingList) {
        if (seenRl.includes(entry.id)) continue
        const hay =
          `${entry.title ?? ''} ${entry.excerpt ?? ''} ${entry.url ?? ''}`.toLocaleLowerCase('tr')
        if (!hay.includes(needle)) continue
        items.push({
          key: `rl:${entry.id}`,
          kind: 'reading-list',
          title: entry.title || getCleanHostname(entry.url) || entry.url,
          subtitle: entry.excerpt
            ? entry.excerpt.slice(0, 90)
            : getCleanHostname(entry.url) || entry.url,
          badge: entry.read
            ? L('Okuma · Okundu', 'Reading · Read')
            : L('Okuma listesi', 'Reading list'),
          readingListId: entry.id,
          url: entry.url
        })
        if (++rlCount >= 10) break
      }
    }

    // 2c. Permanent Web Highlights (offline quote search)
    if (highlights.length > 0 && needle) {
      let hlCount = 0
      for (const hl of highlights) {
        const hay = `${hl.text ?? ''} ${hl.title ?? ''} ${hl.url ?? ''}`.toLocaleLowerCase('tr')
        if (!hay.includes(needle)) continue
        items.push({
          key: `hl:${hl.id}`,
          kind: 'highlight',
          title: `“${(hl.text || '').replace(/\s+/g, ' ').trim().slice(0, 100)}”`,
          subtitle: `${hl.title || getCleanHostname(hl.url) || hl.url}`,
          badge: L('Vurgu', 'Highlight'),
          url: hl.url
        })
        if (++hlCount >= 10) break
      }
    }

    // 3. Recent history (when typing)
    const map = $historyStore
    if (map && needle) {
      const histMatches: SearchItem[] = []
      for (const entry of map.values()) {
        if (!entry?.url || /^surf(-internal)?:/i.test(entry.url)) continue
        const hay = `${entry.title ?? ''} ${entry.url}`.toLocaleLowerCase('tr')
        if (!hay.includes(needle)) continue
        histMatches.push({
          key: `hist:${entry.id}`,
          kind: 'history',
          title: entry.title || getCleanHostname(entry.url) || entry.url,
          subtitle: getCleanHostname(entry.url) || entry.url,
          badge: L('Geçmiş', 'History'),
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
    onClose()
    if (item.kind === 'command' && item.run) {
      void item.run()
    } else if (item.kind === 'tab' && item.tabId) {
      void tabsService.setActiveTab(item.tabId, true)
    } else if (item.kind === 'closed-tab' && typeof item.closedIndex === 'number') {
      void tabsService.reopenClosedTabAt(item.closedIndex)
    } else if (item.kind === 'mobile-tab' && item.url) {
      if (item.mobileTabId) void window.api.dismissMobileTab?.(item.mobileTabId)
      void tabsService.create(item.url, { active: true, activate: true })
    } else if (item.kind === 'reading-list' && item.readingListId) {
      void window.api.openReadingListOffline?.(item.readingListId).catch(() => {
        if (item.url) void tabsService.create(item.url, { active: true, activate: true })
      })
    } else if (item.url) {
      void tabsService.create(item.url, { active: true, activate: true })
    }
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
      pointerGuard.reset()
      if (results.length > 0) selectedIndex = (selectedIndex + 1) % results.length
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      pointerGuard.reset()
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
    aria-label={L('Hızlı Arama ve Komut Paleti', 'Quick Search and Command Palette')}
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
          placeholder={parsed.commandsOnly
            ? L(
                'Komut ara (Compact, Split, Workspace, Reader, Marks…)…',
                'Search commands (Compact, Split, Workspace, Reader, Marks…)…'
              )
            : L(
                'Sekme, koleksiyon, geçmiş veya komut (> ile) ara…',
                'Search tabs, collections, history, or commands (with >)…'
              )}
          aria-label={L(
            'Sekme, koleksiyon veya komut ara',
            'Search tabs, collections, or commands'
          )}
          bind:value={query}
          oninput={() => {
            // A new query starts from its best match, not from the row under the cursor.
            selectedIndex = 0
            pointerGuard.reset()
          }}
        />
        <button
          type="button"
          class="mode-chip"
          class:active={parsed.commandsOnly}
          title={L('Komut Paleti modunu aç/kapat (>)', 'Toggle Command Palette mode (>)')}
          onclick={() => {
            query = parsed.commandsOnly ? parsed.needle : `> ${query}`
            selectedIndex = 0
            pointerGuard.reset()
            void tick().then(() => inputEl?.focus())
          }}
        >
          &gt; {L('Komutlar', 'Commands')}
        </button>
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

      <div class="results-list" role="listbox">
        {#if results.length === 0}
          <div class="empty-state">
            {parsed.commandsOnly
              ? L('Eşleşen komut bulunamadı.', 'No matching commands found.')
              : L(
                  'Eşleşen sekme, komut, koleksiyon veya geçmiş kaydı yok.',
                  'No matching tabs, commands, collections, or history entries.'
                )}
          </div>
        {:else}
          {#each results as item, idx (item.key)}
            <div
              class="result-row"
              class:selected={idx === selectedIndex}
              role="option"
              aria-selected={idx === selectedIndex}
              tabindex="-1"
              onmousemove={(e) => {
                if (pointerGuard.moved(e.clientX, e.clientY)) selectedIndex = idx
              }}
              onclick={() => activateItem(item)}
            >
              <div class="row-text">
                <span class="row-title">{item.title}</span>
                <span class="row-sub">{item.subtitle}</span>
              </div>
              <div class="row-right">
                {#if item.shortcut}
                  <kbd class="kbd-hint">{item.shortcut}</kbd>
                {/if}
                {#if item.badge}
                  <span
                    class="badge"
                    class:tab={item.kind === 'tab'}
                    class:cmd={item.kind === 'command'}
                  >
                    {item.badge}
                  </span>
                {/if}
                {#if item.kind === 'tab' && item.tabId}
                  <button
                    type="button"
                    class="row-close"
                    title={L('Sekmeyi kapat', 'Close tab')}
                    aria-label={L('Sekmeyi kapat', 'Close tab')}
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
        <span
          >{L('↑/↓ seç · Enter çalıştır ·', '↑/↓ select · Enter run ·')} <code>&gt;</code>
          {L(
            'komutlar · Ctrl+Shift+K komut paleti',
            'commands · Ctrl+Shift+K command palette'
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
    align-items: flex-start;
    justify-content: center;
    padding: 72px 24px 24px;
    background: light-dark(rgba(27, 23, 18, 0.32), rgba(0, 0, 0, 0.56));
    backdrop-filter: blur(4px);
  }

  .modal-card {
    width: min(680px, 100%);
    max-height: min(74vh, 580px);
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

  .mode-chip {
    padding: 4px 9px;
    border-radius: 8px;
    border: 1px solid light-dark(rgba(27, 23, 18, 0.14), rgba(255, 255, 255, 0.14));
    background: transparent;
    color: inherit;
    font-size: 0.74rem;
    font-weight: 600;
    cursor: pointer;
    flex-shrink: 0;

    &.active,
    &:hover {
      background: light-dark(rgba(201, 133, 62, 0.18), rgba(201, 133, 62, 0.28));
      border-color: light-dark(rgba(201, 133, 62, 0.4), rgba(244, 200, 146, 0.4));
      color: light-dark(#8b4f12, #f4c892);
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

  .kbd-hint {
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    font-size: 0.7rem;
    padding: 2px 6px;
    border-radius: 5px;
    border: 1px solid light-dark(rgba(27, 23, 18, 0.16), rgba(255, 255, 255, 0.16));
    background: light-dark(rgba(27, 23, 18, 0.04), rgba(255, 255, 255, 0.06));
    color: inherit;
    opacity: 0.85;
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

    &.cmd {
      background: light-dark(rgba(73, 130, 165, 0.16), rgba(73, 130, 165, 0.28));
      color: light-dark(#2a5d7d, #9fd0ec);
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

    code {
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      padding: 0 4px;
      border-radius: 4px;
      background: light-dark(rgba(27, 23, 18, 0.07), rgba(255, 255, 255, 0.1));
    }
  }
</style>
