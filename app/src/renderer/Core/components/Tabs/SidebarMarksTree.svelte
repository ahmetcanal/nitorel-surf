<svelte:options runes={true} />

<script lang="ts">
  import { onMount } from 'svelte'
  import { parseStringIntoBrowserLocation } from '@deta/utils'
  import type {
    NitorelMarksLibraryResult,
    NitorelSelectionSaveMarksResult
  } from '@deta/services/ipc'
  import SidebarMarksNode from './SidebarMarksNode.svelte'
  import {
    buildMarksSidebarTree,
    type MarksSidebarBookmark,
    type MarksSidebarCollection
  } from './sidebarFoldersState'

  type CoreMarksApi = {
    nitorelMarksLibrary?: (opts?: {
      collection?: string
      q?: string
      offset?: number
    }) => Promise<NitorelMarksLibraryResult>
    nitorelMarksCollectionCreate?: (input: {
      revision: number
      name: string
      parentId?: string | null
      color?: string
    }) => Promise<
      | { ok: true; revision: number }
      | { ok: false; reason: 'signed-out' | 'conflict' | 'failed'; detail?: string }
    >
    nitorelMarksCollectionEdit?: (input: {
      revision: number
      id: string
      name: string
      parentId?: string | null
      color?: string
    }) => Promise<
      | { ok: true; revision: number }
      | { ok: false; reason: 'signed-out' | 'conflict' | 'failed'; detail?: string }
    >
    nitorelMarksSaveToCollection?: (input: {
      url: string
      title?: string
      note?: string
      collectionId: string
    }) => Promise<NitorelSelectionSaveMarksResult>
    openURL?: (url: string, active: boolean) => void
  }

  const COLORS = [
    { id: 'amber', hex: '#c68a3f', label: 'Kehribar' },
    { id: 'teal', hex: '#4b8fa6', label: 'Turkuaz' },
    { id: 'violet', hex: '#846cb4', label: 'Mor' },
    { id: 'rose', hex: '#d07d88', label: 'Gül' }
  ] as const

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
    onOpenBookmark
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
    onOpenBookmark: (bookmark: MarksSidebarBookmark, newTab: boolean) => void
  } = $props()

  const api = () => window.api as unknown as CoreMarksApi

  let status = $state<'loading' | 'ready' | 'signed-out' | 'unavailable' | 'error'>('loading')
  let revision = $state(0)
  let collections = $state<MarksSidebarCollection[]>([])
  let items = $state<MarksSidebarBookmark[]>([])

  let creatingRoot = $state(false)
  let rootName = $state('')
  let rootColor = $state<'amber' | 'teal' | 'violet' | 'rose'>('amber')
  let rootError = $state('')
  let rootBusy = $state(false)

  let inlineForm = $state<{ mode: 'create-sub' | 'rename' | 'add-link'; targetId: string } | null>(
    null
  )
  let inlineName = $state('')
  let inlineError = $state('')
  let inlineBusy = $state(false)
  let statusBanner = $state('')
  let bannerTimer: ReturnType<typeof setTimeout> | null = null

  const canSaveActiveTab = $derived(/^https?:\/\//i.test(activeUrl))
  const normalizedFilter = $derived(searchFilter.trim().toLocaleLowerCase('tr'))

  const rawTree = $derived(buildMarksSidebarTree(collections, items))
  const filterTree = (
    nodes: ReturnType<typeof buildMarksSidebarTree>,
    q: string
  ): ReturnType<typeof buildMarksSidebarTree> => {
    if (!q) return nodes
    const out: ReturnType<typeof buildMarksSidebarTree> = []
    for (const n of nodes) {
      const nameHit = n.collection.name.toLocaleLowerCase('tr').includes(q)
      const matchingBookmarks = nameHit
        ? n.bookmarks
        : n.bookmarks.filter(
            (b) =>
              b.title.toLocaleLowerCase('tr').includes(q) ||
              b.url.toLocaleLowerCase('tr').includes(q)
          )
      const matchingChildren = filterTree(n.children, q)
      if (nameHit || matchingBookmarks.length > 0 || matchingChildren.length > 0) {
        out.push({
          ...n,
          bookmarks: matchingBookmarks,
          children: matchingChildren
        })
      }
    }
    return out
  }
  const tree = $derived(filterTree(rawTree, normalizedFilter))
  const effectiveExpandedIds = $derived(
    normalizedFilter ? new Set(collections.map((c) => c.id)) : expandedIds
  )

  const flashBanner = (msg: string) => {
    statusBanner = msg
    if (bannerTimer) clearTimeout(bannerTimer)
    bannerTimer = setTimeout(() => (statusBanner = ''), 3200)
  }

  export async function refresh() {
    const fetchLib = api().nitorelMarksLibrary
    if (!fetchLib) {
      status = 'unavailable'
      collections = []
      items = []
      return
    }
    if (status !== 'ready') status = 'loading'
    try {
      const res = await fetchLib({ collection: '*', offset: 0 })
      if (res.ok) {
        revision = res.revision
        collections = res.collections
        items = res.items
        status = 'ready'
      } else if (res.reason === 'signed-out') {
        status = 'signed-out'
        collections = []
        items = []
      } else if (res.reason === 'unavailable') {
        status = 'unavailable'
        collections = []
        items = []
      } else {
        status = 'error'
        collections = []
        items = []
      }
    } catch {
      status = 'error'
      collections = []
      items = []
    }
  }

  onMount(() => {
    void refresh()
    const onFocus = () => void refresh()
    window.addEventListener('focus', onFocus)
    return () => window.removeEventListener('focus', onFocus)
  })

  const startCreateRoot = () => {
    inlineForm = null
    inlineError = ''
    creatingRoot = true
    rootName = ''
    rootError = ''
    if (collapsed) onToggleSection()
  }

  const submitCreateRoot = async (e: Event) => {
    e.preventDefault()
    const clean = rootName.trim()
    if (!clean || rootBusy) return
    const createFn = api().nitorelMarksCollectionCreate
    if (!createFn) return
    rootBusy = true
    rootError = ''
    try {
      const res = await createFn({
        revision,
        name: clean,
        parentId: null,
        color: rootColor
      })
      if (res.ok) {
        creatingRoot = false
        rootName = ''
        await refresh()
      } else if (res.detail === 'duplicate_name') {
        rootError = 'Bu adda bir koleksiyon zaten var.'
      } else if (res.reason === 'signed-out') {
        status = 'signed-out'
        creatingRoot = false
      } else if (res.reason === 'conflict') {
        await refresh()
        rootError = 'Marks güncellendi, tekrar dene.'
      } else {
        rootError = 'Oluşturulamadı.'
      }
    } catch {
      rootError = 'Oluşturulamadı.'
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

  const saveUrlToCollection = async (url: string, title: string, collectionId: string) => {
    if (inlineBusy) return
    if (!/^https?:\/\//i.test(url)) {
      flashBanner('! Yalnızca web sayfaları koleksiyona sabitlenebilir')
      return
    }
    const saveFn = api().nitorelMarksSaveToCollection
    if (!saveFn) return
    inlineBusy = true
    try {
      const res = await saveFn({
        url,
        title: title || undefined,
        collectionId
      })
      if (res.ok) {
        onEnsureExpanded(collectionId)
        await refresh()
        flashBanner(
          res.targetKind === 'collection' && res.collectionName
            ? `✓ ${res.collectionName} koleksiyonuna sabitlendi`
            : '✓ Marks Gelen Kutusu’na kaydedildi'
        )
      } else if (res.reason === 'signed-out') {
        status = 'signed-out'
      } else {
        flashBanner('! Bağlantı kaydedilemedi')
      }
    } catch {
      flashBanner('! Bağlantı kaydedilemedi')
    } finally {
      inlineBusy = false
    }
  }

  const handleSaveActiveTabToCollection = async (collectionId: string) => {
    if (!canSaveActiveTab) return
    await saveUrlToCollection(activeUrl, activeTitle, collectionId)
  }

  const handleDropTabToCollection = async (tabId: string, collectionId: string) => {
    const resolved = resolveTabById?.(tabId)
    if (!resolved) return
    await saveUrlToCollection(resolved.url, resolved.title, collectionId)
  }

  const startRename = (collection: MarksSidebarCollection) => {
    creatingRoot = false
    rootError = ''
    inlineForm = { mode: 'rename', targetId: collection.id }
    inlineName = collection.name
    inlineError = ''
  }

  const cancelInline = () => {
    inlineForm = null
    inlineName = ''
    inlineError = ''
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
        const createFn = api().nitorelMarksCollectionCreate
        if (!createFn) return
        const parentCol = collections.find((c) => c.id === inlineForm!.targetId)
        const res = await createFn({
          revision,
          name: clean,
          parentId: inlineForm.targetId,
          color: parentCol?.color ?? 'amber'
        })
        if (res.ok) {
          const parentId = inlineForm.targetId
          inlineForm = null
          inlineName = ''
          onEnsureExpanded(parentId)
          await refresh()
        } else if (res.detail === 'duplicate_name') {
          inlineError = 'Bu klasörde aynı ad zaten var.'
        } else if (res.reason === 'conflict') {
          await refresh()
          inlineError = 'Marks güncellendi, tekrar dene.'
        } else {
          inlineError = 'Alt klasör oluşturulamadı.'
        }
      } else if (inlineForm.mode === 'add-link') {
        const saveFn = api().nitorelMarksSaveToCollection
        if (!saveFn) return
        const resolved = parseStringIntoBrowserLocation(clean)
        if (!resolved || !/^https?:\/\//i.test(resolved)) {
          inlineError = 'Geçerli bir bağlantı gir.'
          return
        }
        const collectionId = inlineForm.targetId
        const res = await saveFn({ url: resolved, collectionId })
        if (res.ok) {
          inlineForm = null
          inlineName = ''
          onEnsureExpanded(collectionId)
          await refresh()
          flashBanner(
            res.targetKind === 'collection' && res.collectionName
              ? `✓ ${res.collectionName} koleksiyonuna kaydedildi`
              : '✓ Marks Gelen Kutusu’na kaydedildi'
          )
        } else if (res.reason === 'signed-out') {
          status = 'signed-out'
          cancelInline()
        } else {
          inlineError = 'Bağlantı kaydedilemedi.'
        }
      } else {
        const editFn = api().nitorelMarksCollectionEdit
        if (!editFn) return
        const targetCol = collections.find((c) => c.id === inlineForm!.targetId)
        if (!targetCol) {
          cancelInline()
          return
        }
        const res = await editFn({
          revision,
          id: targetCol.id,
          name: clean,
          parentId: targetCol.parentId,
          color: targetCol.color ?? 'amber'
        })
        if (res.ok) {
          inlineForm = null
          inlineName = ''
          await refresh()
        } else if (res.detail === 'duplicate_name') {
          inlineError = 'Aynı seviyede bu ad zaten var.'
        } else if (res.reason === 'conflict') {
          await refresh()
          inlineError = 'Marks güncellendi, tekrar dene.'
        } else {
          inlineError = 'Ad değiştirilemedi.'
        }
      }
    } catch {
      inlineError = 'İşlem tamamlanamadı.'
    } finally {
      inlineBusy = false
    }
  }
</script>

<section class="sidebar-marks" aria-label="Marks koleksiyonları">
  <header class="section-head">
    <button
      type="button"
      class="section-toggle"
      onclick={onToggleSection}
      aria-expanded={!collapsed}
    >
      <span class="sec-chev" class:open={!collapsed} aria-hidden="true">▸</span>
      <span class="sec-label">KOLEKSİYONLAR</span>
    </button>
    <div class="sec-actions">
      <button
        type="button"
        class="sec-btn"
        title="Marks koleksiyonlarını yenile"
        aria-label="Marks koleksiyonlarını yenile"
        onclick={() => void refresh()}
      >
        ↻
      </button>
      <button
        type="button"
        class="sec-btn"
        data-sidebar-new-marks-col
        title="Yeni Marks koleksiyonu"
        aria-label="Yeni Marks koleksiyonu"
        onclick={startCreateRoot}
      >
        +
      </button>
    </div>
  </header>

  {#if !collapsed}
    {#if creatingRoot}
      <form class="root-create-form" onsubmit={submitCreateRoot}>
        <div class="root-input-row">
          <input
            type="text"
            bind:value={rootName}
            placeholder="Yeni koleksiyon…"
            maxlength="80"
            aria-label="Yeni Marks koleksiyon adı"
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
        <div class="color-row" role="radiogroup" aria-label="Koleksiyon rengi">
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
          <p class="sec-err" role="alert">{rootError}</p>
        {/if}
      </form>
    {/if}

    {#if statusBanner}
      <p class="sec-banner" role="status">{statusBanner}</p>
    {/if}

    {#if status === 'loading'}
      <p class="sec-note">Koleksiyonlar yükleniyor…</p>
    {:else if status === 'signed-out'}
      <div class="sec-state">
        <span>Marks oturumu kapalı.</span>
        <button
          type="button"
          class="sec-link"
          onclick={() => api().openURL?.('https://nitorel.com/profil', true)}
        >
          Giriş yap
        </button>
      </div>
    {:else if status === 'unavailable' || status === 'error'}
      <div class="sec-state">
        <span>Marks erişilemiyor.</span>
        <button type="button" class="sec-link" onclick={() => void refresh()}>Tekrar dene</button>
      </div>
    {:else if tree.length === 0}
      {#if normalizedFilter}
        <p class="sec-note">Eşleşen koleksiyon yok.</p>
      {:else}
        <div class="sec-state">
          <span>Henüz koleksiyon yok.</span>
          <button type="button" class="sec-link" onclick={startCreateRoot}>Oluştur</button>
        </div>
      {/if}
    {:else}
      <div class="marks-tree" role="tree" aria-label="Marks koleksiyon ağacı">
        {#each tree as node (node.collection.id)}
          <SidebarMarksNode
            {node}
            expandedIds={effectiveExpandedIds}
            {activeUrl}
            {canSaveActiveTab}
            {onToggleExpand}
            {onOpenBookmark}
            onSaveActiveTabToCollection={handleSaveActiveTabToCollection}
            onDropTabToCollection={handleDropTabToCollection}
            onStartAddLink={startAddLink}
            onStartCreateSubfolder={startCreateSubfolder}
            onStartRename={startRename}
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
  .sidebar-marks {
    display: flex;
    flex-direction: column;
    gap: 4px;
    padding: 0 2px 6px;
    app-region: no-drag;
  }

  .section-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 4px;
    padding: 2px 4px;
  }

  .section-toggle {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    border: none;
    background: transparent;
    padding: 2px 2px;
    cursor: pointer;
    color: light-dark(#6d6253, #a69c8e);
    font: inherit;

    &:hover {
      color: light-dark(#1b1712, #f4efe5);
    }
  }

  .sec-chev {
    font-size: 9px;
    display: inline-block;
    transition: transform 110ms ease;

    &.open {
      transform: rotate(90deg);
    }
  }

  .sec-label {
    font-size: 10.5px;
    font-weight: 700;
    letter-spacing: 0.08em;
  }

  .sec-actions {
    display: inline-flex;
    align-items: center;
    gap: 2px;
  }

  .sec-btn {
    width: 21px;
    height: 21px;
    border: none;
    border-radius: 6px;
    background: transparent;
    color: light-dark(#6d6253, #a69c8e);
    font: inherit;
    font-size: 13px;
    line-height: 1;
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    justify-content: center;

    &:hover {
      background: light-dark(rgba(27, 23, 18, 0.08), rgba(255, 255, 255, 0.1));
      color: light-dark(#1b1712, #ffffff);
    }
  }

  .root-create-form {
    display: flex;
    flex-direction: column;
    gap: 5px;
    padding: 6px;
    border-radius: 9px;
    border: 1px solid light-dark(rgba(27, 23, 18, 0.16), rgba(239, 228, 207, 0.18));
    background: light-dark(rgba(255, 253, 248, 0.85), rgba(38, 34, 28, 0.85));
  }

  .root-input-row {
    display: flex;
    align-items: center;
    gap: 4px;

    input {
      flex: 1;
      min-width: 0;
      padding: 4px 7px;
      border-radius: 6px;
      border: 1px solid light-dark(rgba(27, 23, 18, 0.25), rgba(239, 228, 207, 0.24));
      background: light-dark(#ffffff, #1e1a15);
      color: light-dark(#1b1712, #f4efe5);
      font: inherit;
      font-size: 12px;
      outline: none;
    }
  }

  .mini-ok,
  .mini-no {
    width: 22px;
    height: 22px;
    border-radius: 6px;
    border: 1px solid light-dark(rgba(27, 23, 18, 0.22), rgba(239, 228, 207, 0.22));
    font: inherit;
    font-size: 12px;
    cursor: pointer;
    flex-shrink: 0;
  }

  .mini-ok {
    background: light-dark(#1b1712, #f4efe5);
    color: light-dark(#fbf6ec, #1b1712);

    &:disabled {
      opacity: 0.45;
      cursor: default;
    }
  }

  .mini-no {
    background: transparent;
    color: light-dark(#5b544a, #c7bfb2);
  }

  .color-row {
    display: flex;
    align-items: center;
    gap: 6px;
    padding-left: 2px;
  }

  .swatch {
    width: 14px;
    height: 14px;
    border-radius: 50%;
    border: 1.5px solid transparent;
    cursor: pointer;
    padding: 0;

    &.picked {
      border-color: light-dark(#1b1712, #ffffff);
      transform: scale(1.1);
    }
  }

  .sec-err {
    margin: 0;
    font-size: 11px;
    font-weight: 600;
    color: light-dark(#9a4319, #efb27d);
  }

  .sec-banner {
    margin: 0;
    padding: 4px 8px;
    border-radius: 7px;
    background: light-dark(rgba(46, 92, 49, 0.1), rgba(154, 209, 156, 0.14));
    color: light-dark(#265028, #a9dba9);
    font-size: 11px;
    font-weight: 600;
  }

  .sec-note,
  .sec-state {
    margin: 0;
    padding: 4px 8px;
    font-size: 11.5px;
    color: light-dark(#766d60, #9b9182);
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
  }

  .sec-link {
    border: none;
    background: none;
    padding: 0;
    font: inherit;
    font-size: 11.5px;
    font-weight: 600;
    color: light-dark(#1b1712, #f4efe5);
    text-decoration: underline;
    text-underline-offset: 2px;
    cursor: pointer;
  }

  .marks-tree {
    display: flex;
    flex-direction: column;
    gap: 1px;
  }
</style>
