<script lang="ts">
  import { onMount } from 'svelte'
  import { fromStore } from 'svelte/store'
  import { useConfig } from '@deta/services'
  import { resolveNewTabSubmitTarget, resolveNavigationInput } from '@deta/services/browser'
  import { useMessagePortClient } from '@deta/services/messagePort'
  import { ViewLocation } from '@deta/types'
  import {
    DEFAULT_SEARCH_ENGINE,
    SEARCH_ENGINES,
    parseStringIntoBrowserLocation
  } from '@deta/utils'
  import { appLanguage, pickLang } from '@deta/utils/i18n'

  /*
   * Araştırma Masası capture & search box:
   * - Enter / "Ara": navigates in the SAME tab (preserves tab ID; never opens a duplicate tab).
   * - Ctrl+Enter: smart save (link -> Marks, text -> Dump).
   * - Alt+1 / Alt+2 / Alt+3: straight to Dump / Marks / Day.
   */

  type Target = 'dump' | 'marks' | 'day'
  type Result =
    | { ok: true; status: 'saved' | 'duplicate' | 'queued' }
    | { ok: false; reason: 'signed-out' | 'failed'; detail?: string }

  let {
    viewLocation = null,
    onCaptured
  }: {
    viewLocation?: ViewLocation | null
    onCaptured?: (target: Target) => void
  } = $props()

  const langState = fromStore(appLanguage)
  const L = (tr: string, en: string) => pickLang(tr, en, langState.current)

  const DRAFT_KEY = 'nitorel-capture-draft'
  const DUMP_LIST_KEY = 'nitorel-dump-list'
  const NEW_LIST_VALUE = '__new__'
  const PROFILE = 'https://nitorel.com/profil'

  const TARGETS = $derived<
    { id: Target; label: string; done: string; key: string; tint: string }[]
  >([
    {
      id: 'dump',
      label: L("Dump'a at", 'Send to Dump'),
      done: L("Dump'a eklendi", 'Added to Dump'),
      key: '1',
      tint: '#fdeee0'
    },
    {
      id: 'marks',
      label: L("Marks'a kaydet", 'Save to Marks'),
      done: L("Marks'a kaydedildi", 'Saved to Marks'),
      key: '2',
      tint: '#fde8ea'
    },
    {
      id: 'day',
      label: L("Day'e yaz", 'Write to Day'),
      done: L('Bugünün kaydına eklendi', 'Added to today’s log'),
      key: '3',
      tint: '#e8eefb'
    }
  ])

  const config = useConfig()
  const messagePort = useMessagePortClient()
  let searchSuggestionsEnabled = $state(false)
  const api = () =>
    window.api as unknown as {
      openURL: (url: string, active: boolean) => void
      nitorelCapture?: (target: Target, text: string, list?: string) => Promise<Result>
      nitorelDumpOptions?: () => Promise<
        { ok: true; lists: string[] } | { ok: false; reason: 'signed-out' | 'failed' }
      >
      nitorelOpenApp?: (app: Target, target?: 'sidebar' | 'tab') => void
      getSearchSuggestions?: (query: string) => Promise<string[]>
    }

  let field = $state<HTMLTextAreaElement>()
  let text = $state(localStorage.getItem(DRAFT_KEY) ?? '')
  let dumpLists = $state<string[]>([])
  let selectedDumpList = $state(localStorage.getItem(DUMP_LIST_KEY) ?? '')
  let creatingDumpList = $state(false)
  let newDumpListName = $state('')
  let suggestions = $state<string[]>([])
  let activeSuggestion = $state(-1)
  let suggestSeq = 0
  let suggestTimer: ReturnType<typeof setTimeout> | null = null
  let busy = $state<Target | null>(null)
  let notice = $state<{
    tone: 'ok' | 'warn'
    text: string
    open?: Target
    signIn?: boolean
  } | null>(null)
  let noticeTimer: ReturnType<typeof setTimeout> | null = null

  const trimmed = $derived(text.trim())
  const hasLink = $derived(/https?:\/\/\S+/i.test(trimmed))
  const isOnlyLocation = $derived(
    trimmed.length > 0 && !/\s/.test(trimmed) && parseStringIntoBrowserLocation(trimmed) !== null
  )
  const smart = $derived<Target>(hasLink || isOnlyLocation ? 'marks' : 'dump')

  export function focusInput() {
    field?.focus()
  }

  $effect(() => {
    if (text) localStorage.setItem(DRAFT_KEY, text)
    else localStorage.removeItem(DRAFT_KEY)
  })

  $effect(() => {
    if (selectedDumpList && selectedDumpList !== NEW_LIST_VALUE) {
      localStorage.setItem(DUMP_LIST_KEY, selectedDumpList)
    } else if (!creatingDumpList) {
      localStorage.removeItem(DUMP_LIST_KEY)
    }
  })

  const loadDumpLists = async () => {
    const fetcher = api().nitorelDumpOptions
    if (!fetcher) return
    try {
      const res = await fetcher()
      if (res.ok && Array.isArray(res.lists)) {
        dumpLists = res.lists
      }
    } catch {
      // Keep existing/empty list silently; user can still save to Inbox or type a new list.
    }
  }

  const effectiveDumpList = (): string | undefined => {
    if (creatingDumpList) {
      const clean = newDumpListName.trim()
      return clean || undefined
    }
    return selectedDumpList && selectedDumpList !== NEW_LIST_VALUE
      ? selectedDumpList.trim() || undefined
      : undefined
  }

  const onDumpListChange = (e: Event) => {
    const val = (e.currentTarget as HTMLSelectElement).value
    if (val === NEW_LIST_VALUE) {
      creatingDumpList = true
      newDumpListName = ''
    } else {
      creatingDumpList = false
      selectedDumpList = val
    }
  }

  $effect(() => {
    const q = trimmed
    const enabled = searchSuggestionsEnabled
    const singleLine = !q.includes('\n')
    if (suggestTimer) {
      clearTimeout(suggestTimer)
      suggestTimer = null
    }
    const seq = ++suggestSeq
    if (!enabled || !q || !singleLine || hasLink || isOnlyLocation || q.length > 160) {
      suggestions = []
      activeSuggestion = -1
      return
    }
    const fetchSuggestions = api().getSearchSuggestions
    if (!fetchSuggestions) return
    suggestTimer = setTimeout(() => {
      suggestTimer = null
      void fetchSuggestions(q)
        .then((items) => {
          if (seq !== suggestSeq) return
          suggestions = Array.isArray(items) ? items.slice(0, 6) : []
          activeSuggestion = -1
        })
        .catch(() => {
          if (seq === suggestSeq) suggestions = []
        })
    }, 150)
  })

  onMount(() => {
    field?.focus()
    void loadDumpLists()
    const unsubSettings = config.settings.subscribe((next) => {
      searchSuggestionsEnabled = next?.search_suggestions === true
    })
    return () => {
      unsubSettings()
      if (noticeTimer) clearTimeout(noticeTimer)
      if (suggestTimer) clearTimeout(suggestTimer)
    }
  })

  const show = (next: NonNullable<typeof notice>) => {
    notice = next
    if (noticeTimer) clearTimeout(noticeTimer)
    noticeTimer = setTimeout(() => (notice = null), next.tone === 'ok' ? 5000 : 9000)
  }

  const getSearchUrl = (query: string) => {
    const engine =
      SEARCH_ENGINES.find((e) => e.key === config.settingsValue?.search_engine) ??
      SEARCH_ENGINES.find((e) => e.key === DEFAULT_SEARCH_ENGINE)
    return engine ? engine.getUrl(encodeURIComponent(query)) : ''
  }

  const go = (explicitNewTab = false, overrideQuery?: string) => {
    const raw = (overrideQuery ?? trimmed).trim()
    const url = resolveNavigationInput(raw, parseStringIntoBrowserLocation, getSearchUrl)
    if (!url) return
    const target = resolveNewTabSubmitTarget(
      viewLocation === ViewLocation.Sidebar ? 'sidebar' : 'tab',
      explicitNewTab
    )
    if (target === 'tab') {
      api().openURL(url, true)
    } else {
      void messagePort.navigateURL.send({ url, target: 'active_tab' })
    }
    suggestions = []
    activeSuggestion = -1
    text = ''
  }

  const save = async (target: Target) => {
    if (!trimmed || busy) return
    const capture = api().nitorelCapture
    if (!capture) return

    let payload = trimmed
    if (target === 'marks' && !hasLink && isOnlyLocation) {
      payload = parseStringIntoBrowserLocation(trimmed) ?? trimmed
    }
    if (target === 'marks' && !/https?:\/\/\S+/i.test(payload)) {
      show({
        tone: 'warn',
        text: L(
          'Marks için bir link yapıştır. Düz metin Dump ya da Day için.',
          'Paste a link for Marks. Plain text goes to Dump or Day.'
        )
      })
      return
    }

    busy = target
    try {
      const chosenList = target === 'dump' ? effectiveDumpList() : undefined
      const result = await capture(target, payload, chosenList)
      const meta = TARGETS.find((t) => t.id === target)!
      if (result.ok) {
        if (target === 'dump' && chosenList) {
          if (
            !dumpLists.some((l) => l.toLocaleLowerCase('tr') === chosenList.toLocaleLowerCase('tr'))
          ) {
            dumpLists = [...dumpLists, chosenList]
          }
          selectedDumpList = chosenList
          creatingDumpList = false
          newDumpListName = ''
          void loadDumpLists()
        }
        text = ''
        show({
          tone: 'ok',
          text:
            result.status === 'duplicate'
              ? L('Bu link Marks’ta zaten var', 'This link is already in Marks')
              : result.status === 'queued'
                ? L(
                    'Çevrimdışı kuyruğa alındı; bağlantı gelince gönderilecek',
                    'Queued offline; will be sent when back online'
                  )
                : meta.done,
          open: result.status === 'queued' ? undefined : target
        })
        onCaptured?.(target)
        field?.focus()
      } else if (result.reason === 'signed-out') {
        show({
          tone: 'warn',
          text: L(
            'Nitorel oturumu yok. Metnin duruyor.',
            'Not signed in to Nitorel. Your text is still here.'
          ),
          signIn: true
        })
      } else {
        show({
          tone: 'warn',
          text: L(
            `Kaydedilemedi${result.detail ? ` (${result.detail})` : ''}. Metnin duruyor.`,
            `Could not save${result.detail ? ` (${result.detail})` : ''}. Your text is still here.`
          )
        })
      }
    } catch {
      show({
        tone: 'warn',
        text: L('Kaydedilemedi. Metnin duruyor.', 'Could not save. Your text is still here.')
      })
    } finally {
      busy = null
    }
  }

  const onKeydown = (e: KeyboardEvent) => {
    if (e.isComposing) return
    if (suggestions.length > 0 && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      e.preventDefault()
      const delta = e.key === 'ArrowDown' ? 1 : -1
      activeSuggestion =
        activeSuggestion === -1
          ? delta > 0
            ? 0
            : suggestions.length - 1
          : (activeSuggestion + delta + suggestions.length) % suggestions.length
      return
    }
    if (e.key === 'Escape' && suggestions.length > 0) {
      e.preventDefault()
      suggestions = []
      activeSuggestion = -1
      return
    }
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      if (e.ctrlKey || e.metaKey) save(smart)
      else if (activeSuggestion >= 0 && suggestions[activeSuggestion]) {
        go(false, suggestions[activeSuggestion])
      } else go(false)
      return
    }
    if (e.altKey && !e.ctrlKey && !e.metaKey) {
      const target = TARGETS.find((t) => t.key === e.key || e.code === `Digit${t.key}`)
      if (target) {
        e.preventDefault()
        save(target.id)
      }
    }
  }

  const openApp = (app: Target) => api().nitorelOpenApp?.(app)
