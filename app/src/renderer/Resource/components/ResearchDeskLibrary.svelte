<svelte:options runes={true} />

<script lang="ts">
  import { onMount } from 'svelte'
  import { Icon } from '@deta/icons'
  import { ResourceLoader, SourceCard, SurfLoader } from '@deta/ui'
  import { ResourceTypes } from '@deta/types'
  import { parseStringIntoBrowserLocation, SearchResourceTags } from '@deta/utils'
  import { useResourceManager, type Resource } from '@deta/services/resources'
  import { useMessagePortClient } from '@deta/services/messagePort'
  import { promptForFilesAndTurnIntoResources } from '@deta/services'
  import { handleResourceClick } from '../handlers/notebookOpenHandlers'
  import {
    type MarksBookmarkItem,
    type MarksCollection,
    type MarksCollectionCreateResult,
    type MarksLibraryResult,
    type SelectionLocation,
    type SelectionMarksSaveResult
  } from '../../../main/nitorelMarksPolicy'
  import {
    filterMarksDesk,
    formatSourceHost,
    loadWorkspaceState,
    recordWorkedSource,
    resolveCoverPalette,
    resolveLastSourceForCollection,
    resolveOpenDeskPanel,
    saveWorkspaceState,
    type DeskQuoteEntry,
    type ResearchDeskWorkspaceState,
    type WorkedSource
  } from './researchDeskState'

  let {
    onFocusCapture
  }: {
    onFocusCapture?: () => void
  } = $props()

  const PROFILE_URL = 'https://nitorel.com/profil'
  const resourceManager = useResourceManager()
  const messagePort = useMessagePortClient()

  const api = () =>
    window.api as unknown as {
      openURL: (url: string, active: boolean) => void
      nitorelOpenApp?: (app: 'dump' | 'marks' | 'day') => void
      nitorelMarksLibrary?: (opts?: {
        collection?: string
        q?: string
        offset?: number
      }) => Promise<MarksLibraryResult>
      nitorelMarksCollectionCreate?: (input: {
        revision: number
        name: string
        parentId?: string | null
        color?: string
      }) => Promise<MarksCollectionCreateResult>
      nitorelMarksSaveToCollection?: (input: {
        url: string
        title?: string
        note?: string
        collectionId: string
      }) => Promise<SelectionMarksSaveResult>
    }

  let status = $state<'loading' | 'ready' | 'signed-out' | 'unavailable' | 'error'>('loading')
  let revision = $state(0)
  let collections = $state<MarksCollection[]>([])
  let items = $state<MarksBookmarkItem[]>([])
  let searchQuery = $state('')
  let mediaExpanded = $state(false)

  let creatingCollection = $state(false)
  let newCollectionName = $state('')
  let createBusy = $state(false)
  let createError = $state('')
  let createInputEl = $state<HTMLInputElement>()

  let addingLink = $state(false)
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

  export async function refreshMarksLibrary() {
    const fetchLibrary = api().nitorelMarksLibrary
    if (!fetchLibrary) {
      status = 'unavailable'
      collections = []
      items = []
      return
    }
    if (status !== 'ready') status = 'loading'
    try {
      const result = await fetchLibrary({ collection: '*', offset: 0 })
      if (result.ok) {
        revision = result.revision
        collections = result.collections
        items = result.items
        status = 'ready'
        if (
          workspace.selectedCollectionId &&
          !result.collections.some((c) => c.id === workspace.selectedCollectionId)
        ) {
          persistWorkspace({ ...workspace, selectedCollectionId: null })
        }
      } else if (result.reason === 'signed-out') {
        status = 'signed-out'
        collections = []
        items = []
      } else if (result.reason === 'unavailable') {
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
    void refreshMarksLibrary()
    const onFocus = () => {
      void refreshMarksLibrary()
    }
    const onStorage = (e: StorageEvent) => {
      if (e.key === 'nitorel-research-desk-v1') {
        workspace = loadWorkspaceState(globalThis.localStorage)
      }
    }
    window.addEventListener('focus', onFocus)
    window.addEventListener('storage', onStorage)
    return () => {
      window.removeEventListener('focus', onFocus)
      window.removeEventListener('storage', onStorage)
    }
  })

  const filtered = $derived(filterMarksDesk(collections, items, searchQuery))
  const openPanel = $derived(resolveOpenDeskPanel(collections, items, workspace))
  const filteredQuotesForOpenNotebook = $derived.by(() => {
    if (openPanel.mode !== 'notebook') return [] as DeskQuoteEntry[]
    const q = searchQuery.trim().toLocaleLowerCase('tr')
    if (!q) return openPanel.quotes
    return openPanel.quotes.filter(
      (entry) =>
        entry.quote.toLocaleLowerCase('tr').includes(q) ||
        entry.title.toLocaleLowerCase('tr').includes(q)
    )
  })

  const selectCollection = (collectionId: string) => {
    persistWorkspace({
      ...workspace,
      selectedCollectionId: workspace.selectedCollectionId === collectionId ? null : collectionId
    })
  }

  const clearSelection = () => {
    persistWorkspace({ ...workspace, selectedCollectionId: null })
  }

  const navigateToSource = (
    source: {
      url: string
      title: string
      collectionId: string | null
      bookmarkId?: string
      location?: SelectionLocation | null
    },
    e?: MouseEvent
  ) => {
    const worked: WorkedSource = {
      collectionId: source.collectionId,
      bookmarkId: source.bookmarkId,
      url: source.url,
      title: source.title,
      openedAt: Date.now(),
      location: source.location ?? null
    }
    persistWorkspace(recordWorkedSource(workspace, worked))

    const openInNewTab = Boolean(e && (e.ctrlKey || e.metaKey || e.shiftKey || e.button === 1))
    if (source.location && source.location.unambiguous && source.location.exact) {
      void messagePort.citationClick.send({
        url: source.url,
        preview: openInNewTab ? 'tab' : 'active_tab',
        skipHighlight: false,
        selection: {
          text: source.location.exact,
          prefix: source.location.prefix,
          suffix: source.location.suffix,
          unambiguous: true
        } as any
      })
      return
    }

    if (openInNewTab) {
      api().openURL(source.url, true)
    } else {
      void messagePort.navigateURL.send({ url: source.url, target: 'active_tab' })
    }
  }

  const openBookmarkRibbon = (collection: MarksCollection, e: MouseEvent) => {
    e.stopPropagation()
    const last = resolveLastSourceForCollection(collection.id, items, workspace)
    if (last) {
      navigateToSource(last, e)
    } else {
      persistWorkspace({ ...workspace, selectedCollectionId: collection.id })
    }
  }

  const onCoverKeydown = (e: KeyboardEvent, index: number) => {
    const list = filtered.collections
    if (!list.length) return
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
      e.preventDefault()
      const next = list[(index + 1) % list.length]
      persistWorkspace({ ...workspace, selectedCollectionId: next.id })
      const btn = document.querySelector<HTMLButtonElement>(
        `[data-desk-cover-id="${CSS.escape(next.id)}"]`
      )
      btn?.focus()
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
      e.preventDefault()
      const prev = list[(index - 1 + list.length) % list.length]
      persistWorkspace({ ...workspace, selectedCollectionId: prev.id })
      const btn = document.querySelector<HTMLButtonElement>(
        `[data-desk-cover-id="${CSS.escape(prev.id)}"]`
      )
      btn?.focus()
    }
  }

  const startCreateCollection = () => {
    if (status !== 'ready') {
      if (status === 'signed-out') api().openURL(PROFILE_URL, true)
      return
    }
    creatingCollection = true
    createError = ''
    newCollectionName = ''
    queueMicrotask(() => createInputEl?.focus())
  }

  const submitCreateCollection = async (e: Event) => {
    e.preventDefault()
    const clean = newCollectionName.trim()
    if (!clean || createBusy) return
    const existing = collections.find(
      (c) => c.name.trim().toLocaleLowerCase('tr') === clean.toLocaleLowerCase('tr')
    )
    if (existing) {
      createError = 'Bu adda bir koleksiyon zaten var.'
      persistWorkspace({ ...workspace, selectedCollectionId: existing.id })
      return
    }
    const createFn = api().nitorelMarksCollectionCreate
    if (!createFn) return
    createBusy = true
    createError = ''
    try {
      const res = await createFn({ revision, name: clean })
      if (res.ok) {
        creatingCollection = false
        newCollectionName = ''
        await refreshMarksLibrary()
      } else if (res.reason === 'conflict') {
        await refreshMarksLibrary()
        createError = 'Marks güncellendi, tekrar kaydet.'
      } else if (res.reason === 'signed-out') {
        status = 'signed-out'
        creatingCollection = false
      } else if (res.detail === 'duplicate_name') {
        createError = 'Bu adda bir koleksiyon zaten var.'
      } else {
        createError = 'Koleksiyon oluşturulamadı.'
      }
    } catch {
      createError = 'Koleksiyon oluşturulamadı.'
    } finally {
      createBusy = false
    }
  }

  const handleUploadFiles = async () => {
    await promptForFilesAndTurnIntoResources(resourceManager)
  }

  const openMarksApp = () => {
    if (api().nitorelOpenApp) api().nitorelOpenApp!('marks')
    else api().openURL('https://marks.nitorel.com/app', true)
  }

  const startAddLinkToOpenCollection = () => {
    addingLink = true
    linkError = ''
    linkFeedback = ''
    queueMicrotask(() => linkUrlInputEl?.focus())
  }

  const submitAddLinkToOpenCollection = async (e: Event) => {
    e.preventDefault()
    if (openPanel.mode !== 'notebook' || linkBusy) return
    const raw = linkUrl.trim()
    if (!raw) return
    const resolved = parseStringIntoBrowserLocation(raw)
    if (!resolved || !/^https?:\/\//i.test(resolved)) {
      linkError = 'Geçerli bir web bağlantısı gir (ör. https://… veya alan adı).'
      return
    }
    const saveFn = api().nitorelMarksSaveToCollection
    if (!saveFn) return
    linkBusy = true
    linkError = ''
    linkFeedback = ''
    try {
      const res = await saveFn({
        url: resolved,
        title: linkTitle.trim() || undefined,
        collectionId: openPanel.collection.id
      })
      if (res.ok) {
        linkUrl = ''
        linkTitle = ''
        addingLink = false
        linkFeedback =
          res.targetKind === 'collection'
            ? `${openPanel.collection.name} koleksiyonuna kaydedildi.`
            : 'Marks Gelen Kutusu’na kaydedildi.'
        await refreshMarksLibrary()
      } else if (res.reason === 'signed-out') {
        status = 'signed-out'
        addingLink = false
      } else {
        linkError = 'Bağlantı kaydedilemedi. Tekrar dene.'
      }
    } catch {
      linkError = 'Bağlantı kaydedilemedi. Tekrar dene.'
    } finally {
      linkBusy = false
    }
  }
