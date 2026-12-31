<svelte:options runes={true} />

<script lang="ts">
  import { onMount } from 'svelte'
  import { fromStore } from 'svelte/store'
  import { ResourceLoader, SourceCard, SurfLoader } from '@deta/ui'
  import { ResourceTypes } from '@deta/types'
  import { SearchResourceTags } from '@deta/utils'
  import { appLanguage, pickLang } from '@deta/utils/i18n'
  import { useResourceManager, type Resource } from '@deta/services/resources'
  import { useMessagePortClient } from '@deta/services/messagePort'
  import { promptForFilesAndTurnIntoResources } from '@deta/services'
  import type {
    SurfCollection,
    SurfCollectionColor,
    SurfCollectionItem,
    SurfCollectionsMutation,
    SurfCollectionsMutationResult,
    SurfCollectionsSnapshot
  } from '@deta/services/ipc'
  import { handleResourceClick } from '../handlers/notebookOpenHandlers'
  import BookCoverEditor from './BookCoverEditor.svelte'
  import DumpListPicker from './DumpListPicker.svelte'
  import PinnedDumpList from './PinnedDumpList.svelte'
  import {
    formatSourceHost,
    loadWorkspaceState,
    recordWorkedSource,
    DEFAULT_COVER,
    FOLDER_TAB,
    MAX_PINNED_DUMPS,
    pinDump,
    pinnedDumpKey,
    pinnedDumpTitle,
    renamePinnedDump,
    resolveCover,
    resolveCoverPalette,
    resolveDeskTab,
    saveWorkspaceState,
    unpinDump,
    type BookCover,
    type ResearchDeskWorkspaceState,
    type WorkedSource
  } from './researchDeskState'

  let {
    onFocusCapture: _onFocusCapture,
    showMedia = true
  }: {
    onFocusCapture?: () => void
    showMedia?: boolean
  } = $props()
  void _onFocusCapture

  const langState = fromStore(appLanguage)
  const L = (tr: string, en: string) => pickLang(tr, en, langState.current)

  const COLORS = $derived<{ id: SurfCollectionColor; hex: string; label: string }[]>([
    { id: 'amber', hex: '#c68a3f', label: L('Kehribar', 'Amber') },
    { id: 'teal', hex: '#4b8fa6', label: L('Turkuaz', 'Teal') },
    { id: 'violet', hex: '#846cb4', label: L('Mor', 'Violet') },
    { id: 'rose', hex: '#d07d88', label: L('Gül', 'Rose') },
    { id: 'ink', hex: '#4c463e', label: L('Mürekkep', 'Ink') }
  ])

  const resourceManager = useResourceManager()
  const messagePort = useMessagePortClient()

  const api = () =>
    window.api as unknown as {
      openURL: (url: string, active: boolean) => void
      surfCollectionsGet?: () => Promise<SurfCollectionsSnapshot>
      surfCollectionsMutate?: (
        input: SurfCollectionsMutation
      ) => Promise<SurfCollectionsMutationResult>
      onSurfCollectionsChanged?: (cb: (snapshot: SurfCollectionsSnapshot) => void) => () => void
    }

  let loaded = $state(false)
  let collections = $state<SurfCollection[]>([])
  let items = $state<SurfCollectionItem[]>([])
  let searchQuery = $state('')
  let mediaExpanded = $state(false)

  let creatingCollection = $state(false)
  let newCollectionName = $state('')
  let newCollectionColor = $state<SurfCollectionColor>('amber')
  let createBusy = $state(false)
  let createError = $state('')
  let createInputEl = $state<HTMLInputElement>()

  let customizing = $state(false)
  let addingLink = $state(false)
  let addingRootLink = $state(false)
  let rootLinkUrl = $state('')
  let rootLinkTitle = $state('')
  let rootLinkError = $state('')
  let rootLinkBusy = $state(false)
  let linkUrl = $state('')
  let linkTitle = $state('')
  let linkBusy = $state(false)
  let linkError = $state('')
  let linkFeedback = $state('')
  let linkUrlInputEl = $state<HTMLInputElement>()

  let workspace = $state<ResearchDeskWorkspaceState>(loadWorkspaceState(globalThis.localStorage))

  const persistWorkspace = (next: ResearchDeskWorkspaceState) => {
    workspace = next
    saveWorkspaceState(next, globalThis.localStorage)
  }

  /* The desk panel: a tab per pinned Dump list and one for the open folder. */
  let picking = $state(false)
  let openCounts = $state<Record<string, number | null>>({})
  let tabsEl = $state<HTMLElement>()

  const pins = $derived(workspace.pinnedDumpLists)
  const activeTab = $derived(resolveDeskTab(workspace))
  const tabKeys = $derived([...pins.map(pinnedDumpKey), FOLDER_TAB])

  const openTab = (deskTab: string) => {
    picking = false
    persistWorkspace({ ...workspace, deskTab })
  }

  /** Opens a folder in the panel, or its resting state for null. */
  const showFolder = (selectedCollectionId: string | null) => {
    picking = false
    persistWorkspace({ ...workspace, selectedCollectionId, deskTab: FOLDER_TAB })
  }

  const onTabKeydown = (e: KeyboardEvent, index: number) => {
    const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0
    if (step === 0) return
    e.preventDefault()
    const next = (index + step + tabKeys.length) % tabKeys.length
    openTab(tabKeys[next])
    tabsEl?.querySelectorAll<HTMLElement>('[role="tab"]')[next]?.focus()
  }

  const applySnapshot = (snapshot: SurfCollectionsSnapshot | null | undefined) => {
    if (!snapshot) return
    collections = Array.isArray(snapshot.collections) ? snapshot.collections : []
    items = Array.isArray(snapshot.items) ? snapshot.items : []
    loaded = true
    if (
      workspace.selectedCollectionId &&
      !collections.some((c) => c.id === workspace.selectedCollectionId)
    ) {
      persistWorkspace({ ...workspace, selectedCollectionId: collections[0]?.id ?? null })
    }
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
    const onStorage = (e: StorageEvent) => {
      if (e.key === 'nitorel-research-desk-v1') {
        workspace = loadWorkspaceState(globalThis.localStorage)
      }
    }
    window.addEventListener('storage', onStorage)
    return () => {
      unsub?.()
      window.removeEventListener('storage', onStorage)
    }
  })

  const normalizedQuery = $derived(searchQuery.trim().toLocaleLowerCase('tr'))

  const rootLinks = $derived.by(() => {
    const list = items.filter((it) => !it.collectionId)
    if (!normalizedQuery) return list
    return list.filter(
      (item) =>
        item.title.toLocaleLowerCase('tr').includes(normalizedQuery) ||
        item.url.toLocaleLowerCase('tr').includes(normalizedQuery)
    )
  })

  const itemsByCollection = $derived.by(() => {
    const map = new Map<string, SurfCollectionItem[]>()
    for (const item of items) {
      if (!item.collectionId) continue
      const list = map.get(item.collectionId)
      if (list) list.push(item)
      else map.set(item.collectionId, [item])
    }
    return map
  })

  const countItemsRecursive = (collectionId: string): number => {
    const visited = new Set<string>()
    const stack = [collectionId]
    let total = 0
    while (stack.length > 0) {
      const current = stack.pop()!
      if (visited.has(current)) continue
      visited.add(current)
      total += itemsByCollection.get(current)?.length ?? 0
      for (const child of collections) {
        if (child.parentId === current) stack.push(child.id)
      }
    }
    return total
  }

  const collectItemsRecursive = (collectionId: string): SurfCollectionItem[] => {
    const visited = new Set<string>()
    const result: SurfCollectionItem[] = []
    const walk = (id: string) => {
      if (visited.has(id)) return
      visited.add(id)
      const direct = itemsByCollection.get(id) ?? []
      result.push(...direct)
      for (const child of collections) {
        if (child.parentId === id) walk(child.id)
      }
    }
    walk(collectionId)
    return result
  }

  const filteredCollections = $derived.by(() => {
    if (!normalizedQuery) return collections
    return collections.filter((col) => {
      if (col.name.toLocaleLowerCase('tr').includes(normalizedQuery)) return true
      const colItems = itemsByCollection.get(col.id) ?? []
      return colItems.some(
        (item) =>
          item.title.toLocaleLowerCase('tr').includes(normalizedQuery) ||
          item.url.toLocaleLowerCase('tr').includes(normalizedQuery)
      )
    })
  })

  const selectedCollection = $derived(
    workspace.selectedCollectionId
      ? (collections.find((c) => c.id === workspace.selectedCollectionId) ?? null)
      : null
  )

  const selectedSubfolders = $derived(
    selectedCollection ? collections.filter((c) => c.parentId === selectedCollection.id) : []
  )

  const selectedParent = $derived(
    selectedCollection?.parentId
      ? (collections.find((c) => c.id === selectedCollection.parentId) ?? null)
      : null
  )

  const selectedDirectItems = $derived.by(() => {
    if (!selectedCollection) return [] as SurfCollectionItem[]
    const list = itemsByCollection.get(selectedCollection.id) ?? []
    if (!normalizedQuery) return list
    if (selectedCollection.name.toLocaleLowerCase('tr').includes(normalizedQuery)) return list
    return list.filter(
      (item) =>
        item.title.toLocaleLowerCase('tr').includes(normalizedQuery) ||
        item.url.toLocaleLowerCase('tr').includes(normalizedQuery)
    )
  })

  const selectedAllItems = $derived(
    selectedCollection ? collectItemsRecursive(selectedCollection.id) : []
  )

  const resolveLastLink = (collectionId: string): SurfCollectionItem | null => {
    const colItems = collectItemsRecursive(collectionId)
    if (colItems.length === 0) return null
    const lastWorked = workspace.lastOpenedByCollection?.[collectionId]
    if (lastWorked) {
      const match = colItems.find((it) => it.url === lastWorked.url)
      if (match) return match
    }
    return colItems[0]
  }

  const selectCollection = (collectionId: string) => {
    addingLink = false
    linkError = ''
    linkFeedback = ''
    // The open booklet closes on a second click, but only while it is the one on show.
    const onShow = activeTab === FOLDER_TAB && !picking
    showFolder(onShow && workspace.selectedCollectionId === collectionId ? null : collectionId)
  }

  const clearSelection = () => {
    customizing = false
    addingLink = false
    linkError = ''
    linkFeedback = ''
    showFolder(null)
  }

  const openSingleLink = (
    source: { url: string; title: string; collectionId: string | null; itemId?: string },
    e?: MouseEvent
  ) => {
    const worked: WorkedSource = {
      collectionId: source.collectionId,
      bookmarkId: source.itemId,
      url: source.url,
      title: source.title,
      openedAt: Date.now(),
      location: null
    }
    persistWorkspace(recordWorkedSource(workspace, worked))

    const openInNewTab = Boolean(e && (e.ctrlKey || e.metaKey || e.shiftKey || e.button === 1))
    if (openInNewTab) {
      api().openURL(source.url, true)
    } else {
      void messagePort.navigateURL.send({ url: source.url, target: 'active_tab' })
    }
  }

  const openAllLinksInCollection = (list: SurfCollectionItem[]) => {
    if (list.length === 0) return
    const [first, ...rest] = list
    for (const extra of rest) {
      api().openURL(extra.url, false)
    }
    openSingleLink({
      url: first.url,
      title: first.title,
      collectionId: first.collectionId,
      itemId: first.id
    })
  }

  const openBookmarkRibbon = (collection: SurfCollection, e: MouseEvent) => {
    e.stopPropagation()
    const last = resolveLastLink(collection.id)
    if (last) {
      openSingleLink(
        {
          url: last.url,
          title: last.title,
          collectionId: collection.id,
          itemId: last.id
        },
        e
      )
    } else {
      showFolder(collection.id)
    }
  }

  const onCoverKeydown = (e: KeyboardEvent, index: number) => {
    const list = filteredCollections
    if (!list.length) return
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
      e.preventDefault()
      const next = list[(index + 1) % list.length]
      showFolder(next.id)
      const btn = document.querySelector<HTMLButtonElement>(
        `[data-desk-cover-id="${CSS.escape(next.id)}"]`
      )
      btn?.focus()
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
      e.preventDefault()
      const prev = list[(index - 1 + list.length) % list.length]
      showFolder(prev.id)
      const btn = document.querySelector<HTMLButtonElement>(
        `[data-desk-cover-id="${CSS.escape(prev.id)}"]`
      )
      btn?.focus()
    }
  }

  const setCover = (collectionId: string, cover: BookCover) => {
    const covers = { ...workspace.covers }
    if (cover.icon === DEFAULT_COVER.icon && cover.pattern === DEFAULT_COVER.pattern) {
      delete covers[collectionId]
    } else {
      covers[collectionId] = cover
    }
    persistWorkspace({ ...workspace, covers })
  }

  /** Returns what went wrong, or null once saved. */
  const editCollection = async (
    id: string,
    change: { name?: string; color?: SurfCollectionColor }
  ): Promise<string | null> => {
    try {
      const res = await mutate({ type: 'edit-collection', id, ...change })
      return res.ok ? null : res.error
    } catch {
      return L('Klasör güncellenemedi.', 'Could not update folder.')
    }
  }

  const startCreateCollection = () => {
    creatingCollection = true
    createError = ''
    newCollectionName = ''
    queueMicrotask(() => createInputEl?.focus())
  }

  const submitCreateCollection = async (e: Event) => {
    e.preventDefault()
    const clean = newCollectionName.trim()
    if (!clean || createBusy) return
    createBusy = true
    createError = ''
    try {
      const res = await mutate({
        type: 'create-collection',
        name: clean,
        parentId: null,
        color: newCollectionColor
      })
      if (res.ok) {
        creatingCollection = false
        newCollectionName = ''
        if (res.collectionId) {
          showFolder(res.collectionId)
        }
      } else {
        createError = res.error
      }
    } catch {
      createError = L('Yer imi klasörü oluşturulamadı.', 'Could not create bookmark folder.')
    } finally {
      createBusy = false
    }
  }

  const submitAddRootLink = async (e: Event) => {
    e.preventDefault()
    if (rootLinkBusy) return
    const raw = rootLinkUrl.trim()
    if (!raw) return
    rootLinkBusy = true
    rootLinkError = ''
    try {
      const res = await mutate({
        type: 'add-links',
        collectionId: null,
        links: [{ url: raw, title: rootLinkTitle.trim() || undefined }]
      })
      if (res.ok) {
        rootLinkUrl = ''
        rootLinkTitle = ''
        addingRootLink = false
      } else {
        rootLinkError = res.error
      }
    } catch {
      rootLinkError = L('Bağlantı eklenemedi.', 'Could not add link.')
    } finally {
      rootLinkBusy = false
    }
  }

  const startAddLink = () => {
    addingLink = true
    linkError = ''
    linkFeedback = ''
    queueMicrotask(() => linkUrlInputEl?.focus())
  }

  const submitAddLink = async (e: Event) => {
    e.preventDefault()
    if (!selectedCollection || linkBusy) return
    const raw = linkUrl.trim()
    if (!raw) return
    linkBusy = true
    linkError = ''
    linkFeedback = ''
    try {
      const res = await mutate({
        type: 'add-links',
        collectionId: selectedCollection.id,
        links: [{ url: raw, title: linkTitle.trim() || undefined }]
      })
      if (res.ok) {
        linkUrl = ''
        linkTitle = ''
        addingLink = false
        linkFeedback =
          (res.addedCount ?? 0) > 0
            ? L(
                `${selectedCollection.name} klasörüne eklendi.`,
                `Added to ${selectedCollection.name}.`
              )
            : L('Bu yer imi klasörde zaten var.', 'This bookmark is already in the folder.')
      } else {
        linkError = res.error
      }
    } catch {
      linkError = L('Yer imi eklenemedi.', 'Could not add bookmark.')
    } finally {
      linkBusy = false
    }
  }

  const handleRemoveLink = async (itemId: string) => {
    await mutate({ type: 'remove-link', itemId })
  }

  const handleDeleteOpenCollection = async () => {
    if (!selectedCollection) return
    await mutate({ type: 'delete-collection', id: selectedCollection.id })
  }

  const handleUploadFiles = async () => {
    await promptForFilesAndTurnIntoResources(resourceManager)
  }
