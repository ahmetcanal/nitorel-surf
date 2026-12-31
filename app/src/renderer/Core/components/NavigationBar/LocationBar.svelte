<script lang="ts">
  // https://www.electronjs.org/docs/latest/api/web-contents
  import { useBrowser } from '@deta/services/browser'
  import { useConfig } from '@deta/services'
  import { useResourceManager } from '@deta/services/resources'
  import { useTabs } from '@deta/services/tabs'
  import type { SurfCollectionsSnapshot } from '@deta/services/ipc'
  import Overlay from '../Overlays/Overlay.svelte'
  import {
    extractHostnamePrefixForHistory,
    formatMarkdownLink,
    rankAddressCompletions,
    rankOmniboxMatches,
    type AddressCompletionCandidate
  } from './addressAutocomplete'
  import {
    useViewManager,
    ViewManagerEmitterNames,
    WebContents,
    WebContentsEmitterNames,
    WebContentsView,
    WebContentsViewEmitterNames
  } from '@deta/services/views'
  import {
    clickOutside,
    copyToClipboard,
    isInternalRendererURL,
    parseStringIntoBrowserLocation,
    truncate,
    useDebounce,
    useLogScope
  } from '@deta/utils'
  import Breadcrumb from './Breadcrumb.svelte'
  import { fromStore, writable } from 'svelte/store'
  import { appLanguage, pickLang } from '@deta/utils/i18n'
  import { contextMenu, RisoText, RisoTextController, type CtxItem } from '@deta/ui'

  const langState = fromStore(appLanguage)
  const L = (tr: string, en: string) => pickLang(tr, en, langState.current)
  import { Icon } from '@deta/icons'
  import { cubicOut, expoOut } from 'svelte/easing'
  import { Tween } from 'svelte/motion'
  import { onMount, tick } from 'svelte'
  import { SvelteMap } from 'svelte/reactivity'
  import { type Fn, ViewType } from '@deta/types'

  let {
    view,
    readonly = false,
    isEditingUrl = $bindable(false)
  }: {
    view: WebContentsView
    readonly?: boolean
    isEditingUrl?: boolean
  } = $props()

  const log = useLogScope('LocationBar')
  const browser = useBrowser()
  const config = useConfig()
  const resourceManager = useResourceManager()
  const tabsService = useTabs()
  const viewManager = useViewManager()
  let searchSuggestionsEnabled = $state(false)

  const viewTitle = $derived(view.title)
  const viewTypeData = $derived(view.typeData)
  const viewLocation = $derived(view.url ?? writable(''))
  const viewURL = $derived($viewLocation !== '' ? new URL($viewLocation) : null)
  const isActiveLocationInternalRenderer = $derived(isInternalRendererURL(viewURL))
  const activeHostname = $derived(viewURL ? viewURL.host : null)
  const hostnameText = $derived(
    !isActiveLocationInternalRenderer ? truncate(activeHostname, 36) : null
  )

  const titleText = $derived.by(() => {
    if ($viewTypeData.type === ViewType.Page) {
      return truncate($viewTitle.length > 0 ? `/ ${$viewTitle}` : '', 69)
    }

    if ($viewTypeData.type === ViewType.Notebook || $viewTypeData.type === ViewType.NotebookHome) {
      if ($viewTitle.startsWith('surf://')) {
        return $viewTypeData.type === ViewType.NotebookHome
          ? 'Nitorel Surf'
          : L('Defter', 'Notebook')
      }

      return truncate($viewTitle, 69)
    }

    if ($viewTypeData.type === ViewType.Resource) {
      if ($viewTypeData.raw) {
        if (!isActiveLocationInternalRenderer) {
          return 'Resource'
        }

        if (isActiveLocationInternalRenderer.href.startsWith('surf://')) {
          return 'Resource'
        }

        return truncate(isActiveLocationInternalRenderer.href, 69)
      }

      if ($viewTitle.startsWith('surf://')) {
        return 'Resource'
      }

      return truncate($viewTitle, 69)
    }

    return truncate($viewTitle, 69)
  })

  // Input editing, inline web address autocomplete & live search suggestions
  type DropdownEntry =
    | { kind: 'tab'; tabId: string; label: string; url: string }
    | { kind: 'bookmark'; label: string; url: string }
    | { kind: 'url'; label: string; url: string }
    | { kind: 'search'; label: string; query: string }

  let inputEl = $state() as HTMLInputElement
  let inputValue: string = $derived(sanitizeLocationInput($viewLocation))
  let typedPrefix = $state('')
  let completionCandidates = $state<AddressCompletionCandidate[]>([])
  let completionIndex = $state(0)
  let collectionUrls = $state<string[]>([])
  let collectionBookmarks = $state<{ title: string; url: string }[]>([])
  let searchSuggestions = $state<string[]>([])
  let selectedDropdownIndex = $state(-1)
  let suggestBounds = $state({ x: 120, y: 48, width: 480, height: 280 })
  let autocompleteSeq = 0
  let suggestSeq = 0
  let suggestTimer: ReturnType<typeof setTimeout> | null = null
  let copiedLocation = $state(false)
  let copiedLocationTimer: ReturnType<typeof setTimeout> | null = null
  let pointerDownInLocation = false

  function navigateRawInput(rawInput: string) {
    const raw = rawInput.trim()
    if (!raw) return
    const targetUrl = parseStringIntoBrowserLocation(raw) || browser.getSearchUrl(raw)
    resetAutocomplete()
    isEditingUrl = false
    if (view.leavesLockedSite(targetUrl)) {
      inputValue = view.urlValue
      if (inputEl) inputEl.value = view.urlValue
      tabsService.create(targetUrl, { active: true, activate: true })
      return
    }
    view.webContents.loadURL(targetUrl, true)
  }

  function getCopyableUrl(): string {
    const raw = isEditingUrl ? (inputEl?.value ?? inputValue) : sanitizeLocationInput($viewLocation)
    return raw.trim()
  }

  function copyLocationUrl() {
    const target = getCopyableUrl()
    if (!target) return
    void copyToClipboard(target)
    copiedLocation = true
    if (copiedLocationTimer) clearTimeout(copiedLocationTimer)
    copiedLocationTimer = setTimeout(() => {
      copiedLocation = false
      copiedLocationTimer = null
    }, 1200)
  }

  function handleLocationOutsideClick() {
    if (pointerDownInLocation) {
      pointerDownInLocation = false
      return
    }
    isEditingUrl = false
  }

  async function buildLocationDisplayContextItems(): Promise<CtxItem[]> {
    const url = sanitizeLocationInput($viewLocation).trim()
    const pageTitle = ($viewTitle ?? '').trim()
    const items: CtxItem[] = [
      {
        type: 'action',
        text: L('Adresi kopyala', 'Copy URL'),
        icon: 'copy',
        disabled: !url,
        action: () => {
          if (url) void copyToClipboard(url)
        }
      },
      {
        type: 'action',
        text: L('Markdown bağlantısı kopyala', 'Copy Markdown link'),
        icon: 'link',
        disabled: !url,
        action: () => {
          const md = formatMarkdownLink(pageTitle, url)
          if (md) void copyToClipboard(md)
        }
      }
    ]
    if (!readonly) {
      try {
        const clip = ((await window.api?.readClipboardText?.()) ?? '').trim()
        if (clip) {
          const isUrl = Boolean(parseStringIntoBrowserLocation(clip))
          items.push({
            type: 'action',
            text: isUrl
              ? L('Yapıştır ve git', 'Paste and go')
              : L('Yapıştır ve ara', 'Paste and search'),
            icon: 'arrow.right',
            action: () => navigateRawInput(clip)
          })
        }
      } catch {
        // Clipboard access is best-effort
      }
      items.push({
        type: 'action',
        text: L('Adresi düzenle', 'Edit URL'),
        icon: 'edit',
        action: () => {
          isEditingUrl = true
        }
      })
    }
    return items
  }

  const dropdownItems = $derived.by<DropdownEntry[]>(() => {
    const raw = typedPrefix.trim()
    if (!isEditingUrl || !raw) return []
    const out: DropdownEntry[] = []
    const seenUrls: string[] = []
    const seenLabels: string[] = []

    const activeTabId = tabsService.activeTabValue?.id ?? null
    const omnibox = rankOmniboxMatches(raw, {
      activeTabId,
      openTabs: tabsService.tabs.map((t) => ({
        id: t.id,
        title: t.title,
        url: t.view?.urlValue ?? ''
      })),
      bookmarks: collectionBookmarks
    })

    for (const match of omnibox) {
      const urlKey = match.url.toLowerCase()
      if (seenUrls.includes(urlKey)) continue
      seenUrls.push(urlKey)
      seenLabels.push(match.label.toLocaleLowerCase('tr'))
      if (match.kind === 'tab') {
        out.push({ kind: 'tab', tabId: match.tabId, label: match.label, url: match.url })
      } else if (match.kind === 'bookmark') {
        out.push({ kind: 'bookmark', label: match.label, url: match.url })
      } else {
        out.push({ kind: 'url', label: match.label, url: match.url })
      }
    }

    for (const c of completionCandidates.slice(0, 3)) {
      const urlKey = c.url.toLowerCase()
      const labelKey = c.inlineText.toLowerCase()
      if (seenUrls.includes(urlKey) || seenLabels.includes(labelKey)) continue
      seenUrls.push(urlKey)
      seenLabels.push(labelKey)
      out.push({ kind: 'url', label: c.inlineText, url: c.url })
    }

    for (const s of searchSuggestions.slice(0, 5)) {
      const key = s.toLocaleLowerCase('tr')
      if (seenLabels.includes(key)) continue
      seenLabels.push(key)
      out.push({ kind: 'search', label: s, query: s })
    }
    return out.slice(0, 9)
  })

  const showSuggestionsOverlay = $derived(isEditingUrl && !readonly && dropdownItems.length > 0)

  function syncSuggestBounds() {
    if (!inputEl) return
    const rect = inputEl.getBoundingClientRect()
    const width = Math.max(300, Math.min(640, Math.round(rect.width + 24)))
    const maxX = Math.max(8, window.innerWidth - width - 8)
    const x = Math.max(8, Math.min(Math.round(rect.left - 8), maxX))
    const y = Math.max(32, Math.round(rect.bottom + 6))
    const rowCount = Math.max(1, dropdownItems.length)
    const height = Math.min(340, rowCount * 38 + 20)
    suggestBounds = { x, y, width, height }
  }

  $effect(() => {
    if (showSuggestionsOverlay) {
      syncSuggestBounds()
    }
  })

  function restoreInputFocusPreservingSelection() {
    if (!isEditingUrl || !inputEl) return
    const start = inputEl.selectionStart
    const end = inputEl.selectionEnd
    window.focus()
    inputEl.focus({ preventScroll: true })
    if (start !== null && end !== null) {
      inputEl.setSelectionRange(start, end)
    }
  }

  function applyInlineCompletion(prefix: string, candidate: AddressCompletionCandidate | null) {
    if (!inputEl || !isEditingUrl) return
    if (!candidate) {
      inputValue = prefix
      return
    }
    inputValue = candidate.inlineText
    inputEl.value = candidate.inlineText
    inputEl.setSelectionRange(prefix.length, candidate.inlineText.length)
  }

  function resetAutocomplete() {
    autocompleteSeq += 1
    suggestSeq += 1
    if (suggestTimer) {
      clearTimeout(suggestTimer)
      suggestTimer = null
    }
    typedPrefix = ''
    completionCandidates = []
    completionIndex = 0
    searchSuggestions = []
    selectedDropdownIndex = -1
  }

  function scheduleSearchSuggestions(rawTyped: string) {
    if (suggestTimer) {
      clearTimeout(suggestTimer)
      suggestTimer = null
    }
    const seq = ++suggestSeq
    const trimmed = rawTyped.trim()
    if (!trimmed || !searchSuggestionsEnabled) {
      searchSuggestions = []
      selectedDropdownIndex = -1
      return
    }
    suggestTimer = setTimeout(() => {
      suggestTimer = null
      const api = window.api as unknown as {
        getSearchSuggestions?: (q: string) => Promise<string[]>
      }
      const fetchFn =
        typeof api?.getSearchSuggestions === 'function'
          ? api.getSearchSuggestions(trimmed)
          : browser.getSearchSuggestions(trimmed)
      void fetchFn
        .then((items) => {
          if (seq !== suggestSeq || !isEditingUrl || typedPrefix.trim() !== trimmed) return
          searchSuggestions = Array.isArray(items) ? items : []
          selectedDropdownIndex = -1
          syncSuggestBounds()
        })
        .catch(() => {
          if (seq === suggestSeq) searchSuggestions = []
        })
    }, 130)
  }

  function selectDropdownEntry(entry: DropdownEntry) {
    resetAutocomplete()
    isEditingUrl = false
    if (entry.kind === 'tab') {
      void tabsService.setActiveTab(entry.tabId, true)
      return
    }
    const targetUrl = entry.kind === 'search' ? browser.getSearchUrl(entry.query) : entry.url
    if (view.leavesLockedSite(targetUrl)) {
      inputValue = view.urlValue
      if (inputEl) inputEl.value = view.urlValue
      tabsService.create(targetUrl, { active: true, activate: true })
      return
    }
    view.webContents.loadURL(targetUrl, true)
  }

  function getOpenTabUrls(): string[] {
    return tabsService.tabs
      .map((t) => t.view?.urlValue ?? '')
      .filter((u) => /^https?:\/\//i.test(u))
  }

  function updateAutocomplete(rawTyped: string, allowInlineApply: boolean) {
    const seq = ++autocompleteSeq
    typedPrefix = rawTyped
    selectedDropdownIndex = -1
    scheduleSearchSuggestions(rawTyped)

    if (!allowInlineApply || !rawTyped || /\s/.test(rawTyped)) {
      completionCandidates = []
      completionIndex = 0
      return
    }

    const openTabUrls = getOpenTabUrls()
    const syncCandidates = rankAddressCompletions(rawTyped, {
      collectionUrls,
      openTabUrls
    })
    completionCandidates = syncCandidates
    completionIndex = 0
    if (syncCandidates.length > 0) {
      applyInlineCompletion(rawTyped, syncCandidates[0])
    }

    const hostPrefix = extractHostnamePrefixForHistory(rawTyped)
    if (hostPrefix.length >= 1) {
      void resourceManager
        .searchHistoryEntriesByHostnamePrefix(hostPrefix)
        .then((historyEntries) => {
          if (seq !== autocompleteSeq || !isEditingUrl || typedPrefix !== rawTyped) return
          if (!Array.isArray(historyEntries) || historyEntries.length === 0) return
          const merged = rankAddressCompletions(rawTyped, {
            collectionUrls,
            openTabUrls: getOpenTabUrls(),
            historyEntries
          })
          if (merged.length === 0) return
          completionCandidates = merged
          completionIndex = 0
          if (inputEl && inputEl.selectionStart === rawTyped.length) {
            applyInlineCompletion(rawTyped, merged[0])
          }
        })
        .catch((err) => {
          console.error('[LocationBar] history lookup for autocomplete failed', err)
        })
    }
  }

  const hostnameTextController = new RisoTextController({
    rasterDensity: {
      start: 5,
      duration: 400,
      delay: 0,
      easing: cubicOut
    },
    rasterFill: {
      start: 0.4,
      duration: 700,
      delay: 0,
      easing: cubicOut
    },
    textBleed: {
      start: 0.4,
      duration: 450,
      delay: 0,
      easing: cubicOut
    }
  })

  // View Tracking
  interface ViewState {
    isLoading: boolean
    loadingProgress: Tween<number>
    textController: RisoTextController
    unsubs: Fn[]
    flowTimers: NodeJS.Timeout[]
  }
  const viewStates = new SvelteMap<string, ViewState>()
  const activeViewState = $derived(viewStates.get(view.id))

  const isNewTabLocation = $derived($viewTypeData.type === ViewType.NotebookHome)

  function sanitizeLocationInput(value: string): string {
    if (isNewTabLocation) return ''
    if (isInternalRendererURL(value)) {
      const url = isInternalRendererURL(value)
      return url.toString().replace(/\/+$/, '')
    }
    return value
  }

  function handleLocationInput(e: InputEvent) {
    e.preventDefault()
    const target = e.target as HTMLInputElement
    const nextValue = target.value
    inputValue = nextValue

    const inputType = e.inputType ?? ''
    const isDeletion =
      inputType.startsWith('delete') || inputType === 'historyUndo' || inputType === 'historyRedo'
    const caretAtEnd =
      target.selectionStart === nextValue.length && target.selectionEnd === nextValue.length

    updateAutocomplete(nextValue, !isDeletion && caretAtEnd)
  }

  function handleLocationKeydown(e: KeyboardEvent) {
    if (e.key === 'Enter') {
      e.preventDefault()
      e.stopPropagation()
      if (selectedDropdownIndex >= 0 && selectedDropdownIndex < dropdownItems.length) {
        selectDropdownEntry(dropdownItems[selectedDropdownIndex])
        return
      }
      handleSubmit()
      resetAutocomplete()
      isEditingUrl = false
      return
    }

    if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      resetAutocomplete()
      isEditingUrl = false
      return
    }

    if (
      (e.key === 'Tab' || e.key === 'ArrowRight') &&
      inputEl &&
      inputEl.selectionStart !== null &&
      inputEl.selectionEnd !== null &&
      inputEl.selectionEnd > inputEl.selectionStart &&
      inputEl.selectionEnd === inputEl.value.length
    ) {
      e.preventDefault()
      e.stopPropagation()
      const accepted = inputEl.value
      inputValue = accepted
      typedPrefix = accepted
      inputEl.setSelectionRange(accepted.length, accepted.length)
      completionCandidates = []
      completionIndex = 0
      return
    }

    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (dropdownItems.length > 0) {
        e.preventDefault()
        e.stopPropagation()
        const delta = e.key === 'ArrowDown' ? 1 : -1
        if (selectedDropdownIndex === -1) {
          selectedDropdownIndex = delta > 0 ? 0 : dropdownItems.length - 1
        } else {
          selectedDropdownIndex =
            (selectedDropdownIndex + delta + dropdownItems.length) % dropdownItems.length
        }
        const picked = dropdownItems[selectedDropdownIndex]
        if (picked && inputEl) {
          const nextText =
            picked.kind === 'search'
              ? picked.query
              : picked.kind === 'url'
                ? picked.label
                : picked.url
          inputValue = nextText
          inputEl.value = nextText
          inputEl.setSelectionRange(nextText.length, nextText.length)
        }
        return
      }
      if (completionCandidates.length > 1 && typedPrefix) {
        e.preventDefault()
        e.stopPropagation()
        const delta = e.key === 'ArrowDown' ? 1 : -1
        completionIndex =
          (completionIndex + delta + completionCandidates.length) % completionCandidates.length
        applyInlineCompletion(typedPrefix, completionCandidates[completionIndex])
        return
      }
    }

    e.stopPropagation()
  }

  function handleSubmit() {
    const raw = (inputEl?.value ?? inputValue).trim()
    if (!raw) return

    const url = parseStringIntoBrowserLocation(raw) || browser.getSearchUrl(raw)

    // Pinned tabs never leave their site: open other sites in a new tab.
    if (view.leavesLockedSite(url)) {
      inputValue = view.urlValue
      if (inputEl) inputEl.value = view.urlValue
      tabsService.create(url, { active: true, activate: true })
      return
    }

    view.webContents.loadURL(url, true)
  }

  function handleWCVStartLoading(view: WebContentsView) {
    //log.debug('View started loading', view.id)
    const state = viewStates.get(view.id)
    if (!state) throw new Error('View loading without state!')
    if (state.isLoading) {
      log.debug('! Skipping loading start -> view already loading', view.id)
      return
    }
    state.isLoading = true

    state.flowTimers.forEach((e) => {
      clearTimeout(e)
      clearInterval(e)
    })
    state.flowTimers.length = 0

    state.textController.reset()
    state.loadingProgress.set(0, { duration: 0 })

    state.flowTimers.push(
      setTimeout(() => {
        state.textController.t_rasterDensity.target = 1.55
        state.textController.t_rasterFill.target = 0.45
      }, 75),
      setTimeout(() => {
        state.loadingProgress.target = 0.35
      }, 400),
      setTimeout(() => {
        state.loadingProgress.target = 0.55
      }, 1000),
      setTimeout(() => {
        const interval = setInterval(() => {
          // Exponential decay
          state.loadingProgress.target += (1 - state.loadingProgress.target) * 0.04
          if (state.loadingProgress.target > 0.98) {
            clearInterval(interval)
          }
        }, 20)
        state.flowTimers.push(interval)
      }, 1300)
    )
  }
  function handleWCVStopLoading(view: WebContentsView) {
    //log.debug('View stopped loading', view.id)
    const state = viewStates.get(view.id)
    if (!state) throw new Error('View loading without state!')
    if (!state.isLoading) {
      log.debug('! Skipping loading stop -> view not loading', view.id)
      return
    }

    state.flowTimers.forEach((e) => {
      clearTimeout(e)
      clearInterval(e)
    })
    state.flowTimers.length = 0
    state.loadingProgress.target = 1

    // experiment with this maybe
    //state.flowTimers.push(
    //  setTimeout(() => {
    //    state.textController.t_textBleed.target = 0
    //    // state.textController.t_rasterDensity.target = 1.55
    //    // state.textController.t_rasterFill.target = 0.45

    //  }, 200)
    //)
    state.textController.t_textBleed.target = 0
    state.textController.t_rasterDensity.target = 1.55
    //state.textController.t_rasterFill.target = 0.45
    state.textController.t_rasterFill.target = 0.6

    state.isLoading = false
  }

  const handleDidNavigate = useDebounce((view) => {
    handleWCVStopLoading(view)
  }, 100)

  function handleViewChanged(view: WebContentsView) {
    if (viewStates.has(view.id)) return
    log.debug('Tracking new viewState ', view.id)

    if (!view.webContents) return // throw new Error('Cannot track view withotu webContents in LocationBar!')

    const unsubs = [
      view.on(WebContentsViewEmitterNames.MOUNTED, (webContents: WebContents) => {
        //log.debug(view.id + ' | View mounted')
        handleWCVStartLoading(webContents.view)
      }),
      //view.webContents?.on(WebContentsEmitterNames.DID_START_LOADING, () =>
      //  log.debug(view.id + ' | Loading')
      //),
      //view.webContents?.on(WebContentsEmitterNames.DID_START_LOADING, () =>
      //  log.debug(view.id + ' | DONE Loading')
      //),
      view.webContents?.on(WebContentsEmitterNames.WILL_NAVIGATE, () => {
        //log.debug(view.id + ' | will navigate')
        handleWCVStartLoading(view)
      }),
      view.webContents?.on(WebContentsEmitterNames.DID_NAVIGATE, async () => {
        //log.debug(view.id + ' | DID navigate')
        //handleDidNavigate(view)
        handleWCVStartLoading(view)
      }),
      view.webContents?.on(WebContentsEmitterNames.DOM_READY, async () => {
        //log.debug(view.id + ' | DOM READY')
        handleDidNavigate(view)
      })
      // TODO: (maxu): figure out in page navigation
      //view.webContents?.on(WebContentsEmitterNames.DID_NAVIGATE_IN_PAGE, async () => {
      //  log.debug(view.id + ' | DID navigate in page')
      //  handleWCVStartLoading(view)
      //})
    ]

    viewStates.set(view.id, {
      isLoading: false,
      loadingProgress: new Tween(1, { duration: 500, easing: expoOut }),
      textController: new RisoTextController({
        rasterDensity: {
          //start: 10,
          start: 2,
          duration: 900, // 600
          delay: 0,
          easing: cubicOut
        },
        rasterFill: {
          start: 0.65,
          duration: 350,
          delay: 0,
          easing: cubicOut
        },
        textBleed: {
          //start: 0.54,
          start: 0.4,
          duration: 175,
          delay: 0,
          easing: expoOut
        }
      }),
      unsubs,
      flowTimers: []
    })

    handleWCVStartLoading(view)
  }

  $effect(() => {
    window.api?.setLocationBarEditing?.(isEditingUrl)
    // Autofocus and select when editing
    if (isEditingUrl) {
      resetAutocomplete()
      window.api?.focusMainRenderer?.()
      tick().then(() => {
        if (!isEditingUrl || !inputEl) return
        inputEl.focus({ preventScroll: true })
        inputEl.select()
      })
    }

    // Reset when exiting editing state
    else {
      resetAutocomplete()
      pointerDownInLocation = false
      copiedLocation = false
      inputValue = sanitizeLocationInput($viewLocation)
    }
  })

  // This animates the hostname everytime it changes
  $effect(() => {
    if (hostnameText) {
      hostnameTextController.reset()
      hostnameTextController.t_rasterDensity.target = 1.75
      hostnameTextController.t_rasterFill.target = 0.7
      hostnameTextController.t_textBleed.target = 0.25
    }
  })
  //$effect(() => handleViewChanged(view))

  onMount(() => {
    const api = window.api as unknown as {
      surfCollectionsGet?: () => Promise<SurfCollectionsSnapshot>
      onSurfCollectionsChanged?: (cb: (snap: SurfCollectionsSnapshot) => void) => () => void
    }
    const syncCollectionUrls = (snap: SurfCollectionsSnapshot | null | undefined) => {
      if (!snap || !Array.isArray(snap.items)) return
      collectionUrls = snap.items.map((item) => item.url).filter(Boolean)
      collectionBookmarks = snap.items
        .filter((item) => Boolean(item?.url))
        .map((item) => ({ title: item.title || item.url, url: item.url }))
    }
    if (api?.surfCollectionsGet) {
      void api
        .surfCollectionsGet()
        .then(syncCollectionUrls)
        .catch((err) => {
          console.error('[LocationBar] loading collections for autocomplete failed', err)
        })
    }
    const unsubSettings = config.settings.subscribe((next) => {
      searchSuggestionsEnabled = next?.search_suggestions === true
    })
    const unsubCollections = api?.onSurfCollectionsChanged?.(syncCollectionUrls)
    const unsubPasteAndGo = window.api?.onLocationBarPasteAndGo?.((text: string) => {
      if (readonly) return
      navigateRawInput(text)
    })

    const unsubs = [
      viewManager.on(ViewManagerEmitterNames.CREATED, (view: WebContents) => {
        handleViewChanged(view.view)
      }),
      viewManager.on(ViewManagerEmitterNames.DELETED, (viewId: string) => {
        log.debug('Deleting viewState ', viewId)
        viewStates.get(viewId)?.unsubs?.forEach((f) => f())
        viewStates.get(viewId)?.flowTimers?.forEach((e) => {
          clearTimeout(e)
          clearInterval(e)
        })
        viewStates.delete(viewId)
      })
    ]
    return () => {
      if (suggestTimer) {
        clearTimeout(suggestTimer)
        suggestTimer = null
      }
      if (copiedLocationTimer) {
        clearTimeout(copiedLocationTimer)
        copiedLocationTimer = null
      }
      window.api?.setLocationBarEditing?.(false)
      unsubSettings()
      unsubCollections?.()
      unsubPasteAndGo?.()
      viewStates.values().forEach((state) => {
        state.unsubs.forEach((f) => f())
        state.flowTimers.forEach((e) => {
          clearTimeout(e)
          clearInterval(e)
        })
      })
      viewStates.clear()
      unsubs.forEach((f) => f())
    }
  })
