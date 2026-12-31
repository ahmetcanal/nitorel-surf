<svelte:options runes={true} />

<script lang="ts">
  import { onMount } from 'svelte'
  import { fromStore } from 'svelte/store'
  import { SvelteSet } from 'svelte/reactivity'
  import { useMessagePortClient } from '@deta/services/messagePort'
  import { appLanguage, pickLang } from '@deta/utils/i18n'
  import type {
    SurfCollection,
    SurfCollectionColor,
    SurfCollectionItem,
    SurfCollectionsMutation,
    SurfCollectionsMutationResult,
    SurfCollectionsSnapshot
  } from '@deta/services/ipc'
  import {
    buildSidebarCollectionsTree,
    filterSidebarCollectionsTree,
    getRootBookmarkItems,
    type SidebarCollectionTreeNode
  } from '../../Core/components/Tabs/sidebarCollectionsTree'

  type BookmarksApi = {
    openURL?: (url: string, active: boolean) => void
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

  const langState = fromStore(appLanguage)
  const L = (tr: string, en: string) => pickLang(tr, en, langState.current)

  const messagePort = useMessagePortClient()
  const api = () => window.api as unknown as BookmarksApi

  let loaded = $state(false)
  let collections = $state<SurfCollection[]>([])
  let items = $state<SurfCollectionItem[]>([])
  let query = $state('')
  let expandedIds = $state<Set<string>>(new Set())

  let formMode = $state<'none' | 'folder' | 'link'>('none')
  let formTitle = $state('')
  let formUrl = $state('')
  let formTargetFolder = $state<string>('')
  let formError = $state('')
  let formBusy = $state(false)

  const applySnapshot = (snapshot: SurfCollectionsSnapshot | null | undefined) => {
    if (!snapshot) return
    collections = Array.isArray(snapshot.collections) ? snapshot.collections : []
    items = Array.isArray(snapshot.items) ? snapshot.items : []
    loaded = true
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
        .catch(() => {
          loaded = true
        })
    } else {
      loaded = true
    }
    const unsub = api().onSurfCollectionsChanged?.((snap) => applySnapshot(snap))
    return () => unsub?.()
  })

  const rootLinks = $derived(getRootBookmarkItems(items, query))
  const rawTree = $derived(buildSidebarCollectionsTree(collections, items))
  const tree = $derived(filterSidebarCollectionsTree(rawTree, query))
  const effectiveExpanded = $derived(
    query.trim() ? new Set(collections.map((c) => c.id)) : expandedIds
  )

  const hostOf = (url: string) => {
    try {
      return new URL(url).hostname.replace(/^www\./, '')
    } catch {
      return ''
    }
  }

  const toggleFolder = (id: string) => {
    const next = new SvelteSet(expandedIds)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    expandedIds = next
  }

  const openLink = (item: SurfCollectionItem, e?: MouseEvent) => {
    const openNewTab = Boolean(e && (e.ctrlKey || e.metaKey || e.shiftKey || e.button === 1))
    if (openNewTab && api().openURL) {
      api().openURL!(item.url, true)
    } else {
      void messagePort.navigateURL.send({ url: item.url, target: 'active_tab' })
    }
  }

  const removeLink = async (itemId: string, e: MouseEvent) => {
    e.stopPropagation()
    await mutate({ type: 'remove-link', itemId })
  }

  const deleteFolder = async (folderId: string, e: MouseEvent) => {
    e.stopPropagation()
    await mutate({ type: 'delete-collection', id: folderId })
  }

  const openForm = (mode: 'folder' | 'link', folderId = '') => {
    formMode = mode
    formTitle = ''
    formUrl = ''
    formTargetFolder = folderId
    formError = ''
  }

  const submitForm = async (e: Event) => {
    e.preventDefault()
    if (formBusy) return
    formBusy = true
    formError = ''
    try {
      if (formMode === 'folder') {
        const clean = formTitle.trim()
        if (!clean) {
          formError = L('Klasör adı boş olamaz.', 'Folder name cannot be empty.')
          return
        }
        const res = await mutate({ type: 'create-collection', name: clean, parentId: null })
        if (res.ok) {
          formMode = 'none'
          if (res.collectionId) {
            const next = new SvelteSet(expandedIds)
            next.add(res.collectionId)
            expandedIds = next
          }
        } else {
          formError = res.error
        }
      } else if (formMode === 'link') {
        const cleanUrl = formUrl.trim()
        if (!cleanUrl) {
          formError = L('Web adresi girin.', 'Enter a web address.')
          return
        }
        const res = await mutate({
          type: 'add-links',
          collectionId: formTargetFolder || null,
          links: [{ url: cleanUrl, title: formTitle.trim() || undefined }]
        })
        if (res.ok) {
          formMode = 'none'
          if (formTargetFolder) {
            const next = new SvelteSet(expandedIds)
            next.add(formTargetFolder)
            expandedIds = next
          }
        } else {
          formError = res.error
        }
      }
    } finally {
      formBusy = false
    }
  }