</script>

<section
  class="desk-workspace"
  aria-label={L('Yer İmlerin ve yer imi klasörleri', 'Your Bookmarks and bookmark folders')}
>
  <div class="desk-left">
    <div class="library-top">
      <h2 class="library-heading">{L('Yer İmlerin', 'Your Bookmarks')}</h2>
      <div class="library-search">
        <input
          type="search"
          bind:value={searchQuery}
          placeholder={L('Yer imlerinde ara…', 'Search bookmarks…')}
          aria-label={L('Yer imlerinde ara', 'Search bookmarks')}
          spellcheck="false"
        />
        {#if searchQuery}
          <button
            type="button"
            class="clear-search"
            aria-label={L('Aramayı temizle', 'Clear search')}
            onclick={() => (searchQuery = '')}
          >
            ×
          </button>
        {/if}
      </div>
    </div>

    <div class="section-row">
      <span class="section-label">{L('SABİT BAĞLANTILAR', 'PINNED LINKS')}</span>
      <button
        type="button"
        class="icon-action"
        data-desk-new-root-link
        title={L('Klasörsüz bağlantı ekle', 'Add unfiled link')}
        aria-label={L('Klasörsüz bağlantı ekle', 'Add unfiled link')}
        onclick={() => {
          addingRootLink = !addingRootLink
          rootLinkError = ''
        }}
      >
        +
      </button>
    </div>

    {#if addingRootLink}
      <form class="create-form" onsubmit={submitAddRootLink}>
        <input
          type="text"
          bind:value={rootLinkUrl}
          placeholder={L('x.com veya https://…', 'x.com or https://…')}
          aria-label={L('Bağlantı adresi', 'Link URL')}
          onkeydown={(e) => {
            if (e.key === 'Escape') {
              addingRootLink = false
              rootLinkError = ''
            }
          }}
        />
        <input
          type="text"
          bind:value={rootLinkTitle}
          placeholder={L('Başlık (isteğe bağlı)', 'Title (optional)')}
          maxlength="200"
          aria-label={L('Bağlantı başlığı', 'Link title')}
        />
        <button type="submit" class="primary-sm" disabled={rootLinkBusy || !rootLinkUrl.trim()}>
          {rootLinkBusy ? '…' : L('Ekle', 'Add')}
        </button>
        <button
          type="button"
          class="ghost-sm"
          onclick={() => {
            addingRootLink = false
            rootLinkError = ''
          }}
        >
          {L('Vazgeç', 'Cancel')}
        </button>
        {#if rootLinkError}
          <p class="form-error" role="alert">{rootLinkError}</p>
        {/if}
      </form>
    {/if}

    {#if rootLinks.length > 0}
      <div class="root-chips" role="list" aria-label={L('Sabit bağlantılar', 'Pinned links')}>
        {#each rootLinks as item (item.id)}
          <div class="root-chip" role="listitem">
            <button
              type="button"
              class="root-chip-open"
              title={`${item.title}\n${item.url}`}
              onclick={(e) =>
                openSingleLink(
                  { url: item.url, title: item.title, collectionId: null, itemId: item.id },
                  e
                )}
            >
              <span class="root-chip-dot" aria-hidden="true"></span>
              <span class="root-chip-label">{item.title}</span>
            </button>
            <button
              type="button"
              class="root-chip-del"
              title={L('Bağlantıyı kaldır', 'Remove link')}
              aria-label={L(`${item.title} bağlantısını kaldır`, `Remove ${item.title} link`)}
              onclick={() => void handleRemoveLink(item.id)}
            >
              ×
            </button>
          </div>
        {/each}
      </div>
    {/if}

    <div class="section-row">
      <span class="section-label">{L('YER İMİ KLASÖRLERİ', 'BOOKMARK FOLDERS')}</span>
      <button
        type="button"
        class="icon-action"
        data-desk-new-collection
        title={L('Yeni yer imi klasörü oluştur', 'Create new bookmark folder')}
        aria-label={L('Yeni yer imi klasörü oluştur', 'Create new bookmark folder')}
        onclick={startCreateCollection}
      >
        +
      </button>
    </div>

    {#if creatingCollection}
      <form class="create-form" onsubmit={submitCreateCollection}>
        <input
          bind:this={createInputEl}
          type="text"
          bind:value={newCollectionName}
          placeholder={L('Yeni klasör adı…', 'New folder name…')}
          maxlength="80"
          aria-label={L('Yeni yer imi klasörü adı', 'New bookmark folder name')}
          onkeydown={(e) => {
            if (e.key === 'Escape') {
              creatingCollection = false
              createError = ''
            }
          }}
        />
        <button type="submit" class="primary-sm" disabled={createBusy || !newCollectionName.trim()}>
          {createBusy ? '…' : L('Ekle', 'Add')}
        </button>
        <button
          type="button"
          class="ghost-sm"
          onclick={() => {
            creatingCollection = false
            createError = ''
          }}
        >
          {L('Vazgeç', 'Cancel')}
        </button>
        <div class="swatch-row" role="radiogroup" aria-label={L('Kapak rengi', 'Cover color')}>
          {#each COLORS as c (c.id)}
            <button
              type="button"
              class="swatch"
              class:picked={newCollectionColor === c.id}
              style:background={c.hex}
              title={c.label}
              aria-label={c.label}
              onclick={() => (newCollectionColor = c.id)}
            ></button>
          {/each}
        </div>
        {#if createError}
          <p class="form-error" role="alert">{createError}</p>
        {/if}
      </form>
    {/if}

    {#if !loaded}
      <div class="shelf-state" role="status">
        <p>{L('Yer imleri hazırlanıyor…', 'Loading bookmarks…')}</p>
      </div>
    {:else if collections.length === 0}
      <div class="shelf-state">
        <p>
          {L(
            'Sık kullandığın siteleri ve yer imlerini klasörlerde topla.',
            'Organize your favorite sites and bookmarks in folders.'
          )}
        </p>
        <button type="button" class="state-btn" onclick={startCreateCollection}>
          {L('+ İlk klasörü oluştur', '+ Create first folder')}
        </button>
      </div>
    {:else if filteredCollections.length === 0}
      <div class="shelf-state">
        <p>
          {L(
            `“${searchQuery}” için yer imi klasörü bulunamadı.`,
            `No bookmark folders found for “${searchQuery}”.`
          )}
        </p>
      </div>
    {:else}
      <div
        class="notebook-shelf"
        role="list"
        aria-label={L('Yerel yer imi klasörleri', 'Local bookmark folders')}
      >
        {#each filteredCollections as collection, idx (collection.id)}
          {@const isSelected = workspace.selectedCollectionId === collection.id}
          {@const palette = resolveCoverPalette(collection.color, idx)}
          {@const count = countItemsRecursive(collection.id)}
          {@const lastLink = resolveLastLink(collection.id)}
          {@const cover = resolveCover(workspace, collection.id)}
          <div class="book-slot" class:selected={isSelected} role="listitem">
            <button
              type="button"
              class="book-cover"
              class:selected={isSelected}
              data-pattern={cover.pattern}
              data-desk-cover-id={collection.id}
              aria-pressed={isSelected}
              style:--book-bg={palette.bg}
              style:--book-spine={palette.spine}
              style:--book-text={palette.text}
              onclick={() => selectCollection(collection.id)}
              onkeydown={(e) => onCoverKeydown(e, idx)}
            >
              <span class="book-spine" aria-hidden="true"></span>
              <span class="book-title">{collection.name}</span>
              {#if cover.icon}<span class="book-icon" aria-hidden="true">{cover.icon}</span>{/if}
              <span class="book-meta">
                {count > 0
                  ? L(`${count} yer imi`, `${count} ${count === 1 ? 'bookmark' : 'bookmarks'}`)
                  : L('Boş', 'Empty')}
              </span>
            </button>

            {#if isSelected || lastLink}
              <button
                type="button"
                class="book-ribbon"
                class:visible={isSelected}
                style:--ribbon-color={palette.ribbon}
                title={lastLink
                  ? L(
                      `Son yer imini aç: ${lastLink.title}`,
                      `Open last bookmark: ${lastLink.title}`
                    )
                  : L(`${collection.name} klasörünü seç`, `Select ${collection.name} folder`)}
                aria-label={lastLink
                  ? L(
                      `${collection.name}, son yer imini aç: ${lastLink.title}`,
                      `${collection.name}, open last bookmark: ${lastLink.title}`
                    )
                  : L(`${collection.name} klasörünü seç`, `Select ${collection.name} folder`)}
                onclick={(e) => openBookmarkRibbon(collection, e)}
              >
                <svg viewBox="0 0 16 24" aria-hidden="true">
                  <path d="M1 0h14v23l-7-5.2L1 23V0z" fill="currentColor" />
                </svg>
              </button>
            {/if}
          </div>
        {/each}
      </div>
    {/if}

    {#if showMedia}
      <div class="media-block">
        <div class="section-row">
          <button
            type="button"
            class="media-toggle"
            aria-expanded={mediaExpanded || searchQuery.length > 0}
            onclick={() => (mediaExpanded = !mediaExpanded)}
          >
            <span class="section-label">{L('KAYITLI DOSYALAR', 'SAVED FILES')}</span>
            <span class="media-chevron" aria-hidden="true">
              {mediaExpanded || searchQuery.length > 0 ? '▾' : '▸'}
            </span>
          </button>
          <button
            type="button"
            class="icon-action"
            title={L('Yerel dosya içe aktar', 'Import local file')}
            aria-label={L('Yerel dosya içe aktar', 'Import local file')}
            onclick={handleUploadFiles}
          >
            +
          </button>
        </div>
        <p class="media-sub">
          {L('Kaydedilen yerel dosyalar ve belgeler', 'Saved local files and documents')}
        </p>

        {#if mediaExpanded || searchQuery.length > 0}
          <div class="media-list">
            <SurfLoader
              pageSize={12}
              tags={[SearchResourceTags.ResourceType(ResourceTypes.DOCUMENT_SPACE_NOTE, 'ne')]}
              search={{
                query: searchQuery,
                tags: [SearchResourceTags.ResourceType(ResourceTypes.DOCUMENT_SPACE_NOTE, 'ne')],
                parameters: { semanticSearch: false }
              }}
            >
              {#snippet children({ resources, searchResults })}
                {@const list = searchResults ?? resources}
                {#if list.length === 0}
                  <p class="media-empty">
                    {searchQuery
                      ? L(
                          `“${searchQuery}” için medya bulunamadı.`,
                          `No media found for “${searchQuery}”.`
                        )
                      : L('Henüz kaydedilen dosya yok.', 'No saved files yet.')}
                  </p>
                {:else}
                  <div class="media-grid">
                    {#each list.slice(0, 8) as resource, i (typeof resource === 'string' ? resource : resource.id + i)}
                      <ResourceLoader {resource}>
                        {#snippet children(loaded: Resource)}
                          <div class="media-tile">
                            <SourceCard
                              --width="30px"
                              --height="36px"
                              --max-width=""
                              resource={loaded}
                              text
                              onclick={(e) => handleResourceClick(loaded.id, e)}
                            />
                          </div>
                        {/snippet}
                      </ResourceLoader>
                    {/each}
                  </div>
                {/if}
              {/snippet}
              {#snippet loading()}
                <p class="media-empty">{L('Yükleniyor…', 'Loading…')}</p>
              {/snippet}
            </SurfLoader>
          </div>
        {/if}
      </div>
    {/if}
  </div>

  <aside
    class="desk-right"
    class:has-pins={pins.length > 0}
    aria-label={L('Dump listeleri ve açık klasör', 'Dump lists and open folder')}
  >
    <div class="tabs">
      <div
        class="tab-list"
        role="tablist"
        aria-label={L('Panel sekmeleri', 'Panel tabs')}
        bind:this={tabsEl}
      >
        {#each pins as pin, i (pinnedDumpKey(pin))}
          {@const key = pinnedDumpKey(pin)}
          {@const selected = !picking && activeTab === key}
          {@const pinTitle = pinnedDumpTitle(pin, langState.current)}
          <button
            type="button"
            role="tab"
            class="tab"
            aria-selected={selected}
            tabindex={activeTab === key ? 0 : -1}
            title={pinTitle}
            data-desk-tab={key}
            onclick={() => openTab(key)}
            onkeydown={(e) => onTabKeydown(e, i)}
          >
            {#if selected || pins.length === 1}
              <span class="tab-icon" aria-hidden="true">📌</span>
            {/if}
            <span class="tab-label">{pinTitle}</span>
            {#if openCounts[key]}
              <span
                class="tab-count"
                aria-label={L(`${openCounts[key]} açık`, `${openCounts[key]} open`)}
                >{openCounts[key]}</span
              >
            {/if}
          </button>
        {/each}
        <button
          type="button"
          role="tab"
          class="tab"
          aria-selected={!picking && activeTab === FOLDER_TAB}
          tabindex={activeTab === FOLDER_TAB ? 0 : -1}
          data-desk-tab={FOLDER_TAB}
          onclick={() => openTab(FOLDER_TAB)}
          onkeydown={(e) => onTabKeydown(e, pins.length)}
        >
          {#if selectedCollection}
            <span class="tab-icon" aria-hidden="true">
              {resolveCover(workspace, selectedCollection.id).icon || '📁'}
            </span>
          {/if}
          <span class="tab-label">
            {selectedCollection?.name ??
              (workspace.lastGlobalSource
                ? L('Kaldığın yer', 'Where you left off')
                : L('Klasör', 'Folder'))}
          </span>
        </button>
      </div>
      <button
        type="button"
        class="tab tab-add"
        aria-expanded={picking}
        title={L(
          `Dump listesi sabitle (${pins.length}/${MAX_PINNED_DUMPS})`,
          `Pin Dump list (${pins.length}/${MAX_PINNED_DUMPS})`
        )}
        aria-label={L('Dump listesi sabitle', 'Pin Dump list')}
        data-pin-dump-list
        onclick={() => (picking = !picking)}
      >
        {pins.length === 0 ? L('+ Dump listesi', '+ Dump list') : '+'}
      </button>
    </div>

    <div class="open-card">
      {#if picking}
        <DumpListPicker
          {pins}
          onPin={(pin) => {
            picking = false
            persistWorkspace(pinDump(workspace, pin))
          }}
          onUnpin={(key) => persistWorkspace(unpinDump(workspace, key))}
          onClose={() => (picking = false)}
        />
      {/if}
      {#each pins as pin (pinnedDumpKey(pin))}
        {@const key = pinnedDumpKey(pin)}
        <PinnedDumpList
          list={pin}
          active={!picking && activeTab === key}
          onRename={(next) => persistWorkspace(renamePinnedDump(workspace, next))}
          onUnpin={() => persistWorkspace(unpinDump(workspace, key))}
          onOpenCount={(n) => (openCounts[key] = n)}
        />
      {/each}
      {#if picking || activeTab !== FOLDER_TAB}
        <!-- A list or the picker is on show. -->
      {:else if selectedCollection}
        {@const lastLink = resolveLastLink(selectedCollection.id)}
        <div class="card-top">
          <span class="card-kicker">
            {#if selectedParent}
              <button
                type="button"
                class="parent-crumb"
                onclick={() => selectCollection(selectedParent.id)}
              >
                {selectedParent.name}
              </button>
              /
            {/if}
            {L('AÇIK KLASÖR', 'OPEN FOLDER')}
          </span>
          <div class="card-top-actions">
            {#if selectedAllItems.length > 0}
              <button
                type="button"
                class="subtle-link"
                data-desk-open-all
                onclick={() => openAllLinksInCollection(selectedAllItems)}
              >
                {L(
                  `Tümünü aç (${selectedAllItems.length}) ↗`,
                  `Open all (${selectedAllItems.length}) ↗`
                )}
              </button>
            {/if}
            <button type="button" class="subtle-link" data-desk-add-link onclick={startAddLink}>
              {L('+ Yer imi ekle', '+ Add bookmark')}
            </button>
            <button
              type="button"
              class="subtle-link"
              data-desk-customize
              aria-expanded={customizing}
              onclick={() => (customizing = !customizing)}
            >
              {L('Özelleştir', 'Customize')}
            </button>
            <button
              type="button"
              class="subtle-link danger"
              data-desk-delete-collection
              onclick={handleDeleteOpenCollection}
            >
              {L('Sil', 'Delete')}
            </button>
            <button
              type="button"
              class="close-btn"
              title={L('Seçimi kaldır', 'Clear selection')}
              aria-label={L('Seçimi kaldır', 'Clear selection')}
              onclick={clearSelection}
            >
              ×
            </button>
          </div>
        </div>

        <h3 class="open-title">{selectedCollection.name}</h3>

        {#if customizing}
          {@const folder = selectedCollection}
          {#key folder.id}
            <BookCoverEditor
              name={folder.name}
              color={folder.color}
              cover={resolveCover(workspace, folder.id)}
              colors={COLORS}
              onRename={(name) => editCollection(folder.id, { name })}
              onColor={(color) => editCollection(folder.id, { color })}
              onCover={(cover) => setCover(folder.id, cover)}
              onClose={() => (customizing = false)}
            />
          {/key}
        {/if}

        {#if selectedSubfolders.length > 0}
          <div class="subfolder-chips" aria-label={L('Alt klasörler', 'Subfolders')}>
            {#each selectedSubfolders as sub (sub.id)}
              <button type="button" class="sub-chip" onclick={() => showFolder(sub.id)}>
                <span>{sub.name}</span>
                <span class="sub-chip-count">{countItemsRecursive(sub.id)}</span>
              </button>
            {/each}
          </div>
        {/if}

        {#if addingLink}
          <form class="add-link-form" onsubmit={submitAddLink}>
            <input
              bind:this={linkUrlInputEl}
              type="text"
              bind:value={linkUrl}
              placeholder={L('x.com veya https://…', 'x.com or https://…')}
              aria-label={L('Eklenecek web adresi', 'Web address to add')}
              onkeydown={(e) => {
                if (e.key === 'Escape') {
                  addingLink = false
                  linkError = ''
                }
              }}
            />
            <div class="add-link-row">
              <input
                type="text"
                bind:value={linkTitle}
                placeholder={L('Başlık (isteğe bağlı)', 'Title (optional)')}
                maxlength="200"
                aria-label={L('Bağlantı başlığı', 'Link title')}
              />
              <button type="submit" class="primary-sm" disabled={linkBusy || !linkUrl.trim()}>
                {linkBusy ? '…' : L('Ekle', 'Add')}
              </button>
              <button
                type="button"
                class="ghost-sm"
                onclick={() => {
                  addingLink = false
                  linkError = ''
                }}
              >
                {L('Vazgeç', 'Cancel')}
              </button>
            </div>
            {#if linkError}
              <p class="form-error" role="alert">{linkError}</p>
            {/if}
          </form>
        {:else if linkFeedback}
          <p class="link-saved-msg" role="status">✓ {linkFeedback}</p>
        {/if}

        <hr class="card-divider" />

        <div class="card-section">
          <span class="card-kicker">{L('KALDIĞIN YER', 'WHERE YOU LEFT OFF')}</span>
          {#if lastLink}
            <div class="resume-row">
              <div class="resume-copy">
                <p class="resume-title">{lastLink.title}</p>
                <p class="resume-meta">
                  {formatSourceHost(lastLink.url)} · {L(
                    'Son açılan yer imi',
                    'Last opened bookmark'
                  )}
                </p>
              </div>
              <button
                type="button"
                class="open-source-btn"
                onclick={(e) =>
                  openSingleLink(
                    {
                      url: lastLink.url,
                      title: lastLink.title,
                      collectionId: selectedCollection.id,
                      itemId: lastLink.id
                    },
                    e
                  )}
              >
                {L('Yer imini aç ↗', 'Open bookmark ↗')}
              </button>
            </div>
          {:else}
            <div class="empty-block">
              <p class="empty-title">
                {L(
                  'Henüz yer imi yok. Sol kenar çubuğundan sürükleyip bırak veya yer imi ekle.',
                  'No bookmarks yet. Drag and drop from the left sidebar or add a bookmark.'
                )}
              </p>
              <button type="button" class="open-source-btn" onclick={startAddLink}>
                {L('+ Yer imi ekle', '+ Add bookmark')}
              </button>
            </div>
          {/if}
        </div>

        {#if selectedDirectItems.length > 0}
          <hr class="card-divider" />
          <div class="card-section">
            <span class="card-kicker">
              {L(
                `YER İMLERİ (${selectedDirectItems.length})`,
                `BOOKMARKS (${selectedDirectItems.length})`
              )}
            </span>
            <ul class="links-list">
              {#each selectedDirectItems as item (item.id)}
                <li class="source-row-item">
                  <button
                    type="button"
                    class="source-row-link"
                    onclick={(e) =>
                      openSingleLink(
                        {
                          url: item.url,
                          title: item.title,
                          collectionId: item.collectionId,
                          itemId: item.id
                        },
                        e
                      )}
                  >
                    <span class="source-row-title">{item.title}</span>
                    <span class="source-row-host">{formatSourceHost(item.url)} ↗</span>
                  </button>
                  <button
                    type="button"
                    class="source-row-remove"
                    title={L('Klasörden çıkar', 'Remove from folder')}
                    aria-label={L(`${item.title} yer imini çıkar`, `Remove ${item.title} bookmark`)}
                    onclick={() => handleRemoveLink(item.id)}
                  >
                    ×
                  </button>
                </li>
              {/each}
            </ul>
          </div>
        {/if}
      {:else if workspace.lastGlobalSource}
        <div class="card-top">
          <span class="card-kicker">{L('KALDIĞIN YER', 'WHERE YOU LEFT OFF')}</span>
        </div>

        <div class="resume-row resume-hero">
          <div class="resume-copy">
            <h3 class="open-title open-title--sm">{workspace.lastGlobalSource.title}</h3>
            <p class="resume-meta">
              {formatSourceHost(workspace.lastGlobalSource.url)} · {L(
                'Son açılan yer imi',
                'Last opened bookmark'
              )}
            </p>
          </div>
          <button
            type="button"
            class="open-source-btn"
            onclick={(e) =>
              openSingleLink(
                {
                  url: workspace.lastGlobalSource!.url,
                  title: workspace.lastGlobalSource!.title,
                  collectionId: workspace.lastGlobalSource!.collectionId,
                  itemId: workspace.lastGlobalSource!.bookmarkId
                },
                e
              )}
          >
            {L('Yer imini aç ↗', 'Open bookmark ↗')}
          </button>
        </div>
      {:else}
        <div class="card-top">
          <span class="card-kicker">{L('YER İMLERİ', 'BOOKMARKS')}</span>
        </div>
        <h3 class="open-title open-title--sm">
          {L('Yer imi klasörlerin burada', 'Your bookmark folders live here')}
        </h3>
        <p class="first-use-copy">
          {L(
            'Sık kullandığın siteleri projelere veya konulara göre klasörle. Sol kenar çubuğundan açık sekmeleri doğrudan bir klasörün üzerine sürükleyip bırakabilirsin.',
            'Organize your favorite sites into folders by project or topic. You can also drag and drop open tabs from the left sidebar straight onto any folder.'
          )}
        </p>
        <div class="first-use-actions">
          {#if collections.length === 0}
            <button type="button" class="open-source-btn" onclick={startCreateCollection}>
              {L('+ İlk klasörü oluştur', '+ Create first folder')}
            </button>
          {:else}
            <button
              type="button"
              class="open-source-btn"
              onclick={() => showFolder(collections[0].id)}
            >
              {L(`${collections[0].name} klasörünü aç`, `Open ${collections[0].name} folder`)}
            </button>
          {/if}
        </div>
      {/if}
    </div>
  </aside>
</section>

<style lang="scss">
  .root-chips {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    margin: 4px 0 14px;
  }

  .root-chip {
    display: inline-flex;
    align-items: center;
    border-radius: 999px;
    border: 1px solid light-dark(rgba(27, 23, 18, 0.14), rgba(239, 228, 207, 0.16));
    background: light-dark(rgba(255, 253, 248, 0.88), rgba(42, 37, 31, 0.82));
    overflow: hidden;
    max-width: 220px;

    &:hover .root-chip-del {
      opacity: 1;
    }
  }

  .root-chip-open {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    border: none;
    background: transparent;
    color: light-dark(#1b1712, #f4efe5);
    font: inherit;
    font-size: 12px;
    font-weight: 560;
    padding: 5px 8px 5px 10px;
    cursor: pointer;
    min-width: 0;
  }

  .root-chip-dot {
    width: 6px;
    height: 6px;
    border-radius: 999px;
    background: light-dark(#c68a3f, #e4a85f);
    flex-shrink: 0;
  }

  .root-chip-label {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .root-chip-del {
    border: none;
    background: transparent;
    color: light-dark(#6d6253, #b5ab9c);
    opacity: 0.55;
    padding: 4px 8px 4px 2px;
    cursor: pointer;
    font-size: 13px;

    &:hover {
      color: light-dark(#9f2323, #f3a1a1);
    }
  }

  .desk-workspace {
    width: 100%;
    display: grid;
    grid-template-columns: minmax(0, 44fr) minmax(0, 56fr);
    gap: 1.75rem 2rem;
    align-items: start;
    padding-top: 1.25rem;
    border-top: 1px solid light-dark(rgba(27, 23, 18, 0.14), rgba(239, 228, 207, 0.14));

    @media screen and (max-width: 899px) {
      grid-template-columns: minmax(0, 1fr);
      gap: 1.5rem;
    }
  }

  .desk-left {
    display: flex;
    flex-direction: column;
    gap: 0.9rem;
    min-width: 0;
  }

  .library-top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.75rem;
    flex-wrap: wrap;
  }

  .library-heading {
    margin: 0;
    font-family: 'Fraunces', 'Gambarino', Georgia, serif;
    font-weight: 700;
    font-size: 1.45rem;
    line-height: 1.15;
    color: var(--nt-ink, #1b1712);
  }

  .library-search {
    position: relative;
    display: flex;
    align-items: center;
    min-width: 155px;
    max-width: 210px;
    flex: 1 1 155px;

    input {
      width: 100%;
      padding: 0.42rem 1.75rem 0.42rem 0.7rem;
      border-radius: 9px;
      border: 1px solid light-dark(rgba(27, 23, 18, 0.2), rgba(239, 228, 207, 0.22));
      background: light-dark(#fffdf8, rgba(255, 255, 255, 0.04));
      color: var(--nt-ink, #1b1712);
      font: inherit;
      font-size: 0.82rem;
      outline: none;

      &::placeholder {
        color: light-dark(#766e64, #9a9183);
      }

      &:focus {
        border-color: var(--nt-line, #1b1712);
      }
    }
  }

  .clear-search {
    position: absolute;
    right: 6px;
    border: none;
    background: none;
    color: var(--nt-ink-soft, #5b544a);
    font-size: 1rem;
    line-height: 1;
    cursor: pointer;
    padding: 2px 4px;
  }

  .section-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
  }

  .section-label {
    font-size: 0.72rem;
    font-weight: 700;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: light-dark(#6c5234, #c9b597);
  }

  .icon-action {
    width: 26px;
    height: 26px;
    display: inline-grid;
    place-items: center;
    border-radius: 7px;
    border: 1px solid transparent;
    background: transparent;
    color: var(--nt-ink, #1b1712);
    font-size: 1.1rem;
    line-height: 1;
    cursor: pointer;
    transition:
      background-color 110ms ease,
      border-color 110ms ease;

    &:hover {
      background: light-dark(rgba(27, 23, 18, 0.06), rgba(255, 255, 255, 0.08));
      border-color: light-dark(rgba(27, 23, 18, 0.16), rgba(239, 228, 207, 0.2));
    }

    &:focus-visible {
      outline: 2px solid var(--nt-ink, #1b1712);
      outline-offset: 1px;
    }
  }

  .create-form {
    display: flex;
    flex-wrap: wrap;
    gap: 0.45rem;
    align-items: center;
    padding: 0.6rem 0.7rem;
    border-radius: 10px;
    border: 1px solid light-dark(rgba(27, 23, 18, 0.2), rgba(239, 228, 207, 0.22));
    background: light-dark(#fffdf8, var(--nt-card, #26221c));

    input {
      flex: 1 1 140px;
      min-width: 0;
      padding: 0.34rem 0.55rem;
      border-radius: 7px;
      border: 1px solid light-dark(rgba(27, 23, 18, 0.2), rgba(239, 228, 207, 0.22));
      background: transparent;
      color: var(--nt-ink, #1b1712);
      font: inherit;
      font-size: 0.82rem;
    }
  }

  .swatch-row {
    width: 100%;
    display: flex;
    align-items: center;
    gap: 0.45rem;
    padding-top: 0.1rem;
  }

  .swatch {
    width: 15px;
    height: 15px;
    border-radius: 999px;
    border: 2px solid transparent;
    padding: 0;
    cursor: pointer;

    &.picked {
      box-shadow: 0 0 0 1.5px var(--nt-ink, #1b1712);
    }
  }

  .primary-sm,
  .ghost-sm {
    padding: 0.32rem 0.62rem;
    border-radius: 7px;
    font: inherit;
    font-size: 0.78rem;
    font-weight: 600;
    cursor: pointer;
  }

  .primary-sm {
    border: 1px solid var(--nt-ink, #1b1712);
    background: var(--nt-ink, #1b1712);
    color: light-dark(#fbf6ec, #1b1712);

    &:disabled {
      opacity: 0.45;
      cursor: default;
    }
  }

  .ghost-sm {
    border: 1px solid light-dark(rgba(27, 23, 18, 0.2), rgba(239, 228, 207, 0.22));
    background: transparent;
    color: var(--nt-ink, #1b1712);
  }

  .form-error {
    width: 100%;
    margin: 0;
    font-size: 0.75rem;
    color: light-dark(#8a3c22, #f0a9b0);
  }

  .add-link-form {
    display: flex;
    flex-direction: column;
    gap: 0.45rem;
    margin-top: 0.65rem;
    padding: 0.65rem;
    border-radius: 10px;
    border: 1px solid light-dark(rgba(27, 23, 18, 0.18), rgba(239, 228, 207, 0.2));
    background: light-dark(#f8f2e6, #2b261f);

    input {
      width: 100%;
      box-sizing: border-box;
      padding: 0.42rem 0.6rem;
      border-radius: 8px;
      border: 1px solid light-dark(rgba(27, 23, 18, 0.22), rgba(239, 228, 207, 0.22));
      background: light-dark(#fffdf8, #1e1a15);
      color: var(--nt-ink, #1b1712);
      font: inherit;
      font-size: 0.83rem;
      outline: none;

      &:focus {
        border-color: var(--nt-ink, #1b1712);
      }
    }
  }

  .add-link-row {
    display: flex;
    align-items: center;
    gap: 0.4rem;

    input {
      flex: 1;
      min-width: 0;
    }
  }

  .link-saved-msg {
    margin: 0.45rem 0 0;
    font-size: 0.78rem;
    font-weight: 600;
    color: light-dark(#2e5c31, #9ad19c);
  }

  /* Unclipped, tactile editorial book shelf */
  .notebook-shelf {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(96px, 1fr));
    gap: 0.75rem;
    padding: 5px 5px 10px 5px;
    overflow: visible;
  }

  .book-slot {
    position: relative;
    min-width: 0;
  }

  .book-cover {
    position: relative;
    width: 100%;
    aspect-ratio: 3 / 4.15;
    padding: 0.75rem 0.65rem 0.65rem 1.05rem;
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    justify-content: space-between;
    text-align: left;
    border-radius: 4px 10px 10px 4px;
    border: 1.5px solid light-dark(rgba(27, 23, 18, 0.55), rgba(239, 228, 207, 0.35));
    /* Slightly toned down at night, so the covers do not outshine the page. */
    background: light-dark(
      var(--book-bg),
      color-mix(in srgb, var(--book-bg) 86%, var(--nt-paper, #1c1915))
    );
    color: var(--book-text);
    cursor: pointer;
    box-shadow: 0 2px 0 light-dark(rgba(27, 23, 18, 0.14), rgba(0, 0, 0, 0.4));
    transition:
      transform 130ms ease,
      box-shadow 130ms ease,
      border-color 130ms ease;

    &:hover {
      transform: translateY(-2px);
      border-color: var(--nt-line, #1b1712);
      box-shadow: 0 4px 0 light-dark(rgba(27, 23, 18, 0.18), rgba(0, 0, 0, 0.5));
    }

    &.selected {
      border-color: var(--nt-line, #1b1712);
      box-shadow:
        0 0 0 2.5px var(--nt-paper, #fbf6ec),
        0 0 0 4px var(--nt-line, #1b1712);
    }

    &:focus-visible {
      outline: 2px solid var(--nt-ink, #1b1712);
      outline-offset: 4px;
    }
  }

  /* Patterns are drawn in the spine color, so they fit every cover. */
  .book-cover[data-pattern]:not([data-pattern='plain'])::before {
    content: '';
    position: absolute;
    inset: 0 0 0 18px;
    border-radius: 0 8px 8px 0;
    opacity: 0.2;
    pointer-events: none;
  }

  .book-cover[data-pattern='lines']::before {
    background: repeating-linear-gradient(var(--book-spine) 0 1px, transparent 1px 11px);
  }

  .book-cover[data-pattern='dots']::before {
    background: radial-gradient(var(--book-spine) 1.3px, transparent 1.6px) 0 0 / 10px 10px;
  }

  .book-cover[data-pattern='grid']::before {
    background:
      linear-gradient(var(--book-spine) 1px, transparent 1px) 0 0 / 12px 12px,
      linear-gradient(90deg, var(--book-spine) 1px, transparent 1px) 0 0 / 12px 12px;
  }

  .book-icon {
    position: relative;
    align-self: center;
    margin-left: -0.4rem;
    font-size: 1.7rem;
    line-height: 1;
  }

  .book-spine {
    position: absolute;
    top: 8px;
    bottom: 8px;
    left: 10px;
    width: 2px;
    border-radius: 1px;
    background: var(--book-spine);
    opacity: 0.75;
    pointer-events: none;
  }

  .book-title {
    position: relative;
    font-family: 'Fraunces', 'Gambarino', Georgia, serif;
    font-weight: 700;
    font-size: 0.84rem;
    line-height: 1.2;
    letter-spacing: -0.01em;
    overflow: hidden;
    display: -webkit-box;
    line-clamp: 3;
    -webkit-line-clamp: 3;
    -webkit-box-orient: vertical;
    word-break: break-word;
    padding-right: 0.4rem;
  }

  .book-meta {
    position: relative;
    font-size: 0.67rem;
    font-weight: 600;
    opacity: 0.7;
  }

  .book-ribbon {
    position: absolute;
    top: -1px;
    right: 9px;
    width: 17px;
    height: 25px;
    padding: 0;
    border: none;
    background: transparent;
    color: var(--ribbon-color, #6f4e28);
    cursor: pointer;
    opacity: 0;
    transform: translateY(-2px);
    transition:
      opacity 130ms ease,
      transform 130ms ease;

    svg {
      display: block;
      width: 100%;
      height: 100%;
      filter: drop-shadow(0 1px 1px rgba(27, 23, 18, 0.25));
    }

    &.visible,
    .book-slot:hover &,
    &:focus-visible {
      opacity: 1;
      transform: translateY(0);
    }

    &:hover {
      transform: translateY(1px);
    }

    &:focus-visible {
      outline: 2px solid var(--nt-ink, #1b1712);
      outline-offset: 2px;
      border-radius: 2px;
    }
  }

  .shelf-state {
    padding: 1rem 1.05rem;
    border-radius: 12px;
    border: 1px dashed light-dark(rgba(27, 23, 18, 0.24), rgba(239, 228, 207, 0.24));
    background: light-dark(rgba(255, 253, 248, 0.7), rgba(38, 34, 28, 0.5));
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 0.6rem;

    p {
      margin: 0;
      font-size: 0.85rem;
      color: var(--nt-ink-soft, #5b544a);
    }
  }

  .state-btn {
    padding: 0.38rem 0.78rem;
    border-radius: 8px;
    border: 1px solid light-dark(rgba(27, 23, 18, 0.28), rgba(239, 228, 207, 0.28));
    background: light-dark(#f2e6d3, #352f27);
    color: var(--nt-ink, #1b1712);
    font: inherit;
    font-size: 0.8rem;
    font-weight: 600;
    cursor: pointer;

    &:hover {
      border-color: var(--nt-line, #1b1712);
    }
  }

  .media-block {
    margin-top: 0.35rem;
    padding-top: 0.9rem;
    border-top: 1px solid light-dark(rgba(27, 23, 18, 0.14), rgba(239, 228, 207, 0.14));
    display: flex;
    flex-direction: column;
    gap: 0.3rem;
  }

  .media-toggle {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
    padding: 0;
    border: none;
    background: none;
    cursor: pointer;
    color: inherit;
  }

  .media-chevron {
    font-size: 0.8rem;
    color: var(--nt-ink-soft, #5b544a);
  }

  .media-sub {
    margin: 0;
    font-size: 0.83rem;
    color: var(--nt-ink-soft, #5b544a);
  }

  .media-list {
    margin-top: 0.45rem;
  }

  .media-empty {
    margin: 0;
    font-size: 0.8rem;
    color: var(--nt-ink-soft, #5b544a);
  }

  .media-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(175px, 1fr));
    gap: 0.5rem;
  }

  .media-tile {
    min-width: 0;
    padding: 0.35rem 0.5rem;
    border-radius: 10px;
    border: 1px solid light-dark(rgba(27, 23, 18, 0.16), rgba(239, 228, 207, 0.18));
    background: light-dark(#fffdf8, var(--nt-card, #26221c));
  }

  /* Right panel: Open Local Tab Collection */
  .desk-right {
    min-width: 0;

    /* In one column the pinned lists come first, not below every booklet. */
    @media screen and (max-width: 899px) {
      &.has-pins {
        order: -1;
      }
    }
  }

  /* Tabs sit on the card: the open one shares its surface and hides the line between them. */
  .tabs,
  .tab-list {
    display: flex;
    align-items: flex-end;
    min-width: 0;
  }

  /* Clear of the rounded corners of the card. */
  .tabs {
    padding-inline: 0.9rem;
  }

  .tab {
    display: inline-flex;
    align-items: center;
    gap: 0.4rem;
    min-width: 0;
    padding: 0.55rem 0.7rem;
    border: 1.5px solid transparent;
    border-bottom: 0;
    border-radius: 11px 11px 0 0;
    background: transparent;
    color: var(--nt-ink-soft, #5b544a);
    font: inherit;
    font-size: 0.86rem;
    font-weight: 600;
    cursor: pointer;

    &:hover {
      color: var(--nt-ink, #1b1712);
    }

    &:focus-visible {
      outline: 2px solid var(--nt-ink, #1b1712);
      outline-offset: -3px;
    }

    &[aria-selected='true'],
    &[aria-expanded='true'] {
      position: relative;
      z-index: 1;
      flex-shrink: 0;
      margin-bottom: -1.5px;
      padding-bottom: calc(0.55rem + 1.5px);
      border-color: light-dark(rgba(27, 23, 18, 0.22), rgba(239, 228, 207, 0.22));
      background: light-dark(#fffdf8, var(--nt-card, #26221c));
      color: var(--nt-ink, #1b1712);
    }
  }

  .tab-label {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    max-width: 10rem;
  }

  .tab-icon {
    font-size: 0.8rem;
  }

  .tab-count {
    padding: 0.05rem 0.42rem;
    border-radius: 999px;
    background: light-dark(#f2c48d, rgba(242, 196, 141, 0.18));
    color: light-dark(#1b1712, #f2c48d);
    font-size: 0.7rem;
  }

  .tab-add {
    flex-shrink: 0;
    white-space: nowrap;
  }

  .open-card {
    width: 100%;
    padding: 1.45rem 1.65rem 1.55rem;
    border-radius: 16px;
    border: 1.5px solid light-dark(rgba(27, 23, 18, 0.22), rgba(239, 228, 207, 0.22));
    background: light-dark(#fffdf8, var(--nt-card, #26221c));
    box-shadow: 0 2px 0 light-dark(rgba(27, 23, 18, 0.06), rgba(0, 0, 0, 0.3));
    display: flex;
    flex-direction: column;
    gap: 0.95rem;
  }

  .card-top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.75rem;
    flex-wrap: wrap;
  }

  .card-kicker {
    font-size: 0.72rem;
    font-weight: 700;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: light-dark(#6c5234, #c9b597);
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
  }

  .parent-crumb {
    border: none;
    background: none;
    padding: 0;
    font: inherit;
    color: inherit;
    text-transform: uppercase;
    cursor: pointer;

    &:hover {
      text-decoration: underline;
    }
  }

  .card-top-actions {
    display: flex;
    align-items: center;
    gap: 0.65rem;
    flex-wrap: wrap;
  }

  .subtle-link {
    border: none;
    background: none;
    padding: 0;
    font: inherit;
    font-size: 0.78rem;
    font-weight: 600;
    color: var(--nt-ink-soft, #5b544a);
    cursor: pointer;

    &:hover {
      color: var(--nt-ink, #1b1712);
      text-decoration: underline;
      text-underline-offset: 2px;
    }

    &.danger:hover {
      color: light-dark(#9f2323, #f3a1a1);
    }
  }

  .close-btn {
    width: 24px;
    height: 24px;
    display: inline-grid;
    place-items: center;
    border-radius: 6px;
    border: none;
    background: transparent;
    color: var(--nt-ink-soft, #5b544a);
    font-size: 1.05rem;
    cursor: pointer;

    &:hover {
      background: light-dark(rgba(27, 23, 18, 0.07), rgba(255, 255, 255, 0.08));
      color: var(--nt-ink, #1b1712);
    }
  }

  .open-title {
    margin: -0.25rem 0 0;
    font-family: 'Fraunces', 'Gambarino', Georgia, serif;
    font-weight: 700;
    font-size: clamp(1.55rem, 2.2vw, 2.05rem);
    line-height: 1.12;
    letter-spacing: -0.02em;
    color: var(--nt-ink, #1b1712);
    word-break: break-word;

    &--sm {
      font-size: clamp(1.2rem, 1.7vw, 1.45rem);
      margin-top: 0;
    }
  }

  .subfolder-chips {
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem;
  }

  .sub-chip {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
    padding: 0.25rem 0.6rem;
    border-radius: 999px;
    border: 1px solid light-dark(rgba(27, 23, 18, 0.16), rgba(239, 228, 207, 0.18));
    background: light-dark(rgba(239, 228, 207, 0.45), rgba(255, 255, 255, 0.05));
    color: var(--nt-ink, #1b1712);
    font: inherit;
    font-size: 0.76rem;
    font-weight: 600;
    cursor: pointer;

    &:hover {
      border-color: var(--nt-line, #1b1712);
    }
  }

  .sub-chip-count {
    opacity: 0.65;
    font-size: 0.72rem;
  }

  .card-divider {
    border: none;
    border-top: 1px solid light-dark(rgba(27, 23, 18, 0.13), rgba(239, 228, 207, 0.14));
    margin: 0.15rem 0;
  }

  .card-section {
    display: flex;
    flex-direction: column;
    gap: 0.65rem;
  }

  .resume-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
    flex-wrap: wrap;
  }

  .resume-hero {
    align-items: flex-start;
  }

  .resume-copy {
    min-width: 0;
    flex: 1 1 220px;
    display: flex;
    flex-direction: column;
    gap: 0.2rem;
  }

  .resume-title {
    margin: 0;
    font-size: 1.04rem;
    font-weight: 700;
    line-height: 1.3;
    color: var(--nt-ink, #1b1712);
    word-break: break-word;
  }

  .resume-meta {
    margin: 0;
    font-size: 0.8rem;
    color: var(--nt-ink-soft, #5b544a);
  }

  .open-source-btn {
    flex-shrink: 0;
    padding: 0.48rem 0.9rem;
    border-radius: 9px;
    border: 1px solid light-dark(rgba(27, 23, 18, 0.22), rgba(239, 228, 207, 0.26));
    background: light-dark(#f2e4ce, #352f27);
    color: var(--nt-ink, #1b1712);
    font: inherit;
    font-size: 0.83rem;
    font-weight: 600;
    cursor: pointer;
    transition:
      border-color 110ms ease,
      transform 110ms ease;

    &:hover {
      border-color: var(--nt-line, #1b1712);
      transform: translateY(-1px);
    }

    &:focus-visible {
      outline: 2px solid var(--nt-ink, #1b1712);
      outline-offset: 2px;
    }
  }

  .empty-block {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.75rem;
    flex-wrap: wrap;
  }

  .empty-title {
    margin: 0;
    font-size: 0.88rem;
    color: var(--nt-ink-soft, #5b544a);
  }

  .links-list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 0.35rem;
  }

  .source-row-item {
    display: flex;
    align-items: center;
    gap: 0.25rem;
    border-radius: 8px;

    &:hover,
    &:focus-within {
      background: light-dark(rgba(239, 228, 207, 0.45), rgba(255, 255, 255, 0.05));

      .source-row-remove {
        opacity: 1;
      }
    }
  }

  .source-row-link {
    flex: 1;
    min-width: 0;
    text-align: left;
    padding: 0.45rem 0.6rem;
    border-radius: 8px;
    border: 1px solid transparent;
    background: transparent;
    font: inherit;
    cursor: pointer;
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 0.75rem;
  }

  .source-row-title {
    font-size: 0.86rem;
    font-weight: 600;
    color: var(--nt-ink, #1b1712);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .source-row-host {
    font-size: 0.74rem;
    color: var(--nt-ink-soft, #5b544a);
    flex-shrink: 0;
  }

  .source-row-remove {
    width: 24px;
    height: 24px;
    margin-right: 4px;
    border: none;
    border-radius: 6px;
    background: transparent;
    color: var(--nt-ink-soft, #5b544a);
    font-size: 0.95rem;
    cursor: pointer;
    opacity: 0;
    flex-shrink: 0;
    transition: opacity 100ms ease;

    &:hover {
      background: rgba(180, 42, 42, 0.14);
      color: light-dark(#9f2323, #f3a1a1);
    }
  }

  .first-use-copy {
    margin: 0;
    font-size: 0.9rem;
    line-height: 1.5;
    color: var(--nt-ink-soft, #5b544a);
    max-width: 48ch;
  }

  .first-use-actions {
    padding-top: 0.25rem;
  }
</style>