</script>

<Breadcrumb
  active={isEditingUrl}
  asDiv={isEditingUrl}
  class="location-bar"
  disabled={readonly}
  onclick={() => {
    if (readonly || isEditingUrl) return
    isEditingUrl = true
  }}
>
  {#if isEditingUrl}
    <div
      class="location-input-wrap"
      onmousedown={() => {
        pointerDownInLocation = true
        window.addEventListener(
          'mouseup',
          () => {
            setTimeout(() => {
              pointerDownInLocation = false
            }, 0)
          },
          { once: true, capture: true }
        )
      }}
      {@attach clickOutside(handleLocationOutsideClick)}
    >
      <input
        bind:this={inputEl}
        type="text"
        value={inputValue}
        placeholder={isNewTabLocation
          ? L('Adres gir veya web’de ara…', 'Enter URL or search the web…')
          : ''}
        autocomplete="off"
        spellcheck="false"
        oninput={handleLocationInput}
        onkeydown={handleLocationKeydown}
      />
      {#if inputValue.trim().length > 0}
        <button
          type="button"
          class="location-copy-btn"
          class:copied={copiedLocation}
          data-location-copy-btn
          title={copiedLocation
            ? L('Adres kopyalandı', 'URL copied')
            : L('Adresi kopyala', 'Copy URL')}
          aria-label={copiedLocation
            ? L('Adres kopyalandı', 'URL copied')
            : L('Adresi kopyala', 'Copy URL')}
          onmousedown={(e) => {
            e.preventDefault()
            e.stopPropagation()
          }}
          onclick={(e) => {
            e.preventDefault()
            e.stopPropagation()
            copyLocationUrl()
          }}
        >
          <Icon name={copiedLocation ? 'check' : 'copy'} size="14px" />
        </button>
      {/if}
    </div>
  {:else}
    <div
      class="location-display"
      {@attach contextMenu({
        key: '_location-bar',
        canOpen: !readonly || sanitizeLocationInput($viewLocation).trim().length > 0,
        items: buildLocationDisplayContextItems
      })}
    >
      {#if hostnameText}
        <div class="hostname">
          <span style="opacity: 0;">{hostnameText}</span>
          <RisoText
            text={hostnameText}
            incBleed={0.75}
            textBleed={0.25}
            rasterDensity={1.75}
            rasterFill={0.7}
            animationController={hostnameTextController}
          />
        </div>
      {/if}
      {#if titleText && activeViewState}
        <div
          class="title"
          style:--progress={`${activeViewState.loadingProgress.current * 100}%`}
          class:done={activeViewState.loadingProgress.current >= 1}
        >
          <span>{titleText}</span>
          <!--
            NOTE: This key is ensuring no weird inbetween states.. should work
                  without but let's be sure!
          -->
          {#key activeViewState}
            <RisoText
              text={titleText}
              incBleed={1}
              textBleed={0.225}
              rasterDensity={1.55}
              rasterFill={0.45}
              animationController={activeViewState.textController}
            />
          {/key}
        </div>
      {/if}
    </div>
  {/if}
</Breadcrumb>

{#if showSuggestionsOverlay}
  <Overlay
    bounds={suggestBounds}
    autofocus={false}
    dismissOnWindowClick={false}
    onReady={restoreInputFocusPreservingSelection}
  >
    <div
      class="suggest-dropdown"
      role="listbox"
      aria-label={L('Arama ve adres önerileri', 'Search and URL suggestions')}
      data-search-suggestions
    >
      {#each dropdownItems as item, idx (`${item.kind}:${item.kind === 'search' ? item.query : item.url}:${item.label}`)}
        <button
          type="button"
          role="option"
          aria-selected={idx === selectedDropdownIndex}
          class="suggest-row"
          class:active={idx === selectedDropdownIndex}
          onmousedown={(e) => {
            e.preventDefault()
            e.stopPropagation()
            selectDropdownEntry(item)
          }}
          onmouseenter={() => (selectedDropdownIndex = idx)}
        >
          <span class="suggest-icon" aria-hidden="true">
            {#if item.kind === 'tab'}
              <Icon name="arrow.right" size="14px" />
            {:else if item.kind === 'bookmark'}
              <Icon name="bookmark" size="14px" />
            {:else if item.kind === 'url'}
              <svg
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
              >
                <circle cx="12" cy="12" r="9" />
                <path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18" />
              </svg>
            {:else}
              <svg
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
              >
                <circle cx="11" cy="11" r="7" />
                <path d="m20 20-3.5-3.5" />
              </svg>
            {/if}
          </span>
          <span class="suggest-label">{item.label}</span>
          <span class="suggest-kind">
            {item.kind === 'tab'
              ? L('Sekmeye geç', 'Switch to tab')
              : item.kind === 'bookmark'
                ? L('Yer imi', 'Bookmark')
                : item.kind === 'url'
                  ? L('Adres', 'URL')
                  : L('Ara', 'Search')}
          </span>
        </button>
      {/each}
    </div>
  </Overlay>
{/if}

<style lang="scss">
  :global(.location-bar) {
    width: 100%;
    flex: 1;
    flex-shrink: 1;
    font-family: 'Inter', sans-serif;
    min-width: 0;
    overflow: hidden;
  }

  .hostname,
  .title {
    position: relative;
    min-width: 0;
    overflow: hidden;
    display: flex;
    align-items: center;
    mix-blend-mode: darken;

    @media (prefers-color-scheme: dark) {
      mix-blend-mode: lighten;

      :global(svg.riso) {
        --riso-m: rgb(214, 151, 157) !important;
      }
    }

    span {
      font-family: 'Inter', sans-serif;
      letter-spacing: 0.014rem;
      margin-bottom: 1.25px;
      -webkit-font-smoothing: antialiased;
      mask-image: linear-gradient(
        to right,
        transparent calc(var(--progress) + 0.05rem) #1b1712 var(--progress)
      );
      min-width: 0;
      overflow: hidden;
      white-space: nowrap;
      text-overflow: ellipsis;
    }

    :global(svg.riso) {
      font-family: 'Inter', sans-serif;
      letter-spacing: 0.1rem;
      position: absolute;
      inset: 0;
      padding-top: 1.5px;
    }
  }

  .title {
    flex-shrink: 1;
    min-width: 0;
    display: flex;
    align-items: center;

    span {
      opacity: 0.1;
      min-width: 0;
      overflow: hidden;
      white-space: nowrap;
      text-overflow: ellipsis;
    }

    :global(svg.riso) {
      transition: opacity 187ms ease-out;
      opacity: 0.75;
      font-family: 'Inter', sans-serif;
      mask-image: linear-gradient(
        to right,
        light-dark(#1b1712, #fff) var(--progress),
        transparent calc(var(--progress) + 0.05rem)
      );
    }

    &.done {
      span {
        opacity: 0.75;
        color: light-dark(var(--on-surface, #48443e), var(--on-surface-dark, #d5d0c7));
      }
      :global(svg.riso) {
        opacity: 0;
      }
    }
  }
  .location-display {
    display: flex;
    align-items: center;
    gap: 0.25rem;
    width: 100%;
    min-width: 0;
    overflow: hidden;
  }

  .location-input-wrap {
    display: flex;
    align-items: center;
    gap: 4px;
    width: 100%;
    min-width: 0;
    app-region: no-drag;
  }

  input {
    flex: 1;
    min-width: 0;
    width: 100%;
    outline: none !important;
    background: none;
    user-select: text;
    -webkit-user-select: text;
    cursor: text;
    app-region: no-drag;
  }

  .location-copy-btn {
    flex-shrink: 0;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 22px;
    height: 22px;
    padding: 0;
    border: 0;
    border-radius: 6px;
    background: transparent;
    color: inherit;
    opacity: 0.72;
    cursor: pointer;
    app-region: no-drag;

    &:hover {
      opacity: 1;
      background: light-dark(rgba(27, 23, 18, 0.08), rgba(255, 255, 255, 0.12));
    }

    &.copied {
      opacity: 1;
      color: light-dark(#2a7d4f, #6ee7b7);
    }
  }

  .suggest-dropdown {
    display: flex;
    flex-direction: column;
    gap: 2px;
    padding: 6px;
    border-radius: 12px;
    border: 1px solid light-dark(rgba(27, 23, 18, 0.18), rgba(244, 238, 227, 0.18));
    background: light-dark(#fffdf9, #221e1a);
    color: light-dark(#1b1712, #f4eee3);
    box-shadow: 0 10px 28px light-dark(rgba(27, 23, 18, 0.16), rgba(0, 0, 0, 0.45));
    font-family: 'Inter', system-ui, sans-serif;
    font-size: 13px;
    width: 100%;
    box-sizing: border-box;
  }

  .suggest-row {
    display: flex;
    align-items: center;
    gap: 8px;
    width: 100%;
    padding: 7px 10px;
    border: 0;
    border-radius: 8px;
    background: transparent;
    color: inherit;
    font: inherit;
    text-align: left;
    cursor: pointer;

    &:hover,
    &.active {
      background: light-dark(#f2e4ce, rgba(242, 196, 141, 0.16));
    }
  }

  .suggest-icon {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
    opacity: 0.65;
  }

  .suggest-label {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .suggest-kind {
    flex-shrink: 0;
    font-size: 11px;
    opacity: 0.55;
  }
</style>
