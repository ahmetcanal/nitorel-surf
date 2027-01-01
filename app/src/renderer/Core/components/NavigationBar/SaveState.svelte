<script lang="ts">
  import { onMount } from 'svelte'
  import { Icon } from '@deta/icons'
  import { type WebContentsView } from '@deta/services/views'
  import type {
    SurfCollection,
    SurfCollectionItem,
    SurfCollectionsMutation,
    SurfCollectionsMutationResult,
    SurfCollectionsSnapshot
  } from '@deta/services/ipc'
  import { SearchableList, type SearchableItem, SourceCard } from '@deta/ui'
  import { truncate } from '@deta/utils'
  import OverlayPopover from '../Overlays/OverlayPopover.svelte'
  import { fromStore, writable } from 'svelte/store'
  import { appLanguage, pickLang } from '@deta/utils/i18n'
  import { SvelteMap } from 'svelte/reactivity'
  import type { Resource } from '@deta/services/resources'
  import { isUrlBookmarkedInTarget } from '../Tabs/sidebarCollectionsTree'

  const langState = fromStore(appLanguage)
  const L = (tr: string, en: string) => pickLang(tr, en, langState.current)

  let {
    view
  }: {
    view: WebContentsView
  } = $props()

  type BookmarksApi = {
    surfCollectionsGet?: () => Promise<SurfCollectionsSnapshot>
    surfCollectionsMutate?: (
      input: SurfCollectionsMutation
    ) => Promise<SurfCollectionsMutationResult>
    onSurfCollectionsChanged?: (cb: (snapshot: SurfCollectionsSnapshot) => void) => () => void
  }

  const api = () => window.api as unknown as BookmarksApi

  let searchableList: SearchableList | undefined = $state()
  let isMenuOpen = $state(false)
  let searchValue = $state('')
  let collections = $state<SurfCollection[]>([])
  let items = $state<SurfCollectionItem[]>([])
  let resource = $state<Resource | null>(null)
  let busy = $state(false)
  let feedback = $state('')
  let newFolderName = $state('')

  const activeUrlState = $derived(fromStore(view.url ?? writable('')))
  const activeTitleState = $derived(fromStore(view.title ?? writable('')))
  const activeUrl = $derived(activeUrlState.current ?? '')
  const activeTitle = $derived(activeTitleState.current ?? '')
  const canBookmark = $derived(/^https?:\/\//i.test(activeUrl))

  const rootMatch = $derived(isUrlBookmarkedInTarget(items, activeUrl, null))
  const folderMatches = $derived.by(() => {
    const map = new SvelteMap<string, SurfCollectionItem>()
    for (const col of collections) {
      const match = isUrlBookmarkedInTarget(items, activeUrl, col.id)
      if (match) map.set(col.id, match)
    }
    return map
  })
  const isSaved = $derived(Boolean(rootMatch || folderMatches.size > 0))

  const folderItems = $derived(
    [...collections]
      .sort((a, b) => {
        const aIn = folderMatches.has(a.id)
        const bIn = folderMatches.has(b.id)
        if (aIn && !bIn) return -1
        if (!aIn && bIn) return 1
        return a.name.localeCompare(b.name, langState.current)
      })
      .map(
        (col) =>
          ({
            id: col.id,
            label: truncate(col.name, 28),
            icon: folderMatches.has(col.id) ? 'check' : 'circle',
            data: col
          }) as SearchableItem<SurfCollection>
      )
  )

  const applySnapshot = (snapshot: SurfCollectionsSnapshot | null | undefined) => {
    if (!snapshot) return
    collections = Array.isArray(snapshot.collections) ? snapshot.collections : []
    items = Array.isArray(snapshot.items) ? snapshot.items : []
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
    return () => unsub?.()
  })

  async function toggleRootBookmark() {
    if (!canBookmark || busy) return
    busy = true
    feedback = ''
    try {
      if (rootMatch) {
        const res = await mutate({ type: 'remove-link', itemId: rootMatch.id })
        if (!res.ok) feedback = res.error
      } else {
        const res = await mutate({
          type: 'add-links',
          collectionId: null,
          links: [{ url: activeUrl, title: activeTitle || undefined }]
        })
        if (res.ok)
          feedback = L(
            'Klasörsüz yer imi olarak sabitlendi.',
            'Pinned as an uncategorized bookmark.'
          )
        else feedback = res.error
      }
    } finally {
      busy = false
    }
  }

  async function toggleFolderBookmark(collectionId: string) {
    if (!canBookmark || busy) return
    busy = true
    feedback = ''
    try {
      const existing = folderMatches.get(collectionId)
      if (existing) {
        const res = await mutate({ type: 'remove-link', itemId: existing.id })
        if (!res.ok) feedback = res.error
      } else {
        const res = await mutate({
          type: 'add-links',
          collectionId,
          links: [{ url: activeUrl, title: activeTitle || undefined }]
        })
        if (!res.ok) feedback = res.error
      }
      searchValue = ''
      searchableList?.focus()
    } finally {
      busy = false
    }
  }

  async function createFolderAndSave(e: Event) {
    e.preventDefault()
    const clean = newFolderName.trim()
    if (!clean || busy) return
    busy = true
    feedback = ''
    try {
      const created = await mutate({ type: 'create-collection', name: clean, parentId: null })
      if (!created.ok || !created.collectionId) {
        feedback = created.ok
          ? L('Klasör oluşturulamadı.', 'Could not create folder.')
          : created.error
        return
      }
      newFolderName = ''
      if (canBookmark) {
        await mutate({
          type: 'add-links',
          collectionId: created.collectionId,
          links: [{ url: activeUrl, title: activeTitle || undefined }]
        })
      }
    } finally {
      busy = false
    }
  }