</script>

{#snippet renderFolder(node: SidebarCollectionTreeNode)}
  {@const isOpen = effectiveExpanded.has(node.collection.id)}
  <div class="bm-folder" style:--depth={node.depth}>
    <div class="bm-folder-row">
      <button
        type="button"
        class="bm-folder-toggle"
        aria-expanded={isOpen}
        onclick={() => toggleFolder(node.collection.id)}
        title={node.collection.name}
      >
        <span class="bm-chev" class:open={isOpen} aria-hidden="true">▸</span>
        <svg
          width="14"
          height="14"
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
        <span class="bm-name">{node.collection.name}</span>
        {#if node.totalCount > 0}
          <span class="bm-count">{node.totalCount}</span>
        {/if}
      </button>
      <div class="bm-row-acts">
        <button
          type="button"
          class="bm-mini-btn"
          title={L('Bu klasöre bağlantı ekle', 'Add link to this folder')}
          aria-label={L(
            `${node.collection.name} klasörüne bağlantı ekle`,
            `Add link to ${node.collection.name} folder`
          )}
          onclick={(e) => {
            e.stopPropagation()
            openForm('link', node.collection.id)
          }}
        >
          +
        </button>
        <button
          type="button"
          class="bm-mini-btn danger"
          title={L('Klasörü sil', 'Delete folder')}
          aria-label={L(
            `${node.collection.name} klasörünü sil`,
            `Delete ${node.collection.name} folder`
          )}
          onclick={(e) => void deleteFolder(node.collection.id, e)}
        >
          ×
        </button>
      </div>
    </div>

    {#if isOpen}
      <div class="bm-children">
        {#each node.children as child (child.collection.id)}
          {@render renderFolder(child)}
        {/each}
        {#each node.items as item (item.id)}
          <div class="bm-link-row">
            <button
              type="button"
              class="bm-link-btn"
              title={`${item.title}\n${item.url}`}
              onclick={(e) => openLink(item, e)}
              onauxclick={(e) => {
                if (e.button === 1) openLink(item, e)
              }}
            >
              <span class="bm-dot" aria-hidden="true"></span>
              <span class="bm-link-title">{item.title}</span>
              {#if hostOf(item.url)}
                <span class="bm-host">{hostOf(item.url)}</span>
              {/if}
            </button>
            <button
              type="button"
              class="bm-mini-btn danger bm-link-remove"
              title={L('Yer imini kaldır', 'Remove bookmark')}
              aria-label={L(`${item.title} yer imini kaldır`, `Remove ${item.title} bookmark`)}
              onclick={(e) => void removeLink(item.id, e)}
            >
              ×
            </button>
          </div>
        {/each}
        {#if node.children.length === 0 && node.items.length === 0}
          <button
            type="button"
            class="bm-empty-add"
            onclick={() => openForm('link', node.collection.id)}
          >
            {L('+ Bağlantı ekle', '+ Add link')}
          </button>
        {/if}
      </div>
    {/if}
  </div>
{/snippet}

<div
  class="resource-bookmarks-panel"
  aria-label={L('Yer İmleri', 'Bookmarks')}
  data-resource-bookmarks-panel
>
  <header class="bm-head">
    <span class="bm-title">{L('Yer İmleri', 'Bookmarks')}</span>
    <div class="bm-head-acts">
      <button
        type="button"
        class="bm-head-btn"
        data-panel-add-link
        title={L('Klasörsüz bağlantı ekle', 'Add unfiled link')}
        aria-label={L('Bağlantı ekle', 'Add link')}
        onclick={() => openForm('link', '')}
      >
        + Link
      </button>
      <button
        type="button"
        class="bm-head-btn"
        data-panel-add-folder
        title={L('Yeni yer imi klasörü', 'New bookmark folder')}
        aria-label={L('Yeni klasör oluştur', 'Create new folder')}
        onclick={() => openForm('folder')}
      >
        {L('+ Klasör', '+ Folder')}
      </button>
    </div>
  </header>

  <div class="bm-search">
    <input
      type="search"
      bind:value={query}
      placeholder={L('Yer imlerinde ara…', 'Search bookmarks…')}
      aria-label={L('Yer imlerinde ara', 'Search bookmarks')}
      spellcheck="false"
    />
  </div>

  {#if formMode !== 'none'}
    <form class="bm-form" onsubmit={submitForm}>
      {#if formMode === 'link'}
        <input
          type="text"
          bind:value={formUrl}
          placeholder={L('x.com veya https://…', 'x.com or https://…')}
          aria-label={L('Web adresi', 'Web address')}
        />
        <input
          type="text"
          bind:value={formTitle}
          placeholder={L('Başlık (isteğe bağlı)', 'Title (optional)')}
          maxlength="200"
          aria-label={L('Başlık', 'Title')}
        />
        <select bind:value={formTargetFolder} aria-label={L('Klasör seç', 'Select folder')}>
          <option value="">{L('Klasörsüz (kök dizin)', 'Unfiled (root)')}</option>
          {#each collections as col (col.id)}
            <option value={col.id}>{col.name}</option>
          {/each}
        </select>
      {:else}
        <input
          type="text"
          bind:value={formTitle}
          placeholder={L('Klasör adı…', 'Folder name…')}
          maxlength="80"
          aria-label={L('Klasör adı', 'Folder name')}
        />
      {/if}
      {#if formError}
        <p class="bm-err" role="alert">{formError}</p>
      {/if}
      <div class="bm-form-acts">
        <button type="submit" class="bm-save" disabled={formBusy}>{L('Kaydet', 'Save')}</button>
        <button type="button" class="bm-cancel" onclick={() => (formMode = 'none')}>
          {L('İptal', 'Cancel')}
        </button>
      </div>
    </form>
  {/if}

  <div class="bm-scroll">
    {#if !loaded}
      <p class="bm-note">{L('Yer imleri yükleniyor…', 'Loading bookmarks…')}</p>
    {:else if rootLinks.length === 0 && tree.length === 0}
      <p class="bm-note">
        {query.trim()
          ? L('Eşleşen yer imi bulunamadı.', 'No matching bookmarks found.')
          : L(
              'Henüz yer imi yok. Klasörsüz bağlantı veya klasör ekleyebilirsin.',
              'No bookmarks yet. You can add an unfiled link or a folder.'
            )}
      </p>
    {:else}
      {#if rootLinks.length > 0}
        <div class="bm-section-label">{L('BAĞLANTILAR', 'LINKS')}</div>
        <div class="bm-root-links">
          {#each rootLinks as item (item.id)}
            <div class="bm-link-row">
              <button
                type="button"
                class="bm-link-btn"
                title={`${item.title}\n${item.url}`}
                onclick={(e) => openLink(item, e)}
                onauxclick={(e) => {
                  if (e.button === 1) openLink(item, e)
                }}
              >
                <span class="bm-dot" aria-hidden="true"></span>
                <span class="bm-link-title">{item.title}</span>
                {#if hostOf(item.url)}
                  <span class="bm-host">{hostOf(item.url)}</span>
                {/if}
              </button>
              <button
                type="button"
                class="bm-mini-btn danger bm-link-remove"
                title={L('Yer imini kaldır', 'Remove bookmark')}
                aria-label={L(`${item.title} yer imini kaldır`, `Remove ${item.title} bookmark`)}
                onclick={(e) => void removeLink(item.id, e)}
              >
                ×
              </button>
            </div>
          {/each}
        </div>
      {/if}

      {#if tree.length > 0}
        <div class="bm-section-label">{L('KLASÖRLER', 'FOLDERS')}</div>
        {#each tree as node (node.collection.id)}
          {@render renderFolder(node)}
        {/each}
      {/if}
    {/if}
  </div>
</div>

<style lang="scss">
  .resource-bookmarks-panel {
    display: flex;
    flex-direction: column;
    height: 100%;
    padding: 0 10px 12px;
    gap: 8px;
    color: light-dark(#1b1712, #f4efe5);
    font-size: 13px;
    overflow: hidden;
  }

  .bm-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    padding: 0 2px;
  }

  .bm-title {
    font-size: 13px;
    font-weight: 700;
    letter-spacing: -0.01em;
  }

  .bm-head-acts {
    display: inline-flex;
    align-items: center;
    gap: 4px;
  }

  .bm-head-btn {
    border: 1px solid light-dark(rgba(27, 23, 18, 0.14), rgba(239, 228, 207, 0.16));
    background: light-dark(rgba(255, 253, 248, 0.78), rgba(45, 41, 35, 0.65));
    color: inherit;
    font: inherit;
    font-size: 11px;
    font-weight: 600;
    border-radius: 7px;
    padding: 3px 7px;
    cursor: pointer;

    &:hover {
      background: light-dark(#fffdf9, rgba(64, 58, 49, 0.85));
    }
  }

  .bm-search input {
    width: 100%;
    box-sizing: border-box;
    border: 1px solid light-dark(rgba(27, 23, 18, 0.14), rgba(239, 228, 207, 0.16));
    background: light-dark(rgba(255, 253, 248, 0.82), rgba(34, 30, 24, 0.72));
    color: inherit;
    font: inherit;
    font-size: 12px;
    border-radius: 8px;
    padding: 6px 9px;
    outline: none;

    &:focus {
      border-color: light-dark(#c68a3f, #e4a85f);
    }
  }

  .bm-form {
    display: flex;
    flex-direction: column;
    gap: 5px;
    padding: 8px;
    border-radius: 9px;
    border: 1px solid light-dark(rgba(27, 23, 18, 0.15), rgba(239, 228, 207, 0.16));
    background: light-dark(rgba(255, 253, 248, 0.92), rgba(39, 35, 29, 0.9));

    input,
    select {
      width: 100%;
      box-sizing: border-box;
      border: 1px solid light-dark(rgba(27, 23, 18, 0.16), rgba(255, 255, 255, 0.18));
      background: light-dark(#fff, #1f1b16);
      color: inherit;
      font: inherit;
      font-size: 12px;
      border-radius: 6px;
      padding: 5px 7px;
      outline: none;
    }
  }

  .bm-form-acts {
    display: flex;
    gap: 5px;
  }

  .bm-save,
  .bm-cancel {
    flex: 1;
    border-radius: 6px;
    font: inherit;
    font-size: 11.5px;
    font-weight: 600;
    padding: 5px 8px;
    cursor: pointer;
  }

  .bm-save {
    border: none;
    background: light-dark(#1b1712, #f4efe5);
    color: light-dark(#faf7f0, #1b1712);
  }

  .bm-cancel {
    border: 1px solid light-dark(rgba(27, 23, 18, 0.16), rgba(255, 255, 255, 0.18));
    background: transparent;
    color: inherit;
  }

  .bm-err {
    margin: 0;
    font-size: 11px;
    color: light-dark(#9f2323, #f3a1a1);
  }

  .bm-scroll {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    gap: 3px;
  }

  .bm-section-label {
    font-size: 10px;
    font-weight: 700;
    letter-spacing: 0.06em;
    color: light-dark(#7b7266, #a39a8c);
    padding: 6px 4px 2px;
  }

  .bm-note {
    margin: 4px;
    font-size: 12px;
    line-height: 1.45;
    color: light-dark(#766d60, #9d9486);
  }

  .bm-root-links,
  .bm-children {
    display: flex;
    flex-direction: column;
    gap: 1px;
  }

  .bm-children {
    margin-left: 11px;
    padding-left: 8px;
    border-left: 1px solid light-dark(rgba(27, 23, 18, 0.1), rgba(239, 228, 207, 0.12));
  }

  .bm-folder-row,
  .bm-link-row {
    display: flex;
    align-items: center;
    gap: 3px;
    border-radius: 7px;

    &:hover {
      background: light-dark(rgba(27, 23, 18, 0.06), rgba(255, 255, 255, 0.075));

      .bm-row-acts,
      .bm-link-remove {
        opacity: 1;
      }

      .bm-host {
        display: none;
      }
    }
  }

  .bm-folder-toggle,
  .bm-link-btn {
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: center;
    gap: 6px;
    border: none;
    background: transparent;
    color: inherit;
    font: inherit;
    font-size: 12.5px;
    padding: 5px 6px;
    text-align: left;
    cursor: pointer;
  }

  .bm-chev {
    font-size: 10px;
    opacity: 0.7;
    transition: transform 110ms ease;

    &.open {
      transform: rotate(90deg);
    }
  }

  .bm-dot {
    width: 6px;
    height: 6px;
    border-radius: 999px;
    background: light-dark(#c68a3f, #e4a85f);
    flex-shrink: 0;
  }

  .bm-name,
  .bm-link-title {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .bm-name {
    font-weight: 560;
  }

  .bm-count {
    font-size: 10.5px;
    color: light-dark(#766d60, #a39a8c);
    margin-left: auto;
    padding: 0 5px;
    border-radius: 999px;
    background: light-dark(rgba(27, 23, 18, 0.065), rgba(255, 255, 255, 0.09));
  }

  .bm-host {
    margin-left: auto;
    font-size: 10.5px;
    color: light-dark(#81786b, #9c9384);
    max-width: 78px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .bm-row-acts,
  .bm-link-remove {
    display: inline-flex;
    align-items: center;
    opacity: 0;
    transition: opacity 100ms ease;
    padding-right: 3px;
  }

  .bm-mini-btn {
    width: 20px;
    height: 20px;
    border: none;
    border-radius: 5px;
    background: transparent;
    color: inherit;
    font-size: 13px;
    line-height: 1;
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    justify-content: center;

    &:hover {
      background: light-dark(rgba(27, 23, 18, 0.1), rgba(255, 255, 255, 0.14));
    }

    &.danger:hover {
      color: light-dark(#9f2323, #f3a1a1);
    }
  }

  .bm-empty-add {
    border: none;
    background: transparent;
    color: light-dark(#7a6f60, #a3998b);
    font: inherit;
    font-size: 11.5px;
    padding: 4px 6px;
    text-align: left;
    cursor: pointer;
    border-radius: 6px;

    &:hover {
      background: light-dark(rgba(27, 23, 18, 0.05), rgba(255, 255, 255, 0.07));
      color: inherit;
    }
  }
</style>
