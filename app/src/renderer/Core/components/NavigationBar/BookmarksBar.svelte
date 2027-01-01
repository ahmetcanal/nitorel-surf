<svelte:options runes={true} />

<script lang="ts">
  import { onMount } from 'svelte'
  import { fromStore } from 'svelte/store'
  import { appLanguage, pickLang } from '@deta/utils/i18n'
  import { useBrowser } from '@deta/services/browser'

  const langState = fromStore(appLanguage)
  const L = (tr: string, en: string) => pickLang(tr, en, langState.current)
  import { useTabs } from '@deta/services/tabs'
  import { matchesCollectionLinkTab } from '@deta/services/views'
  import type {
    SurfCollection,
    SurfCollectionColor,
    SurfCollectionItem,
    SurfCollectionsMutation,
    SurfCollectionsMutationResult,
    SurfCollectionsSnapshot
  } from '@deta/services/ipc'
  import type { BookmarksBarMode } from '@deta/types'
  import Overlay from '../Overlays/Overlay.svelte'
  import { siteIconsStore, siteIconSrc, requestSiteIcon } from '../../stores/siteIcons'
  import {
    buildSidebarCollectionsTree,
    collectSubtreeLinks,
    getRootBookmarkItems,
    isUrlBookmarkedInTarget,
    type SidebarCollectionTreeNode
  } from '../Tabs/sidebarCollectionsTree'

  type BookmarksApi = {
    surfCollectionsGet?: () => Promise<SurfCollectionsSnapshot>
    surfCollectionsMutate?: (
      input: SurfCollectionsMutation
    ) => Promise<SurfCollectionsMutationResult>
    onSurfCollectionsChanged?: (cb: (snapshot: SurfCollectionsSnapshot) => void) => () => void
  }

  const COLOR_HEX: Record<SurfCollectionColor, string> = {
    amber: '#c68a3f',
    teal: '#4b8fa6',
    violet: '#846cb4',
    rose: '#d07d88',
    ink: '#5a5248'
  }

  let {
    mode = 'horizontal',
    onChangeMode
  }: {
    mode?: BookmarksBarMode
    onChangeMode?: (next: BookmarksBarMode) => void
  } = $props()

  const browser = useBrowser()
  const tabsService = useTabs()
  const siteIcons = fromStore(siteIconsStore)
  const api = () => window.api as unknown as BookmarksApi

  let collections = $state<SurfCollection[]>([])
  let items = $state<SurfCollectionItem[]>([])
  let failedFavicons = $state<Record<string, boolean>>({})

  let openFolderId = $state<string | null>(null)
  let folderBounds = $state({ x: 16, y: 112, width: 280, height: 240 })
  let barBusy = $state(false)

  const activeUrl = $derived(tabsService.activeTab?.view?.urlValue ?? '')
  const activeTitle = $derived(
    tabsService.activeTab?.customTitle || tabsService.activeTab?.view?.titleValue || ''
  )
  const canBookmarkActive = $derived(/^https?:\/\//i.test(activeUrl))
  const rootMatch = $derived(isUrlBookmarkedInTarget(items, activeUrl, null))

  const rootLinks = $derived(getRootBookmarkItems(items))
  const tree = $derived(buildSidebarCollectionsTree(collections, items))
  const openFolderNode = $derived(
    openFolderId ? (tree.find((n) => n.collection.id === openFolderId) ?? null) : null
  )

  const applySnapshot = (snapshot: SurfCollectionsSnapshot | null | undefined) => {
    if (!snapshot) return
    collections = Array.isArray(snapshot.collections) ? snapshot.collections : []
    items = Array.isArray(snapshot.items) ? snapshot.items : []
    if (openFolderId && !collections.some((c) => c.id === openFolderId)) {
      openFolderId = null
    }
  }

  const mutate = async (
    payload: SurfCollectionsMutation
  ): Promise<SurfCollectionsMutationResult> => {
    const fn = api().surfCollectionsMutate
    if (!fn)
      return { ok: false, error: L('Yer imi deposu hazır değil.', 'Bookmark store is not ready.') }
    const res = await fn(payload)
    if (res.ok) applySnapshot(res.snapshot)
    return res
  }

  onMount(() => {
    const getFn = api().surfCollectionsGet
    if (getFn) {
      void getFn()
        .then((snap) => applySnapshot(snap))
        .catch(() => {})
    }
    const unsub = api().onSurfCollectionsChanged?.((snap) => applySnapshot(snap))
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && openFolderId) openFolderId = null
    }
    window.addEventListener('keydown', onKeyDown)
    return () => {
      unsub?.()
      window.removeEventListener('keydown', onKeyDown)
    }
  })

  const openLink = (url: string, newTab: boolean) => {
    if (!url) return
    openFolderId = null
    if (!newTab) {
      const existing = tabsService.tabs.find((t) =>
        matchesCollectionLinkTab(t.view?.urlValue ?? '', url)
      )
      if (existing) {
        void tabsService.setActiveTab(existing.id, true)
        return
      }
    }
    const active = tabsService.activeTab
    const activeIsBlank = Boolean(
      active && !active.pinned && active.view?.urlValue === 'surf://surf/notebook'
    )
    const target = !newTab && activeIsBlank ? 'active_tab' : newTab ? 'tab' : 'active_tab'
    void browser.navigateToUrl(url, { target })
  }

  const openAllLinks = (node: SidebarCollectionTreeNode) => {
    const links = collectSubtreeLinks(node)
    if (!links.length) return
    openFolderId = null
    const [first, ...rest] = links
    void browser.navigateToUrl(first.url, { target: 'tab' })
    for (const item of rest) {
      void browser.navigateToUrl(item.url, { target: 'background_tab' })
    }
  }

  const toggleFolder = (e: MouseEvent, folderId: string) => {
    e.stopPropagation()
    if (openFolderId === folderId) {
      openFolderId = null
      return
    }
    const btn = e.currentTarget as HTMLElement
    const rect = btn.getBoundingClientRect()
    const node = tree.find((n) => n.collection.id === folderId)
    const rowCount =
      (node?.items.length ?? 0) +
      (node?.children.reduce((s, c) => s + Math.max(1, c.items.length) + 1, 0) ?? 0)
    const estimatedHeight = Math.min(380, Math.max(120, 96 + rowCount * 32))
    const width = 276
    const maxX = Math.max(8, window.innerWidth - width - 12)
    folderBounds = {
      x: Math.round(Math.max(8, Math.min(rect.left, maxX))),
      y: Math.round(rect.bottom + 4),
      width,
      height: estimatedHeight
    }
    openFolderId = folderId
  }

  const handleToggleActiveRootBookmark = async () => {
    if (!canBookmarkActive || barBusy) return
    barBusy = true
    try {
      if (rootMatch) {
        await mutate({ type: 'remove-link', itemId: rootMatch.id })
      } else {
        await mutate({
          type: 'add-links',
          collectionId: null,
          links: [{ url: activeUrl, title: activeTitle || undefined }]
        })
      }
    } finally {
      barBusy = false
    }
  }

  const handleAddActiveToFolder = async (collectionId: string) => {
    if (!canBookmarkActive || barBusy) return
    barBusy = true
    try {
      await mutate({
        type: 'add-links',
        collectionId,
        links: [{ url: activeUrl, title: activeTitle || undefined }]
      })
    } finally {
      barBusy = false
    }
  }

  const handleRemoveLink = async (itemId: string, e: MouseEvent) => {
    e.stopPropagation()
    await mutate({ type: 'remove-link', itemId })
  }

  const handleMoveToRoot = async (itemId: string, e: MouseEvent) => {
    e.stopPropagation()
    await mutate({ type: 'edit-link', itemId, collectionId: null })
  }

  const hostOf = (url: string) => {
    try {
      return new URL(url).hostname.replace(/^www\./, '')
    } catch {
      return ''
    }
  }
