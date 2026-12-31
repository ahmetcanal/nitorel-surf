<svelte:options runes={true} />

<script lang="ts">
  import { onDestroy, tick } from 'svelte'
  import { fromStore } from 'svelte/store'
  import { appLanguage, pickLang } from '@deta/utils/i18n'
  import { type WebContentsView } from '@deta/services/views'
  import { formatFindMatchCounter, isStaleFindResult } from './findInPageState'

  const langState = fromStore(appLanguage)
  const L = (tr: string, en: string) => pickLang(tr, en, langState.current)

  let {
    view,
    open = false,
    onClose
  }: {
    view: WebContentsView
    open?: boolean
    onClose: () => void
  } = $props()

  let inputEl: HTMLInputElement | undefined = $state()
  let query = $state('')
  let matchCase = $state(false)
  let totalMatches = $state(0)
  let activeMatchOrdinal = $state(0)
  let hasResult = $state(false)
  let lastRequestId = 0
  let previousView: WebContentsView | null = null

  const counterText = $derived(
    formatFindMatchCounter(query, totalMatches, activeMatchOrdinal, hasResult)
  )
  const noMatches = $derived(query.length > 0 && hasResult && totalMatches === 0)

  async function runFind(findNext: boolean, forward: boolean) {
    const wc = view?.webContents
    if (!wc) return

    if (!query) {
      lastRequestId = 0
      totalMatches = 0
      activeMatchOrdinal = 0
      hasResult = false
      view.foundInPageResult.set(null)
      await wc.stopFindInPage('clearSelection').catch(() => {})
      return
    }

    try {
      const requestId = await wc.findInPage(query, {
        forward,
        findNext,
        matchCase
      })
      if (typeof requestId === 'number' && requestId > 0) {
        lastRequestId = requestId
      }
    } catch {
      // Ignore transient view destruction errors during tab switch/close.
    }
  }

  export async function focusInput() {
    await tick()
    inputEl?.focus()
    inputEl?.select()
    requestAnimationFrame(() => {
      inputEl?.focus()
      inputEl?.select()
    })
    if (query) {
      void runFind(false, true)
    }
  }

  export function findNext() {
    if (!query) {
      void focusInput()
      return
    }
    void runFind(true, true)
  }

  export function findPrevious() {
    if (!query) {
      void focusInput()
      return
    }
    void runFind(true, false)
  }

  export function clearAndClose() {
    const targetView = view
    lastRequestId = 0
    totalMatches = 0
    activeMatchOrdinal = 0
    hasResult = false
    if (targetView) {
      targetView.foundInPageResult.set(null)
      void targetView.webContents?.stopFindInPage('clearSelection').catch(() => {})
    }
    onClose()
    void targetView?.webContents?.focus().catch(() => {})
  }

  function handleInput() {
    void runFind(false, true)
  }

  function toggleMatchCase() {
    matchCase = !matchCase
    if (query) {
      void runFind(false, true)
    }
    inputEl?.focus()
  }

  function handleKeyDown(e: KeyboardEvent) {
    if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      clearAndClose()
      return
    }

    if (e.key === 'Enter') {
      e.preventDefault()
      e.stopPropagation()
      if (e.shiftKey) findPrevious()
      else findNext()
      return
    }

    if (e.key === 'F3') {
      e.preventDefault()
      e.stopPropagation()
      if (e.shiftKey) findPrevious()
      else findNext()
      return
    }

    if ((e.ctrlKey || e.metaKey) && !e.altKey) {
      const lower = e.key.toLowerCase()
      if (lower === 'f') {
        e.preventDefault()
        e.stopPropagation()
        inputEl?.select()
        return
      }
      if (lower === 'g') {
        e.preventDefault()
        e.stopPropagation()
        if (e.shiftKey) findPrevious()
        else findNext()
        return
      }
    }
  }

  // Subscribe to found-in-page results for the current view.
  $effect(() => {
    const currentView = view
    if (!currentView) return
    const unsub = currentView.foundInPageResult.subscribe((event) => {
      const result = event?.result
      if (!result) return
      if (isStaleFindResult(lastRequestId, result.requestId)) return
      totalMatches = result.matches ?? 0
      activeMatchOrdinal = result.activeMatchOrdinal ?? 0
      hasResult = true
    })
    return unsub
  })

  // Handle switching tabs while Find bar stays open.
  $effect(() => {
    const currentView = view
    if (previousView && previousView !== currentView) {
      previousView.foundInPageResult.set(null)
      void previousView.webContents?.stopFindInPage('clearSelection').catch(() => {})
      lastRequestId = 0
      totalMatches = 0
      activeMatchOrdinal = 0
      hasResult = false
      if (open && query) {
        void runFind(false, true)
      }
    }
    previousView = currentView
  })

  onDestroy(() => {
    if (previousView) {
      previousView.foundInPageResult.set(null)
      void previousView.webContents?.stopFindInPage('clearSelection').catch(() => {})
    }
  })
</script>