</script>

<OverlayPopover bind:open={isMenuOpen} position="bottom" autofocus>
  {#snippet trigger()}
    <span class="wrapper">
      <span
        class="nitorel-save"
        class:saved={isSaved}
        title={isSaved
          ? L('Yer imlerinde — klasörleri yönet', 'In bookmarks — manage folders')
          : L('Yer imlerine ekle', 'Add to bookmarks')}
        aria-label={isSaved
          ? L('Yer imlerinde', 'In bookmarks')
          : L('Yer imlerine ekle', 'Add to bookmarks')}
      >
        {#if isSaved}
          <Icon name="check" size="13px" />
        {:else}
          <svg
            width="13"
            height="13"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2.1"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
          >
            <path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z" />
          </svg>
        {/if}
      </span>
    </span>
  {/snippet}

  <div class="list">
    <div class="save-section">
      {#if resource?.url}
        <SourceCard
          --width="5rem"
          --max-width=""
          {resource}
          text
          showSaved
          permanentlyTilted
          interactive={false}
        />
      {:else if canBookmark}
        <button
          type="button"
          class="list-item save-to-surf"
          class:active={Boolean(rootMatch)}
          disabled={busy}
          onclick={() => void toggleRootBookmark()}
        >
          <Icon name={rootMatch ? 'check' : 'bookmark'} size="16px" />
          <div class="list-item-label">
            {rootMatch
              ? L('Sabit yer iminden çıkar', 'Remove from pinned bookmarks')
              : L('Yer imlerine sabitle (klasörsüz)', 'Pin to bookmarks (no folder)')}
          </div>
        </button>
      {:else}
        <div class="empty-hint">
          {L('Bu sayfa türü yer imine eklenemez.', 'This page type cannot be bookmarked.')}
        </div>
      {/if}
      {#if feedback}
        <p class="save-feedback" role="status">{feedback}</p>
      {/if}
    </div>

    {#if canBookmark}
      <hr class="divider" />

      <div class="notebooks-section">
        <span class="section-kicker"
          >{L('KLASÖRE EKLE (İSTEĞE BAĞLI)', 'ADD TO FOLDER (OPTIONAL)')}</span
        >
        <SearchableList
          bind:this={searchableList}
          bind:value={searchValue}
          items={folderItems}
          searchPlaceholder={L('Klasörlerde ara…', 'Search folders…')}
          autofocus={true}
        >
          {#snippet itemRenderer(item)}
            <button
              type="button"
              class="list-item"
              disabled={busy}
              onclick={() => void toggleFolderBookmark(item.id)}
            >
              {#if folderMatches.has(item.id)}
                <Icon name="check" />
              {:else}
                <Icon name="circle" />
              {/if}
              <div class="list-item-label">{item.label}</div>
            </button>
          {/snippet}
        </SearchableList>
      </div>

      <form class="new-folder-form" onsubmit={createFolderAndSave}>
        <input
          type="text"
          bind:value={newFolderName}
          placeholder={L('Yeni klasör oluştur…', 'Create new folder…')}
          maxlength="80"
          aria-label={L('Yeni yer imi klasörü', 'New bookmark folder')}
        />
        <button type="submit" disabled={busy || !newFolderName.trim()}>{L('Ekle', 'Add')}</button>
      </form>
    {/if}
  </div>
</OverlayPopover>

<style lang="scss">
  .list {
    --ctx-border: light-dark(
      var(--border-subtle, rgba(27, 23, 18, 0.175)),
      var(--border-subtle-dark, rgba(94, 90, 83, 0.4))
    );
    --ctx-shadow-color: light-dark(
      var(--shadow-soft, rgba(27, 23, 18, 0.12)),
      var(--shadow-soft-dark, rgba(27, 23, 18, 0.45))
    );
    --ctx-item-hover: light-dark(
      var(--accent-background, #e2eded),
      var(--accent-background-dark, #2d2923)
    );
    --ctx-item-text-hover: light-dark(
      var(--on-surface-accent, #4a4640),
      var(--on-surface-accent-dark, #f7f2e8)
    );

    min-width: 248px;
    max-height: 420px;
    padding: 0.25rem;
    border-radius: 12px;
    border: 0.5px solid var(--ctx-border);
    box-shadow: 0 2px 10px var(--ctx-shadow-color);
    background: light-dark(var(--surface-elevated, #fff), var(--surface-elevated-dark, #1d1914));
    color: light-dark(rgba(27, 23, 18, 0.9), rgba(255, 255, 255, 0.9));
    font-size: 0.92rem;
    display: flex;
    flex-direction: column;

    .list-item {
      display: flex;
      align-items: center;
      gap: 0.4rem;
      padding: 0.45em 0.6em;
      border-radius: 9px;
      border: none;
      background: transparent;
      width: 100%;
      cursor: pointer;
      text-align: left;
      color: light-dark(rgba(27, 23, 18, 0.88), rgba(255, 255, 255, 0.88));

      &:hover {
        background: var(--ctx-item-hover);
        color: var(--ctx-item-text-hover);
      }

      &:disabled {
        opacity: 0.6;
        cursor: default;
      }

      &.save-to-surf {
        background: light-dark(
          color-mix(in srgb, var(--accent, #c68a3f) 14%, transparent),
          color-mix(in srgb, var(--accent-dark, #e4a85f) 18%, transparent)
        );
        border: 1px solid
          light-dark(
            color-mix(in srgb, var(--accent, #c68a3f) 28%, transparent),
            color-mix(in srgb, var(--accent-dark, #e4a85f) 32%, transparent)
          );
        font-weight: 600;
      }

      &.save-to-surf.active {
        background: light-dark(rgba(27, 23, 18, 0.08), rgba(255, 255, 255, 0.12));
        border-color: light-dark(rgba(27, 23, 18, 0.16), rgba(255, 255, 255, 0.2));
      }
    }

    .list-item-label {
      font-size: 0.86em;
      color: inherit;
    }
  }

  .wrapper {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    margin: 0 4px;
    padding: 2px;
  }

  .save-section {
    padding: 0.35rem;
    user-select: none;
  }

  .empty-hint {
    padding: 0.35rem 0.5rem;
    font-size: 0.82em;
    opacity: 0.72;
  }

  .save-feedback {
    margin: 0.35rem 0.25rem 0;
    font-size: 0.76em;
    opacity: 0.82;
  }

  .section-kicker {
    font-size: 10px;
    font-weight: 700;
    letter-spacing: 0.06em;
    opacity: 0.65;
    padding: 0 0.45rem 0.3rem;
  }

  .divider {
    height: 1px;
    border: none;
    background: light-dark(
      var(--border-subtle, rgba(27, 23, 18, 0.1)),
      var(--border-subtle-dark, rgba(94, 90, 83, 0.4))
    );
    margin: 0.35rem 0;
  }

  .notebooks-section {
    flex: 1;
    min-height: 0;
    overflow: hidden;
    display: flex;
    flex-direction: column;
  }

  .new-folder-form {
    display: flex;
    gap: 4px;
    padding: 0.35rem 0.25rem 0.2rem;
    border-top: 1px solid light-dark(rgba(27, 23, 18, 0.08), rgba(255, 255, 255, 0.1));
    margin-top: 0.25rem;

    input {
      flex: 1;
      min-width: 0;
      border-radius: 7px;
      border: 1px solid light-dark(rgba(27, 23, 18, 0.18), rgba(255, 255, 255, 0.2));
      background: light-dark(#fff, #24201a);
      color: inherit;
      font: inherit;
      font-size: 0.8em;
      padding: 4px 8px;
      outline: none;
    }

    button {
      border: none;
      border-radius: 7px;
      padding: 4px 10px;
      font: inherit;
      font-size: 0.78em;
      font-weight: 600;
      cursor: pointer;
      background: light-dark(#1b1712, #f4efe5);
      color: light-dark(#faf7f0, #1b1712);

      &:disabled {
        opacity: 0.45;
        cursor: default;
      }
    }
  }
</style>
