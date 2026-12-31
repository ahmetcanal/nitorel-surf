<svelte:options runes={true} />

<script lang="ts">
  import { onMount } from 'svelte'
  import { fromStore } from 'svelte/store'
  import { appLanguage, pickLang } from '@deta/utils/i18n'
  import type {
    SurfCollection,
    SurfCollectionColor,
    SurfCollectionItem,
    SurfCollectionsMutation,
    SurfCollectionsMutationResult,
    SurfCollectionsSnapshot
  } from '@deta/services/ipc'
  import SidebarCollectionsNode from './SidebarCollectionsNode.svelte'
  import {
    buildSidebarCollectionsTree,
    filterSidebarCollectionsTree,
    getRootBookmarkItems
  } from './sidebarCollectionsTree'

  const langState = fromStore(appLanguage)
  const L = (tr: string, en: string) => pickLang(tr, en, langState.current)

  type CoreCollectionsApi = {
    surfCollectionsGet?: () => Promise<SurfCollectionsSnapshot>
    surfCollectionsMutate?: (
      input: SurfCollectionsMutation
    ) => Promise<SurfCollectionsMutationResult>
    onSurfCollectionsChanged?: (cb: (snapshot: SurfCollectionsSnapshot) => void) => () => void
  }

  const COLORS = $derived<{ id: SurfCollectionColor; hex: string; label: string }[]>([
    { id: 'amber', hex: '#c68a3f', label: L('Kehribar', 'Amber') },
    { id: 'teal', hex: '#4b8fa6', label: L('Turkuaz', 'Teal') },
    { id: 'violet', hex: '#846cb4', label: L('Mor', 'Violet') },
    { id: 'rose', hex: '#d07d88', label: L('Gül', 'Rose') },
    { id: 'ink', hex: '#4c463e', label: L('Mürekkep', 'Ink') }
  ])

  let {
    collapsed = false,
    expandedIds,
    activeUrl = '',
    activeTitle = '',
    searchFilter = '',
    resolveTabById,
    onToggleSection,
    onToggleExpand,
    onEnsureExpanded,
    onOpenLink,
    onOpenAllLinks,
    onPinLink
  }: {
    collapsed?: boolean
    expandedIds: Set<string>
    activeUrl?: string
    activeTitle?: string
    searchFilter?: string
    resolveTabById?: (tabId: string) => { url: string; title: string } | null
    onToggleSection: () => void
    onToggleExpand: (collectionId: string) => void
    onEnsureExpanded: (collectionId: string) => void
    onOpenLink: (item: SurfCollectionItem, newTab: boolean) => void
    onOpenAllLinks: (items: SurfCollectionItem[]) => void
    onPinLink?: (item: SurfCollectionItem) => void
  } = $props()

  const api = () => window.api as unknown as CoreCollectionsApi

  let collections = $state<SurfCollection[]>([])
  let items = $state<SurfCollectionItem[]>([])
  let loaded = $state(false)

  let creatingRoot = $state(false)
  let creatingRootLink = $state(false)
  let rootName = $state('')
  let rootColor = $state<SurfCollectionColor>('amber')
  let rootError = $state('')
  let rootBusy = $state(false)

  let inlineForm = $state<{
    mode: 'create-sub' | 'rename' | 'add-link' | 'rename-link'
    targetId: string
  } | null>(null)
  let inlineName = $state('')
  let inlineError = $state('')
  let inlineBusy = $state(false)
  let statusBanner = $state('')
  let bannerTimer: ReturnType<typeof setTimeout> | null = null

  const canSaveActiveTab = $derived(/^https?:\/\//i.test(activeUrl))
  const rootLinks = $derived(getRootBookmarkItems(items, searchFilter))
  const rawTree = $derived(buildSidebarCollectionsTree(collections, items))
  const tree = $derived(filterSidebarCollectionsTree(rawTree, searchFilter))
  const effectiveExpandedIds = $derived(
    searchFilter.trim() ? new Set(collections.map((c) => c.id)) : expandedIds
  )

  const focusOnMount = (node: HTMLInputElement) => {
    requestAnimationFrame(() => {
      node.focus()
      node.select()
    })
  }

  const applySnapshot = (snapshot: SurfCollectionsSnapshot | null | undefined) => {
    if (!snapshot) return
    collections = Array.isArray(snapshot.collections) ? snapshot.collections : []
    items = Array.isArray(snapshot.items) ? snapshot.items : []
    loaded = true
  }

  const flashBanner = (msg: string) => {
    statusBanner = msg
    if (bannerTimer) clearTimeout(bannerTimer)
    bannerTimer = setTimeout(() => (statusBanner = ''), 2800)
  }

  const mutate = async (
    payload: SurfCollectionsMutation
  ): Promise<SurfCollectionsMutationResult> => {
    const fn = api().surfCollectionsMutate
    if (!fn)
      return { ok: false, error: L('Yer imi deposu hazır değil.', 'Bookmark store is not ready.') }
    const res = await fn(payload)
    if (res.ok) {
      applySnapshot(res.snapshot)
    }
    return res
  }

  onMount(() => {
    const getFn = api().surfCollectionsGet
    if (getFn) {
      void getFn()
        .then((snap) => applySnapshot(snap))
        .catch((err) => {
          console.error('[collections] failed to load collections', err)
          loaded = true
        })
    } else {
      loaded = true
    }
    const unsub = api().onSurfCollectionsChanged?.((snap) => applySnapshot(snap))
    return () => {
      if (bannerTimer) clearTimeout(bannerTimer)
      unsub?.()
    }
  })

  const startCreateRoot = () => {
    inlineForm = null
    inlineError = ''
    creatingRootLink = false
    creatingRoot = true
    rootName = ''
    rootError = ''
    if (collapsed) onToggleSection()
  }

  const startCreateRootLink = () => {
    inlineForm = null
    inlineError = ''
    creatingRoot = false
    creatingRootLink = true
    rootName = canSaveActiveTab ? activeUrl : ''
    rootError = ''
    if (collapsed) onToggleSection()
  }

  const submitCreateRootLink = async (e: Event) => {
    e.preventDefault()
    const clean = rootName.trim()
    if (!clean || rootBusy) return
    rootBusy = true
    rootError = ''
    try {
      const res = await mutate({
        type: 'add-links',
        collectionId: null,
        links: [{ url: clean, title: clean === activeUrl ? activeTitle || undefined : undefined }]
      })
      if (res.ok) {
        creatingRootLink = false
        rootName = ''
        flashBanner(
          (res.addedCount ?? 0) > 0
            ? L('Bağlantı yer imlerine sabitlendi', 'Link pinned to bookmarks')
            : L('Bu bağlantı zaten sabitli', 'This link is already pinned')
        )
      } else {
        rootError = res.error
      }
    } catch {
      rootError = L('Bağlantı eklenemedi.', 'Could not add link.')
    } finally {
      rootBusy = false
    }
  }

  const submitCreateRoot = async (e: Event) => {
    e.preventDefault()
    const clean = rootName.trim()
    if (!clean || rootBusy) return
    rootBusy = true
    rootError = ''
    try {
      const res = await mutate({
        type: 'create-collection',
        name: clean,
        parentId: null,
        color: rootColor
      })
      if (res.ok) {
        creatingRoot = false
        rootName = ''
        if (res.collectionId) onEnsureExpanded(res.collectionId)
      } else {
        rootError = res.error
      }
    } catch {
      rootError = L('Oluşturulamadı.', 'Could not create folder.')
    } finally {
      rootBusy = false
    }
  }

  const startCreateSubfolder = (parentId: string) => {
    creatingRoot = false
    rootError = ''
    onEnsureExpanded(parentId)
    inlineForm = { mode: 'create-sub', targetId: parentId }
    inlineName = ''
    inlineError = ''
  }

  const startAddLink = (collectionId: string) => {
    creatingRoot = false
    rootError = ''
    onEnsureExpanded(collectionId)
    inlineForm = { mode: 'add-link', targetId: collectionId }
    inlineName = ''
    inlineError = ''
  }

  const startRename = (collection: SurfCollection) => {
    creatingRoot = false
    rootError = ''
    inlineForm = { mode: 'rename', targetId: collection.id }
    inlineName = collection.name
    inlineError = ''
  }

  const startRenameLink = (item: SurfCollectionItem) => {
    creatingRoot = false
    rootError = ''
    inlineForm = { mode: 'rename-link', targetId: item.id }
    inlineName = item.title
    inlineError = ''
  }

  const cancelInline = () => {
    inlineForm = null
    inlineName = ''
    inlineError = ''
  }

  const saveUrlToCollection = async (url: string, title: string, collectionId: string) => {
    if (inlineBusy) return
    if (!/^https?:\/\//i.test(url)) {
      flashBanner(
        L(
          'Yalnızca web sekmeleri yer imi klasörüne eklenebilir.',
          'Only web tabs can be added to a bookmark folder.'
        )
      )
      return
    }
    inlineBusy = true
    try {
      const targetName =
        collections.find((c) => c.id === collectionId)?.name ?? L('Klasör', 'Folder')
      const res = await mutate({
        type: 'add-links',
        collectionId,
        links: [{ url, title: title || undefined }]
      })
      if (res.ok) {
        onEnsureExpanded(collectionId)
        if ((res.addedCount ?? 0) > 0) {
          flashBanner(L(`${targetName} içine eklendi`, `Added to ${targetName}`))
        } else {
          flashBanner(L(`Zaten ${targetName} içinde`, `Already in ${targetName}`))
        }
      } else {
        flashBanner(res.error)
      }
    } catch {
      flashBanner(L('Bağlantı eklenemedi.', 'Could not add link.'))
    } finally {
      inlineBusy = false
    }
  }

  const handleSaveActiveTab = async (collectionId: string) => {
    if (!canSaveActiveTab) return
    await saveUrlToCollection(activeUrl, activeTitle, collectionId)
  }

  const handleDropTabData = async (
    payload: { tabId?: string; url?: string; title?: string; itemId?: string },
    collectionId: string
  ) => {
    if (payload.itemId) {
      const item = items.find((i) => i.id === payload.itemId)
      if (!item || item.collectionId === collectionId) return

      try {
        const res = await mutate({
          type: 'edit-link',
          itemId: item.id,
          collectionId
        })

        if (res.ok) {
          onEnsureExpanded(collectionId)
          flashBanner(L('Bağlantı taşındı.', 'Link moved.'))
        } else {
          flashBanner(res.error)
        }
      } catch {
        flashBanner(L('Bağlantı taşınamadı.', 'Could not move link.'))
      }
      return
    }

    let url = payload.url ?? ''
    let title = payload.title ?? ''
    if (!url && payload.tabId) {
      const resolved = resolveTabById?.(payload.tabId)
      if (resolved) {
        url = resolved.url
        title = resolved.title
      }
    }
    if (!url) return
    await saveUrlToCollection(url, title, collectionId)
  }

  const handleDeleteCollection = async (collectionId: string) => {
    const res = await mutate({ type: 'delete-collection', id: collectionId })
    if (!res.ok) {
      flashBanner(res.error)
    }
  }

  const handleRemoveLink = async (itemId: string) => {
    await mutate({ type: 'remove-link', itemId })
  }

  const handleMoveLinkToRoot = async (itemId: string) => {
    const res = await mutate({ type: 'edit-link', itemId, collectionId: null })
    if (res.ok) flashBanner(L('Bağlantı kök dizine taşındı.', 'Link moved to root.'))
    else flashBanner(res.error)
  }

  const submitInline = async (e: Event) => {
    e.preventDefault()
    if (!inlineForm || inlineBusy) return
    const clean = inlineName.trim()
    if (!clean) return
    inlineBusy = true
    inlineError = ''
    try {
      if (inlineForm.mode === 'create-sub') {
        const parent = collections.find((c) => c.id === inlineForm!.targetId)
        const res = await mutate({
          type: 'create-collection',
          name: clean,
          parentId: inlineForm.targetId,
          color: parent?.color ?? 'amber'
        })
        if (res.ok) {
          const parentId = inlineForm.targetId
          inlineForm = null
          inlineName = ''
          onEnsureExpanded(parentId)
        } else {
          inlineError = res.error
        }
      } else if (inlineForm.mode === 'add-link') {
        const collectionId = inlineForm.targetId
        const targetName =
          collections.find((c) => c.id === collectionId)?.name ?? L('Klasör', 'Folder')
        const res = await mutate({
          type: 'add-links',
          collectionId,
          links: [{ url: clean }]
        })
        if (res.ok) {
          inlineForm = null
          inlineName = ''
          onEnsureExpanded(collectionId)
          flashBanner(
            (res.addedCount ?? 0) > 0
              ? L(`${targetName} içine eklendi`, `Added to ${targetName}`)
              : L(`Zaten ${targetName} içinde`, `Already in ${targetName}`)
          )
        } else {
          inlineError = res.error
        }
      } else if (inlineForm.mode === 'rename-link') {
        const res = await mutate({
          type: 'edit-link',
          itemId: inlineForm.targetId,
          title: clean
        })
        if (res.ok) {
          inlineForm = null
          inlineName = ''
        } else {
          inlineError = res.error
        }
      } else {
        const res = await mutate({
          type: 'edit-collection',
          id: inlineForm.targetId,
          name: clean
        })
        if (res.ok) {
          inlineForm = null
          inlineName = ''
        } else {
          inlineError = res.error
        }
      }
    } catch {
      inlineError = L('İşlem tamamlanamadı.', 'Operation could not be completed.')
    } finally {
      inlineBusy = false
    }
  }
</script>

<section class="sidebar-collections" aria-label={L('Yer imi klasörleri', 'Bookmark folders')}>
  <header class="section-head">
    <button
      type="button"
      class="section-toggle"
      onclick={onToggleSection}
      aria-expanded={!collapsed}
    >
      <svg
        class="sec-icon"
        viewBox="0 0 24 24"
        width="16"
        height="16"
        fill="none"
        stroke="currentColor"
        stroke-width="1.8"
        stroke-linecap="round"
        stroke-linejoin="round"
        aria-hidden="true"
      >
        <path d="M12 3l8 4.5-8 4.5-8-4.5L12 3z" />
        <path d="M4 12l8 4.5 8-4.5" />
        <path d="M4 16.5L12 21l8-4.5" />
      </svg>
      <span class="sec-label">{L('Yer İmleri', 'Bookmarks')}</span>
    </button>
    <div class="sec-actions">
      <button
        type="button"
        class="sec-btn"
        data-sidebar-new-link
        title={L('Klasörsüz bağlantı sabitle', 'Pin uncategorized link')}
        aria-label={L('Klasörsüz bağlantı sabitle', 'Pin uncategorized link')}
        onclick={startCreateRootLink}
      >
        <svg
          width="13"
          height="13"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        >
          <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
          <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
        </svg>
      </button>
      <button
        type="button"
        class="sec-btn"
        data-sidebar-new-collection
        title={L('Yeni yer imi klasörü oluştur', 'Create new bookmark folder')}
        aria-label={L('Yeni yer imi klasörü oluştur', 'Create new bookmark folder')}
        onclick={startCreateRoot}
      >
        +
      </button>
    </div>
  </header>

  {#if !collapsed}
    {#if statusBanner}
      <p class="status-banner" role="status">{statusBanner}</p>
    {/if}

    {#if creatingRoot}
      <form class="create-card" onsubmit={submitCreateRoot}>
        <div class="create-row">
          <input
            type="text"
            use:focusOnMount
            bind:value={rootName}
            placeholder={L('Klasör adı…', 'Folder name…')}
            maxlength="80"
            aria-label={L('Yeni yer imi klasörü adı', 'New bookmark folder name')}
            onkeydown={(e) => {
              if (e.key === 'Escape') {
                creatingRoot = false
                rootError = ''
              }
            }}
          />
          <button type="submit" class="mini-ok" disabled={rootBusy || !rootName.trim()}>✓</button>
          <button
            type="button"
            class="mini-no"
            onclick={() => {
              creatingRoot = false
              rootError = ''
            }}
          >
            ×
          </button>
        </div>
        <div class="color-row" role="radiogroup" aria-label={L('Klasör rengi', 'Folder color')}>
          {#each COLORS as c (c.id)}
            <button
              type="button"
              class="swatch"
              class:picked={rootColor === c.id}
              style:background={c.hex}
              title={c.label}
              aria-label={c.label}
              onclick={() => (rootColor = c.id)}
            ></button>
          {/each}
        </div>
        {#if rootError}
          <p class="create-err" role="alert">{rootError}</p>
        {/if}
      </form>
    {/if}

    {#if creatingRootLink}
      <form class="create-card" onsubmit={submitCreateRootLink}>
        <div class="create-row">
          <input
            type="text"
            use:focusOnMount
            bind:value={rootName}
            placeholder={L('x.com veya https://…', 'x.com or https://…')}
            maxlength="1000"
            aria-label={L('Sabitlenecek web adresi', 'Web address to pin')}
            onkeydown={(e) => {
              if (e.key === 'Escape') {
                creatingRootLink = false
                rootError = ''
              }
            }}
          />
          <button type="submit" class="mini-ok" disabled={rootBusy || !rootName.trim()}>✓</button>
          <button
            type="button"
            class="mini-no"
            onclick={() => {
              creatingRootLink = false
              rootError = ''
            }}
          >
            ×
          </button>
        </div>
        {#if rootError}
          <p class="create-err" role="alert">{rootError}</p>
        {/if}
      </form>
    {/if}

    {#if !loaded}
      <p class="state-note">{L('Yükleniyor…', 'Loading…')}</p>
    {:else if tree.length === 0 && rootLinks.length === 0 && !creatingRoot && !creatingRootLink}
      <div class="empty-block">
        <p class="state-note">
          {searchFilter.trim()
            ? L('Eşleşen yer imi veya klasör yok.', 'No matching bookmarks or folders.')
            : L(
                'Doğrudan bağlantı sabitle veya klasör oluştur.',
                'Pin a link directly or create a folder.'
              )}
        </p>
        {#if !searchFilter.trim()}
          <div class="empty-actions">
            <button type="button" class="inline-cta" onclick={startCreateRootLink}>
              {L('+ Bağlantı', '+ Link')}
            </button>
            <button type="button" class="inline-cta" onclick={startCreateRoot}>
              {L('+ Klasör', '+ Folder')}
            </button>
          </div>
        {/if}
      </div>
    {:else}
      {#if rootLinks.length > 0}
        <div class="root-links-list" aria-label={L('Sabit bağlantılar', 'Pinned links')}>
          {#each rootLinks as item (item.id)}
            <div class="root-link-row" data-col-root-link-id={item.id}>
              <button
                type="button"
                class="root-link-btn"
                title={`${item.title}\n${item.url}`}
                onclick={(e) => onOpenLink(item, e.ctrlKey || e.metaKey || e.shiftKey)}
                onauxclick={(e) => {
                  if (e.button === 1) onOpenLink(item, true)
                }}
              >
                <span class="root-link-dot" aria-hidden="true"></span>
                <span class="root-link-title">{item.title}</span>
              </button>
              <button
                type="button"
                class="root-link-remove"
                title={L('Yer imini kaldır', 'Remove bookmark')}
                aria-label={L(`${item.title} yer imini kaldır`, `Remove ${item.title} bookmark`)}
                onclick={() => void handleRemoveLink(item.id)}
              >
                ×
              </button>
            </div>
          {/each}
        </div>
      {/if}
      <div class="tree-list">
        {#each tree as node (node.collection.id)}
          <SidebarCollectionsNode
            {node}
            expandedIds={effectiveExpandedIds}
            {activeUrl}
            {canSaveActiveTab}
            {onToggleExpand}
            {onOpenLink}
            {onOpenAllLinks}
            {onPinLink}
            onRemoveLink={handleRemoveLink}
            onMoveLinkToRoot={handleMoveLinkToRoot}
            onSaveActiveTab={handleSaveActiveTab}
            onDropTabData={handleDropTabData}
            onStartAddLink={startAddLink}
            onStartCreateSubfolder={startCreateSubfolder}
            onStartRename={startRename}
            onStartRenameLink={startRenameLink}
            onDeleteCollection={handleDeleteCollection}
            {inlineForm}
            {inlineName}
            {inlineError}
            {inlineBusy}
            onInlineNameChange={(v) => (inlineName = v)}
            onSubmitInline={submitInline}
            onCancelInline={cancelInline}
          />
        {/each}
      </div>
    {/if}
  {/if}
</section>

<style lang="scss">
  .sidebar-collections {
    display: flex;
    flex-direction: column;
    gap: 4px;
    padding: 2px 0 4px;
    app-region: no-drag;
  }

  .section-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    padding: 2px 4px 4px;
  }

  .section-toggle {
    flex: 1;
    min-width: 0;
    display: inline-flex;
    align-items: center;
    gap: 7px;
    border: none;
    background: transparent;
    padding: 2px 2px;
    color: light-dark(#1b1712, #f4efe5);
    font: inherit;
    font-size: 13.5px;
    font-weight: 650;
    letter-spacing: -0.01em;
    text-align: left;
    cursor: pointer;

    &:hover {
      opacity: 0.85;
    }
  }

  .sec-icon {
    color: light-dark(#4c453c, #c7bfb2);
    flex-shrink: 0;
  }

  .sec-actions {
    display: inline-flex;
    align-items: center;
    gap: 4px;
  }

  .sec-btn {
    width: 26px;
    height: 26px;
    border: 1px solid light-dark(rgba(27, 23, 18, 0.14), rgba(239, 228, 207, 0.16));
    border-radius: 8px;
    background: light-dark(rgba(255, 253, 248, 0.72), rgba(45, 41, 35, 0.55));
    color: light-dark(#3b352d, #e7dfd3);
    font-size: 16px;
    line-height: 1;
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    transition:
      background-color 110ms ease,
      border-color 110ms ease;

    &:hover {
      background: light-dark(#fffdf9, rgba(58, 53, 45, 0.85));
      border-color: light-dark(rgba(27, 23, 18, 0.28), rgba(239, 228, 207, 0.3));
      color: light-dark(#1b1712, #ffffff);
    }
  }

  .tree-list {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .create-card {
    display: flex;
    flex-direction: column;
    gap: 7px;
    padding: 8px 9px;
    border-radius: 10px;
    border: 1px solid light-dark(rgba(27, 23, 18, 0.15), rgba(255, 255, 255, 0.16));
    background: light-dark(rgba(255, 253, 248, 0.9), rgba(45, 41, 35, 0.8));
  }

  .create-row {
    display: flex;
    align-items: center;
    gap: 5px;

    input {
      flex: 1;
      min-width: 0;
      padding: 5px 8px;
      border-radius: 7px;
      border: 1px solid light-dark(rgba(27, 23, 18, 0.2), rgba(255, 255, 255, 0.2));
      background: light-dark(#fff, #1d1a16);
      color: light-dark(#1b1712, #f4efe5);
      font: inherit;
      font-size: 13px;
      outline: none;

      &:focus {
        border-color: light-dark(#e07a3f, #f09559);
      }
    }
  }

  .mini-ok,
  .mini-no {
    width: 26px;
    height: 26px;
    border-radius: 7px;
    border: 1px solid light-dark(rgba(27, 23, 18, 0.16), rgba(255, 255, 255, 0.16));
    background: light-dark(#fff, #26221c);
    color: light-dark(#1b1712, #f4efe5);
    font-size: 13px;
    cursor: pointer;
    flex-shrink: 0;
    display: inline-flex;
    align-items: center;
    justify-content: center;
  }

  .mini-ok {
    background: light-dark(#1b1712, #f4efe5);
    color: light-dark(#faf7f0, #1b1712);
    border-color: transparent;

    &:disabled {
      opacity: 0.45;
      cursor: default;
    }
  }

  .color-row {
    display: flex;
    align-items: center;
    gap: 7px;
  }

  .swatch {
    width: 15px;
    height: 15px;
    border-radius: 999px;
    border: 2px solid transparent;
    cursor: pointer;
    padding: 0;

    &.picked {
      box-shadow: 0 0 0 1.5px light-dark(#1b1712, #f4efe5);
    }
  }

  .create-err {
    margin: 0;
    font-size: 12px;
    color: light-dark(#9f2323, #f3a1a1);
  }

  .status-banner {
    margin: 0 4px 2px;
    padding: 5px 8px;
    border-radius: 8px;
    background: light-dark(rgba(224, 122, 63, 0.14), rgba(240, 149, 89, 0.18));
    color: light-dark(#7a3c16, #f4d6a8);
    font-size: 12px;
    font-weight: 560;
    line-height: 1.35;
  }

  .empty-block {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 6px;
    padding: 4px 8px;
  }

  .state-note {
    margin: 0;
    font-size: 12.5px;
    line-height: 1.4;
    color: light-dark(#766d60, #9d9486);
  }

  .inline-cta {
    padding: 5px 10px;
    border-radius: 8px;
    border: 1px solid light-dark(rgba(27, 23, 18, 0.16), rgba(255, 255, 255, 0.2));
    background: light-dark(#fffdf9, rgba(255, 255, 255, 0.08));
    color: light-dark(#1b1712, #f4efe5);
    font: inherit;
    font-size: 12.5px;
    font-weight: 560;
    cursor: pointer;

    &:hover {
      background: light-dark(#f2ece0, rgba(255, 255, 255, 0.14));
    }
  }

  .section-toggle {
    font-size: 12.5px;
    white-space: nowrap;
  }

  .sec-label {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .sec-actions {
    flex-shrink: 0;
  }

  .sec-btn:focus-visible,
  .section-toggle:focus-visible {
    outline: 2px solid currentColor;
    outline-offset: 1px;
  }

  .empty-actions {
    display: flex;
    gap: 6px;
  }

  .root-links-list {
    display: flex;
    flex-direction: column;
    gap: 1px;
    margin-bottom: 2px;
  }

  .root-link-row {
    display: flex;
    align-items: center;
    gap: 4px;
    min-height: 29px;
    padding: 0 4px;
    border-radius: 7px;

    &:hover {
      background: light-dark(rgba(27, 23, 18, 0.065), rgba(255, 255, 255, 0.08));

      .root-link-remove {
        opacity: 1;
      }
    }
  }

  .root-link-btn {
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: center;
    gap: 7px;
    border: none;
    background: transparent;
    color: light-dark(#1b1712, #f4efe5);
    font: inherit;
    font-size: 13px;
    padding: 4px 4px;
    text-align: left;
    cursor: pointer;
  }

  .root-link-dot {
    width: 6px;
    height: 6px;
    border-radius: 999px;
    background: light-dark(#c68a3f, #e4a85f);
    flex-shrink: 0;
  }

  .root-link-title {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .root-link-remove {
    width: 22px;
    height: 22px;
    border: none;
    border-radius: 6px;
    background: transparent;
    color: light-dark(#6d6253, #b5ab9c);
    opacity: 0;
    font-size: 14px;
    cursor: pointer;
    flex-shrink: 0;

    &:hover {
      background: light-dark(rgba(27, 23, 18, 0.1), rgba(255, 255, 255, 0.14));
      color: light-dark(#9f2323, #f3a1a1);
    }
  }
</style>