{#if open}
  <div class="find-bar-row" role="search" aria-label={L('Sayfada bul', 'Find in page')}>
    <div class="find-bar" class:no-matches={noMatches}>
      <svg
        class="find-icon"
        viewBox="0 0 24 24"
        width="15"
        height="15"
        fill="none"
        stroke="currentColor"
        stroke-width="2"
        stroke-linecap="round"
        stroke-linejoin="round"
        aria-hidden="true"
      >
        <circle cx="11" cy="11" r="7" />
        <path d="M20 20l-3.5-3.5" />
      </svg>

      <input
        bind:this={inputEl}
        type="text"
        class="find-input"
        bind:value={query}
        oninput={handleInput}
        onkeydown={handleKeyDown}
        placeholder={L('Sayfada bul…', 'Find in page…')}
        aria-label={L('Sayfada bul', 'Find in page')}
        spellcheck="false"
        autocomplete="off"
      />

      {#if counterText}
        <span class="find-count" class:empty={noMatches} aria-live="polite">{counterText}</span>
      {/if}

      <span class="find-sep" aria-hidden="true"></span>

      <button
        type="button"
        class="find-btn case-btn"
        class:active={matchCase}
        aria-pressed={matchCase}
        title={L('Büyük/küçük harf duyarlı', 'Match case')}
        onclick={toggleMatchCase}
      >
        Aa
      </button>

      <button
        type="button"
        class="find-btn"
        title={L('Önceki eşleşme (Shift+Enter)', 'Previous match (Shift+Enter)')}
        aria-label={L('Önceki eşleşme', 'Previous match')}
        disabled={!query || totalMatches === 0}
        onclick={findPrevious}
      >
        <svg
          viewBox="0 0 16 16"
          width="14"
          height="14"
          fill="none"
          stroke="currentColor"
          stroke-width="1.9"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        >
          <path d="M4 10l4-4 4 4" />
        </svg>
      </button>

      <button
        type="button"
        class="find-btn"
        title={L('Sonraki eşleşme (Enter)', 'Next match (Enter)')}
        aria-label={L('Sonraki eşleşme', 'Next match')}
        disabled={!query || totalMatches === 0}
        onclick={findNext}
      >
        <svg
          viewBox="0 0 16 16"
          width="14"
          height="14"
          fill="none"
          stroke="currentColor"
          stroke-width="1.9"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        >
          <path d="M4 6l4 4 4-4" />
        </svg>
      </button>

      <button
        type="button"
        class="find-btn close-btn"
        title={L('Kapat (Esc)', 'Close (Esc)')}
        aria-label={L('Aramayı kapat', 'Close search')}
        onclick={clearAndClose}
      >
        <svg
          viewBox="0 0 16 16"
          width="13"
          height="13"
          fill="none"
          stroke="currentColor"
          stroke-width="1.9"
          stroke-linecap="round"
          aria-hidden="true"
        >
          <path d="M4 4l8 8M12 4l-8 8" />
        </svg>
      </button>
    </div>
  </div>
{/if}

<style lang="scss">
  .find-bar-row {
    display: flex;
    justify-content: flex-end;
    align-items: center;
    padding: 5px 12px 6px;
    background: light-dark(rgba(246, 240, 228, 0.92), rgba(29, 26, 22, 0.94));
    border-bottom: 1px solid light-dark(rgba(27, 23, 18, 0.1), rgba(239, 228, 207, 0.12));
    flex-shrink: 0;
    app-region: no-drag;
  }

  .find-bar {
    display: flex;
    align-items: center;
    gap: 4px;
    width: min(100%, 420px);
    padding: 4px 6px 4px 10px;
    border-radius: 10px;
    border: 1px solid light-dark(rgba(27, 23, 18, 0.16), rgba(239, 228, 207, 0.18));
    background: light-dark(#fffdf9, #26221c);
    box-shadow: 0 2px 8px light-dark(rgba(27, 23, 18, 0.08), rgba(0, 0, 0, 0.32));
    transition: border-color 120ms ease;

    &:focus-within {
      border-color: light-dark(rgba(224, 122, 63, 0.7), rgba(240, 149, 89, 0.7));
    }

    &.no-matches {
      border-color: light-dark(rgba(196, 69, 69, 0.55), rgba(235, 110, 110, 0.6));
    }
  }

  .find-icon {
    color: light-dark(#7c7366, #9d9486);
    flex-shrink: 0;
  }

  .find-input {
    flex: 1;
    min-width: 110px;
    border: none;
    background: transparent;
    color: light-dark(#1b1712, #f4efe5);
    font: inherit;
    font-size: 13px;
    line-height: 1.4;
    padding: 3px 4px;
    outline: none;

    &::placeholder {
      color: light-dark(#8b8173, #8e8579);
    }
  }

  .find-count {
    font-size: 11.5px;
    font-weight: 550;
    font-variant-numeric: tabular-nums;
    color: light-dark(#6d6253, #b5ab9c);
    padding: 0 4px;
    white-space: nowrap;

    &.empty {
      color: light-dark(#b83d3d, #f08a8a);
    }
  }

  .find-sep {
    width: 1px;
    height: 16px;
    background: light-dark(rgba(27, 23, 18, 0.12), rgba(239, 228, 207, 0.14));
    margin: 0 2px;
    flex-shrink: 0;
  }

  .find-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-width: 26px;
    height: 26px;
    padding: 0 5px;
    border: 1px solid transparent;
    border-radius: 7px;
    background: transparent;
    color: light-dark(#4a4339, #d4ccc0);
    font: inherit;
    cursor: pointer;
    flex-shrink: 0;
    transition:
      background-color 100ms ease,
      border-color 100ms ease,
      color 100ms ease;

    &:hover:not(:disabled) {
      background: light-dark(rgba(27, 23, 18, 0.07), rgba(255, 255, 255, 0.09));
      color: light-dark(#1b1712, #ffffff);
    }

    &:disabled {
      opacity: 0.38;
      cursor: default;
    }

    &.case-btn {
      font-size: 11.5px;
      font-weight: 650;
      letter-spacing: -0.02em;
    }

    &.active {
      background: light-dark(rgba(224, 122, 63, 0.14), rgba(240, 149, 89, 0.18));
      border-color: light-dark(rgba(224, 122, 63, 0.5), rgba(240, 149, 89, 0.5));
      color: light-dark(#b84e15, #f6ad7b);
    }
  }
</style>