</script>

<section class="capture" class:has-text={trimmed.length > 0}>
  <textarea
    bind:this={field}
    bind:value={text}
    onkeydown={onKeydown}
    rows="2"
    spellcheck="false"
    placeholder={L(
      'Aklından geçeni yaz, link yapıştır ya da ara…',
      'Jot down a thought, paste a link, or search…'
    )}
    aria-label={L('Yaz, kaydet ya da ara', 'Write, save, or search')}
  ></textarea>

  {#if suggestions.length > 0}
    <div
      class="capture-suggestions"
      role="listbox"
      aria-label={L('Arama önerileri', 'Search suggestions')}
      data-capture-suggestions
    >
      {#each suggestions as item, idx (item)}
        <button
          type="button"
          role="option"
          aria-selected={idx === activeSuggestion}
          class="capture-suggestion"
          class:active={idx === activeSuggestion}
          onmousedown={(e) => {
            e.preventDefault()
            go(e.ctrlKey || e.metaKey, item)
          }}
          onmouseenter={() => (activeSuggestion = idx)}
        >
          <span class="sg-icon" aria-hidden="true">⌕</span>
          <span class="sg-text">{item}</span>
        </button>
      {/each}
    </div>
  {/if}

  <div class="bar">
    <div class="targets">
      {#each TARGETS as t (t.id)}
        <button
          type="button"
          class="target"
          class:smart={trimmed.length > 0 && smart === t.id}
          style="--tint: {t.tint}"
          disabled={!trimmed || busy !== null}
          title={`${t.label} (Alt+${t.key})`}
          onclick={() => save(t.id)}
        >
          <span>{busy === t.id ? L('Kaydediliyor…', 'Saving…') : t.label}</span>
          <kbd>Alt {t.key}</kbd>
        </button>
      {/each}
    </div>

    <div class="bar-right">
      <div class="dump-list-wrap" data-dump-list-picker>
        {#if creatingDumpList}
          <input
            type="text"
            class="dump-list-input"
            maxlength="80"
            placeholder={L('Liste adı…', 'List name…')}
            aria-label={L('Yeni Dump liste adı', 'New Dump list name')}
            bind:value={newDumpListName}
            onkeydown={(e) => {
              if (e.key === 'Escape') {
                e.stopPropagation()
                creatingDumpList = false
                newDumpListName = ''
              }
            }}
          />
          <button
            type="button"
            class="dump-list-cancel"
            title={L('Listeden vazgeç', 'Cancel list')}
            aria-label={L('Listeden vazgeç', 'Cancel list')}
            onclick={() => {
              creatingDumpList = false
              newDumpListName = ''
            }}
          >
            ×
          </button>
        {:else}
          <select
            class="dump-list-select"
            aria-label={L('Dump listesi', 'Dump list')}
            title={L('Dump için hedef liste', 'Target list for Dump')}
            value={selectedDumpList}
            onchange={onDumpListChange}
            onfocus={() => void loadDumpLists()}
          >
            <option value="">{L('Dump: Gelen kutusu', 'Dump: Inbox')}</option>
            {#each dumpLists as listName (listName)}
              <option value={listName}>Dump: {listName}</option>
            {/each}
            {#if selectedDumpList && selectedDumpList !== NEW_LIST_VALUE && !dumpLists.some((l) => l.toLocaleLowerCase('tr') === selectedDumpList.toLocaleLowerCase('tr'))}
              <option value={selectedDumpList}>Dump: {selectedDumpList}</option>
            {/if}
            <option value={NEW_LIST_VALUE}>{L('+ Yeni liste…', '+ New list…')}</option>
          </select>
        {/if}
      </div>

      <button
        type="button"
        class="search"
        disabled={!trimmed}
        onclick={(e) => go(e.ctrlKey || e.metaKey)}
        title={L(
          'Aynı sekmede aç ya da web’de ara (Ctrl+Tık: yeni sekme)',
          'Open in current tab or search the web (Ctrl+Click: new tab)'
        )}
      >
        <span>{isOnlyLocation ? L('Aç', 'Open') : L('Ara', 'Search')}</span>
        <kbd>↵</kbd>
      </button>
    </div>
  </div>

  <div class="foot">
    {#if notice}
      <p class="notice" data-tone={notice.tone} role="status">
        <span>{notice.tone === 'ok' ? '✓' : '!'}</span>
        <span>{notice.text}</span>
        {#if notice.open}
          <button type="button" class="link" onclick={() => openApp(notice!.open!)}>
            {L('Aç', 'Open')}
          </button>
        {/if}
        {#if notice.signIn}
          <button type="button" class="link" onclick={() => api().openURL(PROFILE, true)}>
            {L("nitorel.com'da giriş yap", 'Sign in on nitorel.com')}
          </button>
        {/if}
      </p>
    {:else if trimmed}
      <p class="hint">
        <kbd>Ctrl ↵</kbd>
        {smart === 'marks'
          ? L("Marks'a kaydeder", 'saves to Marks')
          : L("Dump'a atar", 'sends to Dump')}
        · <kbd>⇧ ↵</kbd>
        {L('yeni satır', 'new line')}
      </p>
    {:else}
      <p class="hint">
        {L(
          'Yaz ve bırak: Dump, Marks ya da Day. Enter ile ara.',
          'Write and drop: Dump, Marks, or Day. Press Enter to search.'
        )}
      </p>
    {/if}
  </div>
</section>

<style lang="scss">
  .capture {
    width: 100%;
    display: flex;
    flex-direction: column;
    gap: 0.6rem;
    padding: 0.9rem 1rem 0.65rem;
    border-radius: 16px;
    border: 1.75px solid var(--nt-line, #1b1712);
    background: light-dark(#fefcf9, var(--nt-card, #26221c));
    box-shadow: 4px 4px 0 var(--nt-shadow, #1b1712);
    transition:
      box-shadow 140ms ease-out,
      transform 140ms ease-out;

    &:focus-within {
      transform: translate(-1px, -1px);
      box-shadow: 5px 5px 0 var(--nt-shadow, #1b1712);
    }
  }

  textarea {
    width: 100%;
    resize: none;
    border: none;
    outline: none;
    background: transparent;
    font: inherit;
    font-size: 1rem;
    line-height: 1.45;
    color: var(--nt-ink, #1b1712);
    field-sizing: content;
    min-height: 2.9em;
    max-height: 12em;

    &::placeholder {
      color: var(--nt-ink-soft, #848078);
    }
  }

  .bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
    flex-wrap: wrap;
  }

  .targets {
    display: flex;
    gap: 0.45rem;
    flex-wrap: wrap;
  }

  .bar-right {
    display: flex;
    align-items: center;
    gap: 0.45rem;
    flex-wrap: wrap;
  }

  .dump-list-wrap {
    display: inline-flex;
    align-items: center;
    gap: 0.25rem;
  }

  .dump-list-select,
  .dump-list-input {
    font: inherit;
    font-size: 0.78rem;
    font-weight: 500;
    color: var(--nt-ink, #1b1712);
    background: light-dark(#fff9ef, #2e2922);
    border: 1.25px solid light-dark(rgba(27, 23, 18, 0.35), rgba(239, 228, 207, 0.25));
    border-radius: 9px;
    padding: 0.32rem 0.5rem;
    max-width: 170px;
    outline: none;

    &:focus {
      border-color: var(--nt-ink, #1b1712);
    }
  }

  .dump-list-input {
    width: 132px;
  }

  .dump-list-cancel {
    border: none;
    background: transparent;
    color: var(--nt-ink-soft, #5b544a);
    font-size: 1rem;
    line-height: 1;
    padding: 0.15rem 0.3rem;
    border-radius: 6px;

    &:hover {
      background: light-dark(rgba(27, 23, 18, 0.08), rgba(255, 255, 255, 0.1));
    }
  }

  button {
    font: inherit;
    cursor: pointer;
  }

  .target,
  .search {
    display: inline-flex;
    align-items: center;
    gap: 0.4rem;
    padding: 0.34rem 0.68rem;
    border-radius: 10px;
    font-size: 0.82rem;
    font-weight: 600;
    color: var(--nt-ink, #1b1712);
    border: 1.5px solid var(--nt-line, #1b1712);
    transition:
      transform 110ms ease-out,
      box-shadow 110ms ease-out,
      opacity 110ms;

    &:not(:disabled):hover {
      transform: translate(-1px, -1px);
      box-shadow: 2px 2px 0 var(--nt-shadow, #1b1712);
    }

    &:focus-visible {
      outline: 2px solid var(--nt-ink, #1b1712);
      outline-offset: 2px;
    }

    &:disabled {
      cursor: default;
      opacity: 0.46;
    }
  }

  .target {
    background: light-dark(var(--tint), transparent);

    &.smart {
      box-shadow: 2px 2px 0 var(--nt-shadow, #1b1712);
      outline: 2px solid var(--nt-ink, #1b1712);
      outline-offset: 1px;
    }
  }

  .search {
    background: var(--nt-ink, #1b1712);
    color: light-dark(#fbf6ec, #1b1712);
    border-color: var(--nt-ink, #1b1712);

    kbd {
      color: inherit;
      opacity: 0.72;
      border-color: currentColor;
    }
  }

  kbd {
    font-family: inherit;
    font-size: 0.67rem;
    font-weight: 600;
    padding: 0 0.32rem;
    border-radius: 5px;
    border: 1px solid var(--nt-ink-soft, #848078);
    color: var(--nt-ink-soft, #5b544a);
    line-height: 1.45;
  }

  .foot {
    min-height: 1.3rem;
    display: flex;
    align-items: center;
  }

  .hint,
  .notice {
    margin: 0;
    font-size: 0.76rem;
    color: var(--nt-ink-soft, #5b544a);
    display: flex;
    align-items: center;
    gap: 0.35rem;
    flex-wrap: wrap;
  }

  .notice[data-tone='ok'] {
    color: light-dark(#3b5c3d, #9ad19c);
    font-weight: 600;
  }

  .notice[data-tone='warn'] {
    color: light-dark(#8a4b1f, #e5ba86);
    font-weight: 600;
  }

  .link {
    border: none;
    background: none;
    padding: 0;
    font-size: inherit;
    font-weight: 700;
    color: var(--nt-ink, #1b1712);
    text-decoration: underline;
    text-underline-offset: 2px;
  }

  .capture-suggestions {
    display: flex;
    flex-direction: column;
    gap: 2px;
    padding: 0.3rem;
    border-radius: 10px;
    border: 1px solid light-dark(rgba(27, 23, 18, 0.14), rgba(239, 228, 207, 0.16));
    background: light-dark(#faf4e9, #1f1c17);
  }

  .capture-suggestion {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    width: 100%;
    padding: 0.38rem 0.55rem;
    border: 0;
    border-radius: 7px;
    background: transparent;
    color: var(--nt-ink, #1b1712);
    text-align: left;
    font-size: 0.86rem;

    &:hover,
    &.active {
      background: light-dark(#efe3cd, rgba(242, 196, 141, 0.15));
    }
  }

  .sg-icon {
    opacity: 0.55;
    font-size: 0.9rem;
  }

  .sg-text {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
</style>