</script>

<nav class="bookmarks-bar" aria-label={L('Yer İmi Çubuğu', 'Bookmarks Bar')} data-bookmarks-bar>
  <div class="bar-scroll">
    {#each rootLinks as item (item.id)}
      {@const faviconSrc = siteIconSrc(item.url, siteIcons.current)}
      <button
        type="button"
        class="bar-item"
        class:active={matchesCollectionLinkTab(activeUrl, item.url)}
        data-bar-link-id={item.id}
        title={`${item.title}\n${item.url}`}
        onclick={(e) => openLink(item.url, e.ctrlKey || e.metaKey || e.shiftKey)}
        onauxclick={(e) => {
          if (e.button === 1) openLink(item.url, true)
        }}
      >
        <span class="bar-favicon" aria-hidden="true">
          {#if faviconSrc && !failedFavicons[faviconSrc]}
            <img
              src={faviconSrc}
              alt=""
              draggable="false"
              onerror={() => {
                failedFavicons = { ...failedFavicons, [faviconSrc]: true }
                requestSiteIcon(item.url)
              }}
            />
          {:else}
            <svg
              viewBox="0 0 24 24"
              width="13"
              height="13"
              fill="none"
              stroke="currentColor"
              stroke-width="1.9"
            >
              <circle cx="12" cy="12" r="9" />
              <path d="M3.6 9h16.8M3.6 15h16.8" />
            </svg>
          {/if}
        </span>
        <span class="bar-label">{item.title}</span>
      </button>
    {/each}

    {#if rootLinks.length > 0 && tree.length > 0}
      <span class="bar-sep" aria-hidden="true"></span>
    {/if}

    {#each tree as node (node.collection.id)}
      <button
        type="button"
        class="bar-item folder"
        class:open={openFolderId === node.collection.id}
        data-bar-folder-id={node.collection.id}
        aria-expanded={openFolderId === node.collection.id}
        title={L(
          `${node.collection.name} (${node.totalCount} yer imi)`,
          `${node.collection.name} (${node.totalCount} bookmarks)`
        )}
        onclick={(e) => toggleFolder(e, node.collection.id)}
      >
        <svg
          width="13"
          height="13"
          viewBox="0 0 24 24"
          fill="none"
          stroke={COLOR_HEX[node.collection.color] ?? COLOR_HEX.amber}
          stroke-width="2"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        >
          <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7z" />
        </svg>
        <span class="bar-label">{node.collection.name}</span>
        {#if node.totalCount > 0}
          <span class="bar-count">{node.totalCount}</span>
        {/if}
      </button>
    {/each}

    {#if rootLinks.length === 0 && tree.length === 0}
      <span class="bar-empty">
        {L('Yer imleri ve klasörler burada görünür', 'Bookmarks and folders appear here')}
      </span>
    {/if}
  </div>

  <div class="bar-actions">
    {#if canBookmarkActive}
      <button
        type="button"
        class="bar-action-btn"
        class:saved={Boolean(rootMatch)}
        data-bar-pin-active
        disabled={barBusy}
        title={rootMatch
          ? L(
              'Bu sayfa yer imi çubuğunda sabitli — kaldırmak için tıkla',
              'This page is pinned on the bookmarks bar — click to remove'
            )
          : L(
              'Bu sayfayı yer imi çubuğuna sabitle (klasörsüz)',
              'Pin this page to the bookmarks bar (no folder)'
            )}
        aria-label={rootMatch
          ? L('Yer iminden kaldır', 'Remove bookmark')
          : L('Yer imi çubuğuna sabitle', 'Pin to bookmarks bar')}
        onclick={() => void handleToggleActiveRootBookmark()}
      >
        {#if rootMatch}{L('✓ Sabit', '✓ Pinned')}{:else}{L('+ Sabitle', '+ Pin')}{/if}
      </button>
    {/if}
    {#if onChangeMode}
      <button
        type="button"
        class="bar-icon-btn"
        data-bar-hide
        title={mode === 'always'
          ? L('Sadece yatay sekmelerde göster', 'Show only in horizontal tabs')
          : L('Yer imi çubuğunu gizle', 'Hide bookmarks bar')}
        aria-label={L('Yer imi çubuğunu gizle', 'Hide bookmarks bar')}
        onclick={() => onChangeMode?.(mode === 'always' ? 'horizontal' : 'off')}
      >
        ×
      </button>
    {/if}
  </div>
</nav>

{#if openFolderNode}
  <Overlay
    bounds={folderBounds}
    dismissOnWindowClick={true}
    onDismiss={() => (openFolderId = null)}
  >
    <div
      class="bar-popover"
      role="menu"
      aria-label={openFolderNode.collection.name}
      data-bar-folder-popover
    >
      <div class="pop-head">
        <span class="pop-title">{openFolderNode.collection.name}</span>
        <div class="pop-head-acts">
          {#if openFolderNode.totalCount > 0}
            <button
              type="button"
              class="pop-mini"
              title={L('Tümünü yeni sekmelerde aç', 'Open all in new tabs')}
              onclick={() => openAllLinks(openFolderNode)}
            >
              {L('Tümünü aç ↗', 'Open all ↗')}
            </button>
          {/if}
          {#if canBookmarkActive}
            <button
              type="button"
              class="pop-mini"
              title={L('Etkin sekmeyi bu klasöre ekle', 'Add active tab to this folder')}
              onclick={() => void handleAddActiveToFolder(openFolderNode.collection.id)}
            >
              {L('+ Ekle', '+ Add')}
            </button>
          {/if}
          <button
            type="button"
            class="pop-close"
            aria-label={L('Kapat', 'Close')}
            onclick={() => (openFolderId = null)}
          >
            ×
          </button>
        </div>
      </div>

      <div class="pop-list">
        {#each openFolderNode.children as child (child.collection.id)}
          <div class="pop-sub-label">▸ {child.collection.name}</div>
          {#each child.items as item (item.id)}
            {@const faviconSrc = siteIconSrc(item.url, siteIcons.current)}
            <div class="pop-row sub">
              <button
                type="button"
                class="pop-link"
                title={item.url}
                onclick={(e) => openLink(item.url, e.ctrlKey || e.metaKey || e.shiftKey)}
                onauxclick={(e) => {
                  if (e.button === 1) openLink(item.url, true)
                }}
              >
                <span class="bar-favicon" aria-hidden="true">
                  {#if faviconSrc && !failedFavicons[faviconSrc]}
                    <img src={faviconSrc} alt="" draggable="false" />
                  {:else}
                    <span class="pop-dot"></span>
                  {/if}
                </span>
                <span class="pop-link-title">{item.title}</span>
                <span class="pop-host">{hostOf(item.url)}</span>
              </button>
              <button
                type="button"
                class="pop-act"
                title={L('Çubuğa çıkar (klasörsüz yap)', 'Move to bar (no folder)')}
                aria-label={L('Klasörsüz yap', 'Move out of folder')}
                onclick={(e) => void handleMoveToRoot(item.id, e)}
              >
                ↑
              </button>
              <button
                type="button"
                class="pop-act danger"
                title={L('Sil', 'Delete')}
                aria-label={L('Sil', 'Delete')}
                onclick={(e) => void handleRemoveLink(item.id, e)}
              >
                ×
              </button>
            </div>
          {/each}
        {/each}

        {#each openFolderNode.items as item (item.id)}
          {@const faviconSrc = siteIconSrc(item.url, siteIcons.current)}
          <div class="pop-row">
            <button
              type="button"
              class="pop-link"
              title={item.url}
              onclick={(e) => openLink(item.url, e.ctrlKey || e.metaKey || e.shiftKey)}
              onauxclick={(e) => {
                if (e.button === 1) openLink(item.url, true)
              }}
            >
              <span class="bar-favicon" aria-hidden="true">
                {#if faviconSrc && !failedFavicons[faviconSrc]}
                  <img src={faviconSrc} alt="" draggable="false" />
                {:else}
                  <span class="pop-dot"></span>
                {/if}
              </span>
              <span class="pop-link-title">{item.title}</span>
              <span class="pop-host">{hostOf(item.url)}</span>
            </button>
            <button
              type="button"
              class="pop-act"
              title={L('Çubuğa çıkar (klasörsüz yap)', 'Move to bar (no folder)')}
              aria-label={L('Klasörsüz yap', 'Move out of folder')}
              onclick={(e) => void handleMoveToRoot(item.id, e)}
            >
              ↑
            </button>
            <button
              type="button"
              class="pop-act danger"
              title={L('Sil', 'Delete')}
              aria-label={L('Sil', 'Delete')}
              onclick={(e) => void handleRemoveLink(item.id, e)}
            >
              ×
            </button>
          </div>
        {/each}

        {#if openFolderNode.items.length === 0 && openFolderNode.children.length === 0}
          <p class="pop-empty">{L('Bu klasör henüz boş.', 'This folder is empty.')}</p>
        {/if}
      </div>
    </div>
  </Overlay>
{/if}

<style lang="scss">
  .bookmarks-bar {
    height: 31px;
    flex-shrink: 0;
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 0 10px;
    border-bottom: 1px solid light-dark(rgba(27, 23, 18, 0.09), rgba(239, 228, 207, 0.1));
    background: light-dark(rgba(250, 245, 235, 0.96), rgba(31, 27, 22, 0.96));
    color: light-dark(#2c261f, #ede6d9);
    font-size: 12px;
    app-region: no-drag;
    overflow: hidden;
  }

  .bar-scroll {
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: center;
    gap: 3px;
    overflow-x: auto;
    overflow-y: hidden;
    scrollbar-width: none;

    &::-webkit-scrollbar {
      display: none;
    }
  }

  .bar-item {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    height: 23px;
    max-width: 170px;
    padding: 0 8px;
    border: 1px solid transparent;
    border-radius: 6px;
    background: transparent;
    color: inherit;
    font: inherit;
    font-size: 11.8px;
    font-weight: 520;
    white-space: nowrap;
    cursor: pointer;
    flex-shrink: 0;
    transition: background-color 100ms ease;

    &:hover,
    &.open {
      background: light-dark(rgba(27, 23, 18, 0.075), rgba(255, 255, 255, 0.1));
    }

    &.active {
      background: light-dark(rgba(255, 253, 248, 0.95), rgba(64, 58, 49, 0.72));
      border-color: light-dark(rgba(27, 23, 18, 0.11), rgba(239, 228, 207, 0.14));
    }

    &.folder {
      font-weight: 590;
    }
  }

  .bar-favicon {
    width: 13px;
    height: 13px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;

    img {
      width: 13px;
      height: 13px;
      border-radius: 3px;
      object-fit: contain;
    }
  }

  .bar-label {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .bar-count {
    font-size: 10px;
    font-weight: 600;
    opacity: 0.6;
  }

  .bar-sep {
    width: 1px;
    height: 14px;
    background: light-dark(rgba(27, 23, 18, 0.14), rgba(239, 228, 207, 0.16));
    margin: 0 3px;
    flex-shrink: 0;
  }

  .bar-empty {
    font-size: 11px;
    opacity: 0.55;
    padding: 0 4px;
    white-space: nowrap;
  }

  .bar-actions {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    flex-shrink: 0;
  }

  .bar-action-btn {
    height: 22px;
    padding: 0 8px;
    border-radius: 6px;
    border: 1px solid light-dark(rgba(27, 23, 18, 0.14), rgba(239, 228, 207, 0.16));
    background: light-dark(rgba(255, 253, 248, 0.78), rgba(45, 41, 35, 0.6));
    color: inherit;
    font: inherit;
    font-size: 11px;
    font-weight: 600;
    cursor: pointer;

    &:hover {
      background: light-dark(#fffdf9, rgba(64, 58, 49, 0.85));
    }

    &.saved {
      border-color: light-dark(rgba(198, 138, 63, 0.45), rgba(228, 168, 95, 0.45));
      background: light-dark(rgba(198, 138, 63, 0.14), rgba(228, 168, 95, 0.18));
    }
  }

  .bar-icon-btn {
    width: 22px;
    height: 22px;
    border: none;
    border-radius: 5px;
    background: transparent;
    color: inherit;
    opacity: 0.62;
    font-size: 14px;
    line-height: 1;
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    justify-content: center;

    &:hover {
      opacity: 1;
      background: light-dark(rgba(27, 23, 18, 0.08), rgba(255, 255, 255, 0.1));
    }
  }

  :global(.bar-popover) {
    width: 100%;
    height: 100%;
    box-sizing: border-box;
    display: flex;
    flex-direction: column;
    border-radius: 11px;
    border: 1px solid light-dark(rgba(27, 23, 18, 0.16), rgba(239, 228, 207, 0.18));
    background: light-dark(#fffdf9, #211d18);
    color: light-dark(#1b1712, #f4efe5);
    box-shadow: 0 10px 28px light-dark(rgba(27, 23, 18, 0.16), rgba(0, 0, 0, 0.48));
    font-family: Inter, system-ui, sans-serif;
    overflow: hidden;
  }

  :global(.pop-head) {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    padding: 7px 9px;
    border-bottom: 1px solid light-dark(rgba(27, 23, 18, 0.09), rgba(239, 228, 207, 0.11));
  }

  :global(.pop-title) {
    font-size: 12px;
    font-weight: 700;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  :global(.pop-head-acts) {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    flex-shrink: 0;
  }

  :global(.pop-mini),
  :global(.pop-close) {
    border: 1px solid light-dark(rgba(27, 23, 18, 0.14), rgba(239, 228, 207, 0.16));
    background: transparent;
    color: inherit;
    font: inherit;
    font-size: 10.5px;
    font-weight: 600;
    border-radius: 5px;
    padding: 2px 6px;
    cursor: pointer;

    &:hover {
      background: light-dark(rgba(27, 23, 18, 0.07), rgba(255, 255, 255, 0.1));
    }
  }

  :global(.pop-list) {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    padding: 5px;
    display: flex;
    flex-direction: column;
    gap: 1px;
  }

  :global(.pop-sub-label) {
    font-size: 10.5px;
    font-weight: 650;
    opacity: 0.72;
    padding: 5px 6px 2px;
  }

  :global(.pop-row) {
    display: flex;
    align-items: center;
    gap: 2px;
    border-radius: 7px;

    &.sub {
      padding-left: 10px;
    }

    &:hover {
      background: light-dark(rgba(27, 23, 18, 0.06), rgba(255, 255, 255, 0.08));

      .pop-act {
        opacity: 1;
      }

      .pop-host {
        display: none;
      }
    }
  }

  :global(.pop-link) {
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: center;
    gap: 6px;
    border: none;
    background: transparent;
    color: inherit;
    font: inherit;
    font-size: 12px;
    padding: 5px 6px;
    text-align: left;
    cursor: pointer;
  }

  :global(.pop-dot) {
    width: 6px;
    height: 6px;
    border-radius: 999px;
    background: light-dark(#c68a3f, #e4a85f);
  }

  :global(.pop-link-title) {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  :global(.pop-host) {
    margin-left: auto;
    font-size: 10.5px;
    opacity: 0.55;
    max-width: 82px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  :global(.pop-act) {
    width: 20px;
    height: 20px;
    border: none;
    border-radius: 5px;
    background: transparent;
    color: inherit;
    opacity: 0;
    font-size: 12px;
    cursor: pointer;

    &:hover {
      background: light-dark(rgba(27, 23, 18, 0.1), rgba(255, 255, 255, 0.14));
    }

    &.danger:hover {
      color: light-dark(#9f2323, #f3a1a1);
    }
  }

  :global(.pop-empty) {
    margin: 8px;
    font-size: 11.5px;
    opacity: 0.65;
  }
</style>