</script>

<section class="desk-workspace" aria-label="Kitaplığın ve açık defter">
  <div class="desk-left">
    <div class="library-top">
      <h2 class="library-heading">Kitaplığın</h2>
      <div class="library-search">
        <input
          type="search"
          bind:value={searchQuery}
          placeholder="Kitaplıkta ara…"
          aria-label="Kitaplıkta ara"
          spellcheck="false"
        />
        {#if searchQuery}
          <button
            type="button"
            class="clear-search"
            aria-label="Aramayı temizle"
            onclick={() => (searchQuery = '')}
          >
            ×
          </button>
        {/if}
      </div>
    </div>

    <div class="section-row">
      <span class="section-label">MARKS KOLEKSİYONLARI</span>
      <button
        type="button"
        class="icon-action"
        title="Yeni Marks koleksiyonu oluştur"
        aria-label="Yeni Marks koleksiyonu oluştur"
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
          placeholder="Yeni koleksiyon adı…"
          maxlength="80"
          aria-label="Yeni koleksiyon adı"
          onkeydown={(e) => {
            if (e.key === 'Escape') {
              creatingCollection = false
              createError = ''
            }
          }}
        />
        <button type="submit" class="primary-sm" disabled={createBusy || !newCollectionName.trim()}>
          {createBusy ? '…' : 'Ekle'}
        </button>
        <button
          type="button"
          class="ghost-sm"
          onclick={() => {
            creatingCollection = false
            createError = ''
          }}
        >
          Vazgeç
        </button>
        {#if createError}
          <p class="form-error" role="alert">{createError}</p>
        {/if}
      </form>
    {/if}

    {#if status === 'loading'}
      <div class="shelf-state" role="status">
        <p>Marks koleksiyonları yükleniyor…</p>
      </div>
    {:else if status === 'signed-out'}
      <div class="shelf-state">
        <p>Marks koleksiyonlarını görmek için Nitorel hesabınla giriş yap.</p>
        <button type="button" class="state-btn" onclick={() => api().openURL(PROFILE_URL, true)}>
          nitorel.com'da giriş yap
        </button>
      </div>
    {:else if status === 'unavailable' || status === 'error'}
      <div class="shelf-state">
        <p>Marks koleksiyonlarına şu an ulaşılamıyor.</p>
        <button type="button" class="state-btn" onclick={() => refreshMarksLibrary()}>
          Tekrar dene
        </button>
      </div>
    {:else if collections.length === 0}
      <div class="shelf-state">
        <p>Henüz Marks koleksiyonu yok.</p>
        <button type="button" class="state-btn" onclick={startCreateCollection}>
          + İlk koleksiyonu oluştur
        </button>
      </div>
    {:else if filtered.collections.length === 0}
      <div class="shelf-state">
        <p>“{searchQuery}” için koleksiyon bulunamadı.</p>
      </div>
    {:else}
      <div class="notebook-shelf" role="list" aria-label="Marks koleksiyonları">
        {#each filtered.collections as collection, idx (collection.id)}
          {@const isSelected = workspace.selectedCollectionId === collection.id}
          {@const palette = resolveCoverPalette(collection.color, idx)}
          {@const lastInCollection = resolveLastSourceForCollection(
            collection.id,
            items,
            workspace
          )}
          <div class="book-slot" class:selected={isSelected} role="listitem">
            <button
              type="button"
              class="book-cover"
              class:selected={isSelected}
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
            </button>

            {#if isSelected || lastInCollection}
              <button
                type="button"
                class="book-ribbon"
                class:visible={isSelected}
                style:--ribbon-color={palette.ribbon}
                title={lastInCollection
                  ? `Son kaynağı aç: ${lastInCollection.title}`
                  : `${collection.name} defterini aç`}
                aria-label={lastInCollection
                  ? `${collection.name} — son kaynağı aç: ${lastInCollection.title}`
                  : `${collection.name} defterini seç`}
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

    <div class="media-block">
      <div class="section-row">
        <button
          type="button"
          class="media-toggle"
          aria-expanded={mediaExpanded || searchQuery.length > 0}
          onclick={() => (mediaExpanded = !mediaExpanded)}
        >
          <span class="section-label">MEDYA</span>
          <span class="media-chevron" aria-hidden="true">
            {mediaExpanded || searchQuery.length > 0 ? '▾' : '▸'}
          </span>
        </button>
        <button
          type="button"
          class="icon-action"
          title="Yerel dosya içe aktar"
          aria-label="Yerel dosya içe aktar"
          onclick={handleUploadFiles}
        >
          +
        </button>
      </div>
      <p class="media-sub">Kaydedilen dosyalar ve bağlantılar</p>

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
                    ? `“${searchQuery}” için medya bulunamadı.`
                    : 'Henüz kaydedilen dosya yok.'}
                </p>
              {:else}
                <div class="media-grid">
                  {#each list.slice(0, 8) as resource, i (typeof resource === 'string' ? resource : resource.id + i)}
                    <ResourceLoader {resource}>
                      {#snippet children(loaded: Resource)}
                        <div class="media-tile">
                          <SourceCard
                            --width={'30px'}
                            --height={'36px'}
                            --max-width={''}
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
              <p class="media-empty">Yükleniyor…</p>
            {/snippet}
          </SurfLoader>
        </div>
      {/if}
    </div>
  </div>

  <aside class="desk-right" aria-label="Açık defter ve kaldığın yer">
    <div class="open-card">
      {#if openPanel.mode === 'notebook'}
        <div class="card-top">
          <span class="card-kicker">AÇIK DEFTER</span>
          <div class="card-top-actions">
            <button
              type="button"
              class="subtle-link"
              data-desk-add-link
              onclick={startAddLinkToOpenCollection}
            >
              + Bağlantı ekle
            </button>
            <button type="button" class="subtle-link" onclick={openMarksApp}>
              Marks’ta aç ↗
            </button>
            <button
              type="button"
              class="close-btn"
              title="Defter seçimini kaldır"
              aria-label="Defter seçimini kaldır"
              onclick={() => {
                addingLink = false
                linkError = ''
                linkFeedback = ''
                clearSelection()
              }}
            >
              ×
            </button>
          </div>
        </div>

        <h3 class="open-title">{openPanel.collection.name}</h3>

        {#if addingLink}
          <form class="add-link-form" onsubmit={submitAddLinkToOpenCollection}>
            <input
              bind:this={linkUrlInputEl}
              type="text"
              bind:value={linkUrl}
              placeholder="https://… veya alan adı yapıştır"
              aria-label="Kaydedilecek bağlantı"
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
                placeholder="Başlık (isteğe bağlı)"
                maxlength="200"
                aria-label="Bağlantı başlığı"
              />
              <button type="submit" class="primary-sm" disabled={linkBusy || !linkUrl.trim()}>
                {linkBusy ? '…' : 'Kaydet'}
              </button>
              <button
                type="button"
                class="ghost-sm"
                onclick={() => {
                  addingLink = false
                  linkError = ''
                }}
              >
                Vazgeç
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
          <span class="card-kicker">KALDIĞIN YER</span>
          {#if openPanel.lastSource}
            <div class="resume-row">
              <div class="resume-copy">
                <p class="resume-title">{openPanel.lastSource.title}</p>
                <p class="resume-meta">
                  {formatSourceHost(openPanel.lastSource.url)} · Son açılan kaynak
                </p>
              </div>
              <button
                type="button"
                class="open-source-btn"
                onclick={(e) => navigateToSource(openPanel.lastSource!, e)}
              >
                Kaynağı aç ↗
              </button>
            </div>
          {:else}
            <div class="empty-block">
              <p class="empty-title">Henüz kaynak yok</p>
              <button type="button" class="open-source-btn" onclick={startAddLinkToOpenCollection}>
                Bu deftere kaynak kaydet
              </button>
            </div>
          {/if}
        </div>

        {#if filteredQuotesForOpenNotebook.length > 0}
          <hr class="card-divider" />
          <div class="card-section">
            <span class="card-kicker">SON ALINTILAR</span>
            <ul class="quotes-list">
              {#each filteredQuotesForOpenNotebook as entry, i (`${entry.bookmarkId}-${i}`)}
                <li>
                  <button
                    type="button"
                    class="quote-item"
                    onclick={(e) =>
                      navigateToSource(
                        {
                          url: entry.url,
                          title: entry.title,
                          collectionId: entry.collectionId,
                          bookmarkId: entry.bookmarkId,
                          location: entry.location ?? null
                        },
                        e
                      )}
                  >
                    <span class="quote-text">“{entry.quote}”</span>
                    <span class="quote-source">{entry.title} ↗</span>
                  </button>
                </li>
              {/each}
            </ul>
          </div>
        {:else if openPanel.recentItems.length > 1}
          <hr class="card-divider" />
          <div class="card-section">
            <span class="card-kicker">SON KAYNAKLAR</span>
            <ul class="links-list">
              {#each openPanel.recentItems.slice(1, 4) as item (item.id)}
                <li>
                  <button
                    type="button"
                    class="source-row-link"
                    onclick={(e) =>
                      navigateToSource(
                        {
                          url: item.url,
                          title: item.title,
                          collectionId: item.collectionId,
                          bookmarkId: item.id
                        },
                        e
                      )}
                  >
                    <span class="source-row-title">{item.title}</span>
                    <span class="source-row-host">{formatSourceHost(item.url)} ↗</span>
                  </button>
                </li>
              {/each}
            </ul>
          </div>
        {/if}
      {:else if openPanel.mode === 'resume'}
        <div class="card-top">
          <span class="card-kicker">KALDIĞIN YER</span>
          <button type="button" class="subtle-link" onclick={openMarksApp}>Marks’ta aç ↗</button>
        </div>

        <div class="resume-row resume-hero">
          <div class="resume-copy">
            <h3 class="open-title open-title--sm">{openPanel.lastSource.title}</h3>
            <p class="resume-meta">
              {formatSourceHost(openPanel.lastSource.url)} · Son çalışılan kaynak
            </p>
          </div>
          <button
            type="button"
            class="open-source-btn"
            onclick={(e) => navigateToSource(openPanel.lastSource, e)}
          >
            Kaynağı aç ↗
          </button>
        </div>

        {#if openPanel.quotes.length > 0}
          <hr class="card-divider" />
          <div class="card-section">
            <span class="card-kicker">SON ALINTILAR</span>
            <ul class="quotes-list">
              {#each openPanel.quotes as entry, i (`${entry.bookmarkId}-${i}`)}
                <li>
                  <button
                    type="button"
                    class="quote-item"
                    onclick={(e) =>
                      navigateToSource(
                        {
                          url: entry.url,
                          title: entry.title,
                          collectionId: entry.collectionId,
                          bookmarkId: entry.bookmarkId,
                          location: entry.location ?? null
                        },
                        e
                      )}
                  >
                    <span class="quote-text">“{entry.quote}”</span>
                    <span class="quote-source">{entry.title} ↗</span>
                  </button>
                </li>
              {/each}
            </ul>
          </div>
        {/if}
      {:else}
        <div class="card-top">
          <span class="card-kicker">ARAŞTIRMA MASASI</span>
        </div>
        <h3 class="open-title open-title--sm">Kaldığın yer burada görünür</h3>
        <p class="first-use-copy">
          Soldan bir Marks defteri seç ya da bir web sayfasında metin seçip Marks’a kaydet; son
          açtığın kaynak ve alıntıların bu masada toplanır.
        </p>
        <div class="first-use-actions">
          {#if status === 'signed-out'}
            <button
              type="button"
              class="open-source-btn"
              onclick={() => api().openURL(PROFILE_URL, true)}
            >
              Nitorel ile giriş yap
            </button>
          {:else}
            <button type="button" class="open-source-btn" onclick={() => onFocusCapture?.()}>
              İlk bağlantını kaydet
            </button>
          {/if}
        </div>
      {/if}
    </div>
  </aside>
</section>

<style lang="scss">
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
    gap: 0.4rem;
    align-items: center;
    padding: 0.55rem 0.65rem;
    border-radius: 10px;
    border: 1px solid light-dark(rgba(27, 23, 18, 0.2), rgba(239, 228, 207, 0.22));
    background: light-dark(#fffdf8, var(--nt-card, #26221c));

    input {
      flex: 1 1 140px;
      min-width: 0;
      padding: 0.32rem 0.55rem;
      border-radius: 7px;
      border: 1px solid light-dark(rgba(27, 23, 18, 0.2), rgba(239, 228, 207, 0.22));
      background: transparent;
      color: var(--nt-ink, #1b1712);
      font: inherit;
      font-size: 0.82rem;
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
    padding: 0.75rem 0.65rem 0.75rem 1.05rem;
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    justify-content: flex-start;
    text-align: left;
    border-radius: 4px 10px 10px 4px;
    border: 1.5px solid light-dark(rgba(27, 23, 18, 0.55), rgba(239, 228, 207, 0.35));
    background: var(--book-bg);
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
    font-family: 'Fraunces', 'Gambarino', Georgia, serif;
    font-weight: 700;
    font-size: 0.84rem;
    line-height: 1.2;
    letter-spacing: -0.01em;
    overflow: hidden;
    display: -webkit-box;
    line-clamp: 4;
    -webkit-line-clamp: 4;
    -webkit-box-orient: vertical;
    word-break: break-word;
    padding-right: 0.4rem;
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

  /* Right panel: Open Notebook / Resume */
  .desk-right {
    min-width: 0;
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
  }

  .card-kicker {
    font-size: 0.72rem;
    font-weight: 700;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: light-dark(#6c5234, #c9b597);
  }

  .card-top-actions {
    display: flex;
    align-items: center;
    gap: 0.55rem;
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
    font-size: 0.9rem;
    color: var(--nt-ink-soft, #5b544a);
  }

  .quotes-list,
  .links-list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 0.55rem;
  }

  .quote-item {
    width: 100%;
    text-align: left;
    padding: 0.55rem 0.7rem;
    border-radius: 9px;
    border: 1px solid transparent;
    border-left: 2.5px solid light-dark(#b07d44, #d99a55);
    background: light-dark(rgba(239, 228, 207, 0.34), rgba(255, 255, 255, 0.03));
    color: var(--nt-ink, #1b1712);
    font: inherit;
    cursor: pointer;
    display: flex;
    flex-direction: column;
    gap: 0.2rem;
    transition:
      background-color 110ms ease,
      border-color 110ms ease;

    &:hover {
      background: light-dark(rgba(239, 228, 207, 0.62), rgba(255, 255, 255, 0.06));
      border-color: light-dark(rgba(27, 23, 18, 0.16), rgba(239, 228, 207, 0.18));
      border-left-color: light-dark(#8c5d2a, #f2c48d);
    }

    &:focus-visible {
      outline: 2px solid var(--nt-ink, #1b1712);
      outline-offset: 2px;
    }
  }

  .quote-text {
    font-size: 0.93rem;
    line-height: 1.45;
    color: var(--nt-ink, #1b1712);
  }

  .quote-source {
    font-size: 0.74rem;
    color: var(--nt-ink-soft, #5b544a);
  }

  .source-row-link {
    width: 100%;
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

    &:hover {
      background: light-dark(rgba(239, 228, 207, 0.45), rgba(255, 255, 255, 0.05));
      border-color: light-dark(rgba(27, 23, 18, 0.12), rgba(239, 228, 207, 0.14));
    }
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
