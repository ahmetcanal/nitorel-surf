<script lang="ts">
  import { useNotebookManager } from '@deta/services/notebooks'
  import { useViewManager, ViewType } from '@deta/services/views'
  import { useBrowser } from '@deta/services/browser'
  import { Button } from '@deta/ui'
  import { Icon } from '@deta/icons'
  import WebContentsView from '../WebContentsView.svelte'
  import NavigationBar from '../NavigationBar/NavigationBar.svelte'
  import NavigationBarGroup from '../NavigationBar/NavigationBarGroup.svelte'
  import MarksAgenda from './MarksAgenda.svelte'
  import GitHubPanelTools from './GitHubPanelTools.svelte'
  import SurfCustomChat from './SurfCustomChat.svelte'
  import { isGitHubUrl } from '../../stores/githubPanel'
  import { isNitoPanelUrl } from '../../stores/nitoPanel'
  import { FEEDCRUMB_READER, isFeedcrumbUrl } from '../../stores/feedcrumbIntegration'
  import {
    APP_SIDEBAR_WIDTH_MAX,
    clampAppSidebarWidth,
    getMaxAppSidebarWidth
  } from './appSidebarWidth'
  import { useTabs } from '@deta/services/tabs'
  import { useConfig, useKVTable, type BaseKVItem } from '@deta/services'
  import { onMount } from 'svelte'
  import { isInternalRendererURL, useDebounce } from '@deta/utils'
  import { useResourceManager } from '@deta/services/resources'
  import { fromStore, writable } from 'svelte/store'
  import { appLanguage, pickLang } from '@deta/utils/i18n'
  import { NotebookDefaults, ViewLocation } from '@deta/types'

  const langState = fromStore(appLanguage)
  const L = (tr: string, en: string) => pickLang(tr, en, langState.current)

  let { hidden = false }: { hidden?: boolean } = $props()

  const resourceManager = useResourceManager()
  const notebookManager = useNotebookManager()
  const browser = useBrowser()
  const tabsService = useTabs()
  const viewManager = useViewManager()
  const config = useConfig()
  const settingsState = fromStore(config.settings)
  let customChatRef = $state<SurfCustomChat | undefined>(undefined)
  let assistantProviderOverride = $state<'surf' | 'custom' | null>(null)
  const useCustomChatPanel = $derived(
    assistantProviderOverride !== null
      ? assistantProviderOverride === 'custom'
      : settingsState.current?.ai_provider === 'openai-compatible'
  )
  const sidebarStore = useKVTable<
    {
      siderbar_width: number
      sidebar_location: string
    } & BaseKVItem
  >('notebook_sidebar')

  const activeSidebarView = $derived(viewManager.activeSidebarView)
  const activeSidebarLocation = $derived(activeSidebarView?.url ?? writable(null))

  // Kenar çubuğu kendi başına açıldığında (varsayılan sayfa) Marks haftalık ajandası görünür.
  // Bir sayfa "Kenar Çubuğunda Aç" ile açıldığında o sayfa görünür; butonla ikisi arasında geçilir.
  // surf://notebook yüklenince surf://surf/notebook olur. Yalnız ana sayfa varsayılandır;
  // surf://surf/notebook/<id> kullanıcının kenar çubuğunda açtığı bir defterdir.
  const isDefaultSidebarPage = (url: string | null | undefined) => {
    if (!url) return true
    const base = url.split(/[?#]/)[0].replace(/\/+$/, '')
    return ['surf://notebook', 'surf://surf/notebook', 'surf://new', 'surf://surf/new'].includes(
      base
    )
  }
  let agendaOverride = $state<boolean | null>(null)
  let lastSidebarViewId: string | null = null
  const showAgenda = $derived(agendaOverride ?? isDefaultSidebarPage($activeSidebarLocation))

  let lastSidebarLocation: string | null = null
  $effect(() => {
    const id = viewManager.activeSidebarView?.id ?? null
    const location = $activeSidebarLocation ?? null
    if (id !== lastSidebarViewId || location !== lastSidebarLocation) {
      lastSidebarViewId = id
      lastSidebarLocation = location
      agendaOverride = null
    }
  })

  // Dump, Marks, Day, Feedcrumb ve nitorel.com girişi kenar çubuğunda uygulama üst sınırı (600px,
  // dar ekranda pencere - 500px) ile açılır; kullanıcı isterse 360px–600px aralığında daraltabilir.
  const isNitorelPage = (url: string | null | undefined) =>
    !!url && /^https:\/\/([a-z0-9-]+\.)*nitorel\.com(\/|[?#]|$)/i.test(url)
  const feedcrumbMode = $derived(!showAgenda && isFeedcrumbUrl($activeSidebarLocation))
  const githubMode = $derived(!showAgenda && isGitHubUrl($activeSidebarLocation))
  const surfAssistantMode = $derived(isNitoPanelUrl($activeSidebarLocation))
  const nitorelAppMode = $derived(!showAgenda && isNitorelPage($activeSidebarLocation))
  const isSidebarWebPage = $derived(
    !showAgenda && /^https?:\/\//i.test($activeSidebarLocation ?? '')
  )
  const appMode = $derived(
    !showAgenda && (isNitorelPage($activeSidebarLocation) || feedcrumbMode || surfAssistantMode)
  )
  let viewportWidth = $state(
    typeof window !== 'undefined' ? window.innerWidth : APP_SIDEBAR_WIDTH_MAX + 500
  )
  let appWidth = $state(getMaxAppSidebarWidth(viewportWidth))
  const effectiveAppWidth = $derived(clampAppSidebarWidth(appWidth, viewportWidth))
  let openingFeedcrumbTab = $state(false)
  let feedcrumbTabError = $state('')
  let openingSidebarTab = $state(false)
  let attachingContext = $state(false)
  let assistantContextError = $state('')
  let multiTabPickerOpen = $state(false)
  let selectedSynthesisViewIds = $state<string[]>([])

  type SidebarExtraApi = {
    aiCustomExtractMultiTab?: (sourceIds: string[]) => Promise<{
      ok: boolean
      kind?: 'multi-tab'
      text?: string
      title?: string
      includedCount?: number
      truncated?: boolean
      sourceLength?: number
      message?: string
    }>
    surfAssistantAttachMultiTab?: (
      assistantViewId: string,
      text: string,
      title?: string
    ) => Promise<{ ok: boolean; message?: string }>
  }
  const getSidebarExtraApi = (): SidebarExtraApi | undefined =>
    (window as unknown as { api?: SidebarExtraApi }).api

  const synthesisCandidates = $derived(
    tabsService.tabs
      .filter((t) => {
        const u = t.view?.urlValue || ''
        return /^https?:\/\//i.test(u) && u !== 'https://nitorel.surf/sor' && Boolean(t.view?.id)
      })
      .slice(0, 12)
      .map((t) => ({
        viewId: t.view.id,
        title: (t.customTitle || t.view.titleValue || t.view.urlValue || '').slice(0, 64)
      }))
  )

  function toggleMultiTabPicker() {
    multiTabPickerOpen = !multiTabPickerOpen
    assistantContextError = ''
    if (multiTabPickerOpen) {
      const defaults = synthesisCandidates.slice(0, 3).map((c) => c.viewId)
      selectedSynthesisViewIds = defaults
    }
  }

  function toggleSynthesisCandidate(viewId: string) {
    if (selectedSynthesisViewIds.includes(viewId)) {
      selectedSynthesisViewIds = selectedSynthesisViewIds.filter((id) => id !== viewId)
    } else if (selectedSynthesisViewIds.length < 4) {
      selectedSynthesisViewIds = [...selectedSynthesisViewIds, viewId]
    }
  }

  async function runMultiTabSynthesisAttach() {
    if (attachingContext) return
    if (selectedSynthesisViewIds.length < 2) {
      assistantContextError = L(
        'Sentez için en az 2 sekme seç.',
        'Select at least 2 tabs to synthesize.'
      )
      return
    }
    attachingContext = true
    assistantContextError = ''
    try {
      const extracted =
        await getSidebarExtraApi()?.aiCustomExtractMultiTab?.(selectedSynthesisViewIds)
      if (!extracted?.ok || !extracted.text) {
        assistantContextError =
          extracted?.message ||
          L('Sekme metinleri birleştirilemedi.', 'Could not extract multi-tab context.')
        return
      }
      if (useCustomChatPanel) {
        customChatRef?.attachPrebuiltContext({
          kind: 'multi-tab',
          text: extracted.text,
          title:
            extracted.title ||
            L(
              `${extracted.includedCount ?? selectedSynthesisViewIds.length} sekme karşılaştırması`,
              `Synthesis of ${extracted.includedCount ?? selectedSynthesisViewIds.length} tabs`
            ),
          truncated: Boolean(extracted.truncated),
          sourceLength: extracted.sourceLength ?? extracted.text.length
        })
        multiTabPickerOpen = false
      } else if (viewManager.activeSidebarView?.id) {
        const res = await getSidebarExtraApi()?.surfAssistantAttachMultiTab?.(
          viewManager.activeSidebarView.id,
          extracted.text,
          extracted.title
        )
        if (!res?.ok) {
          assistantContextError =
            res?.message || L('Bağlam asistan paneline aktarılamadı.', 'Could not attach context.')
          return
        }
        multiTabPickerOpen = false
      }
    } catch {
      assistantContextError = L('Çoklu sekme sentezi başarısız.', 'Multi-tab synthesis failed.')
    } finally {
      attachingContext = false
    }
  }

  async function attachAssistantContext(kind: 'page' | 'selection') {
    if (!surfAssistantMode || attachingContext) return
    if (useCustomChatPanel) {
      await customChatRef?.attachContext(kind)
      return
    }
    if (!viewManager.activeSidebarView) return
    const id = viewManager.activeSidebarView.id
    const source = tabsService.activeTabValue?.view
    if (!source || source.id === id) {
      assistantContextError = L('Önce okunacak web sekmesini aç.', 'Open a web tab to read first.')
      return
    }
    attachingContext = true
    assistantContextError = ''
    try {
      const result = await window.api.surfAssistantAttach(id, source.id, kind)
      if (!result.ok && surfAssistantMode) assistantContextError = result.message
    } catch {
      if (surfAssistantMode) {
        assistantContextError = L('Bağlam eklenemedi.', 'Could not attach context.')
      }
    } finally {
      attachingContext = false
    }
  }

  async function openFeedcrumbInTab() {
    if (openingFeedcrumbTab) return
    openingFeedcrumbTab = true
    feedcrumbTabError = ''
    try {
      // The same first-party entrypoint is used in the sidebar and normal tabs.
      // Do not duplicate app code, export auth tokens, or inject reader DOM scripts.
      await tabsService.openOrCreate(FEEDCRUMB_READER, { active: true, activate: true }, true)
    } catch {
      feedcrumbTabError = L(
        'Feedcrumb sekmede açılamadı. Tekrar deneyin.',
        'Could not open Feedcrumb in a tab. Please try again.'
      )
    } finally {
      openingFeedcrumbTab = false
    }
  }

  function refreshFeedcrumb() {
    if (feedcrumbMode) viewManager.activeSidebarView?.webContents?.reload()
  }

  async function openSidebarPageInTab() {
    const targetUrl = $activeSidebarLocation ?? ''
    if (isNitoPanelUrl(targetUrl) || !/^https?:\/\//i.test(targetUrl) || openingSidebarTab) return
    openingSidebarTab = true
    try {
      await tabsService.openOrCreate(targetUrl, { active: true, activate: true }, true)
    } finally {
      openingSidebarTab = false
    }
  }

  function refreshSidebarPage() {
    viewManager.activeSidebarView?.webContents?.reload()
  }

  let isResizing = $state(false)
  let targetSidebarWidth = 670
  let sidebarWidth = $state(670)
  let raf = null

  const rafCbk = () => {
    sidebarWidth = targetSidebarWidth
    raf = null
  }

  const handleResizeMouseDown = (e: MouseEvent) => {
    e.preventDefault()
    e.stopPropagation()
    document.body.style.userSelect = 'none'
    document.body.style.cursor = 'col-resize'

    window.addEventListener('mousemove', handleResizingMouseMove, { capture: true })
    window.addEventListener('mouseup', handleResizingMouseUp, { capture: true, once: true })
    isResizing = true
  }
  const handleResizingMouseMove = (e: MouseEvent) => {
    e.preventDefault()
    if (appMode) {
      appWidth = clampAppSidebarWidth(effectiveAppWidth - e.movementX, window.innerWidth)
      return
    }
    targetSidebarWidth = Math.max(
      500,
      Math.min(targetSidebarWidth - e.movementX, window.innerWidth - 500)
    )
    if (raf === null) requestAnimationFrame(rafCbk)
  }
  const handleResizingMouseUp = (e: MouseEvent) => {
    e.preventDefault()
    window.removeEventListener('mousemove', handleResizingMouseMove, { capture: true })
    isResizing = false
    document.body.style.userSelect = ''
    document.body.style.cursor = ''
    if (!appMode) sidebarStore.update('cfg', { siderbar_width: targetSidebarWidth })
  }

  const handleNewNote = async () => {
    let notebookId: string | undefined = undefined
    const { type, id } = activeSidebarView.typeDataValue
    if (type === ViewType.Notebook && id) {
      notebookId = id
    }

    await browser.createAndOpenNote(undefined, { target: 'sidebar', notebookId })
  }

  const handleSearchInput = useDebounce((value: string) => {
    viewManager.activeSidebarView?.webContents.updatePageQuery(value)
  }, 100)

  const debouncedSaveLocation = useDebounce((location: string) => {
    if (location === undefined || location === null || location.length <= 0) return
    sidebarStore.update('cfg', { sidebar_location: location })
  }, 250)

  $effect(() => {
    debouncedSaveLocation($activeSidebarLocation)
  })

  $effect(() => {
    if (viewManager.sidebarViewOpen && viewManager.activeSidebarView === null) {
      viewManager.setSidebarState({
        view: viewManager.create({ url: 'surf://notebook', permanentlyActive: true })
      })
    }
  })

  onMount(() => {
    const syncViewportWidth = () => {
      viewportWidth = window.innerWidth
    }
    const handleOpenSynthesis = () => {
      if (synthesisCandidates.length >= 2) {
        multiTabPickerOpen = true
        selectedSynthesisViewIds = synthesisCandidates.slice(0, 3).map((c) => c.viewId)
      }
    }
    syncViewportWidth()
    window.addEventListener('resize', syncViewportWidth)
    window.addEventListener('surf:open-multi-tab-synthesis', handleOpenSynthesis)

    void (async () => {
      if ((await sidebarStore.read('cfg')) === undefined) {
        await sidebarStore.create({
          id: 'cfg',
          siderbar_width: 670,
          sidebar_location: 'surf://new'
        })
      }

      const cfg = await sidebarStore.read('cfg')

      // NOTE: We could move the initialization into core so that it loads a bit faster on first open
      if (viewManager.activeSidebarView === undefined) {
        viewManager.setSidebarState({
          open: false,
          view: viewManager.create({ url: cfg.sidebar_location, permanentlyActive: true })
        })
      }

      targetSidebarWidth = cfg.siderbar_width ?? 670
      rafCbk()
    })()

    return () => {
      window.removeEventListener('resize', syncViewportWidth)
      window.removeEventListener('surf:open-multi-tab-synthesis', handleOpenSynthesis)
    }
  })
</script>

{#if !hidden && viewManager.sidebarViewOpen && viewManager.activeSidebarView}
  <div class="container" style:--sidebarWidth={(appMode ? effectiveAppWidth : sidebarWidth) + 'px'}>
    <div class="resize-handle" onmousedown={handleResizeMouseDown} data-resizing={isResizing}></div>
    <aside class:open={viewManager.sidebarViewOpen}>
      <div class="sidebar-content">
        {#if showAgenda}
          <div class="agenda-bar">
            <div class="agenda-bar-left">
              <button
                type="button"
                class="sidebar-collapse-btn"
                data-sidebar-close
                title={L('Sağ paneli gizle', 'Hide right panel')}
                aria-label={L('Sağ paneli gizle', 'Hide right panel')}
                onclick={() => viewManager.setSidebarState({ open: false })}
              >
                <svg
                  viewBox="0 0 24 24"
                  width="16"
                  height="16"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="1.9"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  aria-hidden="true"
                >
                  <rect x="3" y="4" width="18" height="16" rx="2" />
                  <path d="M15 4v16" />
                  <path d="m10 9 3 3-3 3" />
                </svg>
                <span>{L('Gizle', 'Hide')}</span>
              </button>
              <Button size="md" onclick={() => (agendaOverride = false)}>
                <Icon name="notebook" size="1.1em" />
                <span>{L('Sayfaya dön', 'Back to page')}</span>
              </Button>
            </div>
          </div>
          <div class="agenda-wrap">
            <MarksAgenda />
          </div>
        {:else if viewManager.activeSidebarView}
          {#if surfAssistantMode}
            <div
              class="assistant-sidebar-tools"
              aria-label={L('Surf asistanı bağlamı', 'Surf assistant context')}
            >
              <button
                type="button"
                class="feedcrumb-panel-action"
                data-sidebar-close
                title={L('Sağ paneli gizle', 'Hide right panel')}
                aria-label={L('Sağ paneli gizle', 'Hide right panel')}
                onclick={() => viewManager.setSidebarState({ open: false })}
              >
                <svg
                  viewBox="0 0 24 24"
                  width="16"
                  height="16"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="1.8"
                  aria-hidden="true"
                  ><rect x="3" y="4" width="18" height="16" rx="2" /><path
                    d="M15 4v16m-6-11 3 3-3 3"
                  /></svg
                >
              </button>
              <div class="assistant-context-buttons">
                <button
                  type="button"
                  disabled={attachingContext}
                  title={L(
                    'Aktif sayfa metnini gönderim öncesinde incelemek için ekle',
                    'Attach active page text to review before sending'
                  )}
                  onclick={() => void attachAssistantContext('page')}
                >
                  {L('Açık sekmeyi oku', 'Read active tab')}
                </button>
                <button
                  type="button"
                  disabled={attachingContext}
                  title={L(
                    'Seçili metni gönderim öncesinde incelemek için ekle',
                    'Attach selected text to review before sending'
                  )}
                  onclick={() => void attachAssistantContext('selection')}
                >
                  {L('Seçili metin', 'Selected text')}
                </button>
                <button
                  type="button"
                  disabled={attachingContext || synthesisCandidates.length < 2}
                  data-multi-tab-synthesis-btn
                  title={L(
                    '2–4 açık sekmenin metnini tek bağlamda karşılaştır / sentezle',
                    'Combine and compare 2–4 open tabs in one synthesis context'
                  )}
                  onclick={toggleMultiTabPicker}
                >
                  {L('Sekmeleri karşılaştır', 'Compare tabs')}
                </button>
              </div>
              <div
                class="assistant-provider-switch"
                role="group"
                aria-label={L('Asistan sağlayıcısı', 'Assistant provider')}
              >
                <button
                  type="button"
                  class:active={!useCustomChatPanel}
                  onclick={() => (assistantProviderOverride = 'surf')}
                >
                  Surf
                </button>
                <button
                  type="button"
                  class:active={useCustomChatPanel}
                  data-assistant-switch-custom
                  onclick={() => (assistantProviderOverride = 'custom')}
                >
                  {L('Özel AI', 'Custom AI')}
                </button>
              </div>
              {#if !useCustomChatPanel}
                <button
                  type="button"
                  class="feedcrumb-panel-action"
                  title={L('Paneli yenile', 'Refresh panel')}
                  aria-label={L('Paneli yenile', 'Refresh panel')}
                  onclick={refreshSidebarPage}
                >
                  <svg
                    viewBox="0 0 24 24"
                    width="16"
                    height="16"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="1.8"
                    aria-hidden="true"><path d="M20 11a8 8 0 1 0-2 6M20 4v7h-7" /></svg
                  >
                </button>
              {/if}
            </div>
            {#if multiTabPickerOpen}
              <div class="multi-tab-picker" data-multi-tab-picker>
                <div class="multi-tab-picker-head">
                  <strong>
                    {L('Karşılaştırılacak sekmeleri seç (2–4)', 'Pick tabs to compare (2–4)')}
                  </strong>
                  <button
                    type="button"
                    class="mini-pill"
                    onclick={() => (multiTabPickerOpen = false)}
                  >
                    ×
                  </button>
                </div>
                <div class="multi-tab-picker-list">
                  {#each synthesisCandidates as cand (cand.viewId)}
                    <label class="multi-tab-item">
                      <input
                        type="checkbox"
                        checked={selectedSynthesisViewIds.includes(cand.viewId)}
                        disabled={!selectedSynthesisViewIds.includes(cand.viewId) &&
                          selectedSynthesisViewIds.length >= 4}
                        onchange={() => toggleSynthesisCandidate(cand.viewId)}
                      />
                      <span>{cand.title}</span>
                    </label>
                  {/each}
                </div>
                <div class="multi-tab-picker-foot">
                  <button
                    type="button"
                    class="mini-pill primary"
                    disabled={attachingContext || selectedSynthesisViewIds.length < 2}
                    onclick={() => void runMultiTabSynthesisAttach()}
                  >
                    {attachingContext
                      ? L('Toplanıyor…', 'Extracting…')
                      : L(
                          `${selectedSynthesisViewIds.length} sekmeyi bağlama ekle`,
                          `Attach ${selectedSynthesisViewIds.length} tabs`
                        )}
                  </button>
                </div>
              </div>
            {/if}
            {#if assistantContextError}<p class="feedcrumb-panel-error" role="alert">
                {assistantContextError}
              </p>{/if}
          {:else}
            <NavigationBar
              view={viewManager.activeSidebarView}
              readonlyLocation
              hideNavigationControls
              onsearchinput={handleSearchInput}
              roundRightCorner
            >
              {#snippet leftChildren()}
                <NavigationBarGroup slim>
                  <button
                    type="button"
                    class="feedcrumb-panel-action"
                    data-sidebar-close
                    title={L('Sağ paneli gizle', 'Hide right panel')}
                    aria-label={L('Sağ paneli gizle', 'Hide right panel')}
                    onclick={() => viewManager.setSidebarState({ open: false })}
                  >
                    <svg
                      viewBox="0 0 24 24"
                      width="16"
                      height="16"
                      fill="none"
                      stroke="currentColor"
                      stroke-width="1.9"
                      stroke-linecap="round"
                      stroke-linejoin="round"
                      aria-hidden="true"
                    >
                      <rect x="3" y="4" width="18" height="16" rx="2" />
                      <path d="M15 4v16" />
                      <path d="m10 9 3 3-3 3" />
                    </svg>
                  </button>
                  <!-- TODO: Implement sth like surf://new -->
                  <Button
                    size="md"
                    square
                    onclick={handleNewNote}
                    title={L('Yeni not', 'New note')}
                  >
                    <Icon name="edit" size="1.2em" />
                  </Button>
                  <Button
                    size="md"
                    square
                    onclick={() => (agendaOverride = true)}
                    title={L('Haftalık ajanda', 'Weekly agenda')}
                  >
                    <Icon name="list-check" size="1.2em" />
                  </Button>
                </NavigationBarGroup>
              {/snippet}

              {#snippet rightChildren()}
                <NavigationBarGroup slim>
                  {#if feedcrumbMode}
                    <button
                      type="button"
                      class="feedcrumb-panel-action"
                      data-feedcrumb-refresh
                      title={L("Feedcrumb'u yenile", 'Refresh Feedcrumb')}
                      aria-label={L("Feedcrumb'u yenile", 'Refresh Feedcrumb')}
                      onclick={refreshFeedcrumb}
                    >
                      <svg
                        viewBox="0 0 24 24"
                        width="16"
                        height="16"
                        fill="none"
                        stroke="currentColor"
                        stroke-width="1.8"
                        stroke-linecap="round"
                        stroke-linejoin="round"
                        aria-hidden="true"><path d="M20 11a8 8 0 1 0-2 6M20 4v7h-7" /></svg
                      >
                    </button>
                    <button
                      type="button"
                      class="feedcrumb-panel-action"
                      data-feedcrumb-open-tab
                      title={L("Feedcrumb'u sekmede aç", 'Open Feedcrumb in tab')}
                      aria-label={L("Feedcrumb'u sekmede aç", 'Open Feedcrumb in tab')}
                      disabled={openingFeedcrumbTab}
                      onclick={() => void openFeedcrumbInTab()}
                    >
                      <svg
                        viewBox="0 0 24 24"
                        width="16"
                        height="16"
                        fill="none"
                        stroke="currentColor"
                        stroke-width="1.8"
                        stroke-linecap="round"
                        stroke-linejoin="round"
                        aria-hidden="true"><path d="M13 5h6v6M19 5l-9 9M19 13v6H5V5h6" /></svg
                      >
                    </button>
                  {:else if nitorelAppMode || isSidebarWebPage}
                    <button
                      type="button"
                      class="feedcrumb-panel-action"
                      data-sidebar-app-refresh
                      title={L('Paneli yenile', 'Refresh panel')}
                      aria-label={L('Paneli yenile', 'Refresh panel')}
                      onclick={refreshSidebarPage}
                    >
                      <svg
                        viewBox="0 0 24 24"
                        width="16"
                        height="16"
                        fill="none"
                        stroke="currentColor"
                        stroke-width="1.8"
                        stroke-linecap="round"
                        stroke-linejoin="round"
                        aria-hidden="true"><path d="M20 11a8 8 0 1 0-2 6M20 4v7h-7" /></svg
                      >
                    </button>
                    {#if !surfAssistantMode}
                      <button
                        type="button"
                        class="feedcrumb-panel-action"
                        data-sidebar-app-open-tab
                        title={L('Yeni sekmede aç', 'Open in new tab')}
                        aria-label={L('Yeni sekmede aç', 'Open in new tab')}
                        disabled={openingSidebarTab}
                        onclick={() => void openSidebarPageInTab()}
                      >
                        <svg
                          viewBox="0 0 24 24"
                          width="16"
                          height="16"
                          fill="none"
                          stroke="currentColor"
                          stroke-width="1.8"
                          stroke-linecap="round"
                          stroke-linejoin="round"
                          aria-hidden="true"><path d="M13 5h6v6M19 5l-9 9M19 13v6H5V5h6" /></svg
                        >
                      </button>
                    {/if}
                  {/if}
                </NavigationBarGroup>
              {/snippet}
            </NavigationBar>
          {/if}
          {#if feedcrumbMode && feedcrumbTabError}
            <p class="feedcrumb-panel-error" role="alert">{feedcrumbTabError}</p>
          {/if}
          {#if githubMode}
            <GitHubPanelTools url={$activeSidebarLocation ?? ''} />
          {/if}
          <div style="position:relative;flex:1;min-height:0;">
            {#if surfAssistantMode && useCustomChatPanel}
              <SurfCustomChat bind:this={customChatRef} />
            {:else}
              {#key viewManager.activeSidebarView.id}
                <WebContentsView
                  view={viewManager.activeSidebarView}
                  location={ViewLocation.Sidebar}
                  active
                />
              {/key}
            {/if}
          </div>
        {/if}
      </div>
    </aside>
  </div>
{/if}

<style lang="scss">
  .assistant-sidebar-tools {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    padding: 5px 8px;
    color: var(--nt-ink, light-dark(#1b1712, #efe4cf));
  }
  .assistant-context-buttons {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    min-width: 0;
    gap: 5px;
  }
  .assistant-context-buttons button {
    border: 1px solid light-dark(rgba(27, 23, 18, 0.22), rgba(239, 228, 207, 0.28));
    color: var(--nt-ink, light-dark(#1b1712, #efe4cf));
    background: light-dark(rgba(255, 253, 248, 0.85), rgba(255, 255, 255, 0.08));
    border-radius: 7px;
    padding: 4px 10px;
    font-size: 12px;
    font-weight: 550;
    cursor: pointer;
    transition:
      background-color 120ms ease,
      border-color 120ms ease;
  }
  .assistant-context-buttons button:hover:not(:disabled) {
    background: light-dark(rgba(27, 23, 18, 0.08), rgba(255, 255, 255, 0.15));
    border-color: light-dark(rgba(27, 23, 18, 0.35), rgba(239, 228, 207, 0.45));
  }
  .assistant-context-buttons button:disabled {
    opacity: 0.5;
    cursor: default;
  }
  .assistant-context-buttons button:focus-visible {
    outline: 2px solid #c9853e;
    outline-offset: 2px;
  }
  .assistant-provider-switch {
    display: inline-flex;
    align-items: center;
    padding: 2px;
    border-radius: 8px;
    border: 1px solid light-dark(rgba(27, 23, 18, 0.22), rgba(239, 228, 207, 0.28));
    background: light-dark(rgba(255, 253, 248, 0.7), rgba(255, 255, 255, 0.06));
    gap: 2px;
    flex-shrink: 0;

    button {
      border: 0;
      background: transparent;
      color: var(--nt-ink, light-dark(#1b1712, #efe4cf));
      font: inherit;
      font-size: 11px;
      font-weight: 600;
      padding: 3px 8px;
      border-radius: 6px;
      cursor: pointer;

      &.active {
        background: var(--nt-peach, #f2c48d);
        color: #1b1712;
      }
    }
  }
  .feedcrumb-panel-action {
    display: inline-grid;
    place-items: center;
    width: 28px;
    height: 28px;
    flex-shrink: 0;
    padding: 0;
    border: 0;
    border-radius: 6px;
    background: transparent;
    color: var(--nt-ink, light-dark(#1b1712, #efe4cf));
    cursor: pointer;
    app-region: no-drag;
    &:hover {
      background: light-dark(#1b171212, #ffffff1f);
    }
    &:focus-visible {
      outline: 2px solid #c9853e;
      outline-offset: -2px;
    }
    &:disabled {
      opacity: 0.5;
      cursor: default;
    }
  }
  .feedcrumb-panel-error {
    margin: 4px 8px;
    font-size: 12px;
    color: light-dark(#9b2929, #ffb4b4);
  }

  .container {
    display: flex;
    position: relative;
    width: var(--sidebarWidth);
    flex-shrink: 0;
    --fold-width: 0.5rem;
    color: var(--nt-ink, light-dark(#1b1712, #efe4cf));

    //&::before {
    //  content: '';
    //  position: absolute;
    //  z-index: 3;
    //  pointer-events: none;
    //  top: 0;
    //  left: 0;
    //  bottom: 0;
    //  width: var(--fold-width);
    //  background: linear-gradient(to bottom, rgba(235, 230, 221, 1) 0%, #fff 10%);

    //  --darkness: 240;
    //  background: linear-gradient(
    //    to right,
    //    rgba(255, 255, 255, 1) 0%,
    //    rgba(var(--darkness), var(--darkness), var(--darkness), 1) 50%,
    //    rgba(255, 255, 255, 1) 100%
    //  );
    //  background: linear-gradient(
    //    to right,
    //    rgba(255, 255, 255, 0) 20%,
    //    rgba(var(--darkness), var(--darkness), var(--darkness), 1) 50%,
    //    rgba(255, 255, 255, 0) 80%
    //  );
    //}
    //&::after {
    //  content: '';
    //  position: absolute;
    //  z-index: 0;
    //  pointer-events: none;
    //  top: 0;
    //  left: 0;
    //  bottom: 0;
    //  width: var(--fold-width);

    //  background: rgba(255, 255, 255, 1);
    //  box-shadow:
    //    //0 -0.5px 1px 0 rgba(235, 230, 221, 1) inset,
    //    //0 1px 1px 0 #fff inset,
    //    0 -3px 1px 0 rgba(27, 23, 18, 0.025),
    //    0 -2px 1px 0 rgba(27, 23, 18, 0.01),
    //    0 -1px 1px 0 rgba(27, 23, 18, 0.03);
    //}
  }
  .resize-handle {
    flex-shrink: 0;
    position: relative;
    width: var(--fold-width);
    cursor: ew-resize;
    user-select: none;
    -webkit-user-select: none;
    -moz-user-select: none;
    -ms-user-select: none;

    &::before {
      content: '';
      z-index: 5;
      position: absolute;
      left: calc(50%);
      top: 50%;
      height: 30%;
      width: 3px;
      transform: translate(-50%, -50%);
      background: transparent;
      border-radius: 20px;
      transition: background 123ms ease-out;
    }

    &:hover::before {
      background: light-dark(
        var(--overlay-strong, rgba(27, 23, 18, 0.25)),
        var(--overlay-strong-dark, rgba(27, 23, 18, 0.6))
      );
    }

    &:active::before,
    &[data-resizing='true']::before {
      background: light-dark(
        var(--overlay-modal, rgba(27, 23, 18, 0.5)),
        var(--overlay-modal-dark, rgba(27, 23, 18, 0.7))
      );
      width: 4px;
    }
  }
  .agenda-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 0.35rem 0.4rem;
    color: var(--nt-ink, light-dark(#1b1712, #efe4cf));

    :global(button) {
      gap: 0.4rem;
    }
  }

  .agenda-bar-left {
    display: flex;
    align-items: center;
    gap: 0.35rem;
  }

  .sidebar-collapse-btn {
    display: inline-flex;
    align-items: center;
    gap: 0.32rem;
    height: 28px;
    padding: 0 0.6rem;
    border-radius: 8px;
    border: 1px solid light-dark(rgba(27, 23, 18, 0.2), rgba(239, 228, 207, 0.28));
    background: light-dark(rgba(255, 253, 248, 0.85), rgba(255, 255, 255, 0.08));
    color: var(--nt-ink, light-dark(#1b1712, #efe4cf));
    font: inherit;
    font-size: 0.8rem;
    font-weight: 600;
    cursor: pointer;
    app-region: no-drag;

    &:hover {
      background: light-dark(#1b171212, #ffffff1f);
      border-color: light-dark(rgba(27, 23, 18, 0.34), rgba(239, 228, 207, 0.42));
    }

    &:focus-visible {
      outline: 2px solid #c9853e;
      outline-offset: -2px;
    }
  }

  .agenda-wrap {
    flex: 1;
    min-height: 0;
    padding: 0 0.4rem 0.4rem 0;
  }

  .multi-tab-picker {
    margin: 0.25rem 0.4rem 0.35rem 0;
    padding: 0.55rem 0.65rem;
    border-radius: 10px;
    border: 1px solid light-dark(rgba(27, 23, 18, 0.2), rgba(239, 228, 207, 0.24));
    background: var(--nt-card, light-dark(#fffdf8, #26221c));
    color: var(--nt-ink, light-dark(#1b1712, #efe4cf));
    display: flex;
    flex-direction: column;
    gap: 0.4rem;
    font-size: 0.78rem;
  }

  .multi-tab-picker-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.4rem;
  }

  .multi-tab-picker-list {
    display: flex;
    flex-direction: column;
    gap: 0.28rem;
    max-height: 150px;
    overflow-y: auto;
  }

  .multi-tab-item {
    display: flex;
    align-items: center;
    gap: 0.45rem;
    cursor: pointer;

    span {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
  }

  .multi-tab-picker-foot {
    display: flex;
    justify-content: flex-end;
  }

  .mini-pill {
    padding: 3px 9px;
    border-radius: 7px;
    border: 1px solid color-mix(in srgb, currentColor 24%, transparent);
    background: transparent;
    color: inherit;
    font: inherit;
    font-size: 0.76rem;
    font-weight: 600;
    cursor: pointer;

    &.primary {
      background: var(--nt-peach, #f2c48d);
      color: #1b1712;
      border-color: #1b1712;
    }

    &:disabled {
      opacity: 0.48;
      cursor: default;
    }
  }

  aside {
    display: flex;
    width: 100%;
    color: var(--nt-ink, light-dark(#1b1712, #efe4cf));

    .sidebar-content {
      display: flex;
      flex-direction: column;
      width: 100%;
    }

    //transition: width 20034ms ease-out;
    transition-property: width, display;
    transition-duration: 123ms;
    transition-timing-function: ease-out;
    interpolate-size: allow-keywords;
  }
</style>
