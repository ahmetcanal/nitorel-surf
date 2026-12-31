<svelte:options runes={true} />

<script lang="ts">
  import { onDestroy, tick } from 'svelte'
  import { fromStore } from 'svelte/store'
  import { appLanguage, pickLang } from '@deta/utils/i18n'
  import { Icon } from '@deta/icons'
  import { useTabs } from '@deta/services/tabs'
  import { useViewManager } from '@deta/services/views'
  import { getCleanHostname } from '@deta/utils'
  import { siteIconsStore, siteIconSrc, requestSiteIcon } from '../../stores/siteIcons'
  import type { HistoryEntry } from '@deta/types'

  const langState = fromStore(appLanguage)
  const L = (tr: string, en: string) => pickLang(tr, en, langState.current)

  let {
    open = false,
    onClose
  }: {
    open: boolean
    onClose: () => void
  } = $props()

  const viewManager = useViewManager()
  const tabsService = useTabs()
  const historyStore = viewManager.historyEntriesManager.entriesStore

  let query = $state('')
  let failedIcons = $state<Record<string, boolean>>({})
  let inputEl: HTMLInputElement | undefined = $state()
  let viewsHidden = false

  $effect(() => {
    if (open) {
      if (!viewsHidden) {
        viewsHidden = true
        void viewManager.hideAll()
      }
      void tick().then(() => {
        inputEl?.focus()
        inputEl?.select()
      })
    } else if (viewsHidden) {
      viewsHidden = false
      query = ''
      void viewManager.showViews()
    }
  })

  onDestroy(() => {
    if (viewsHidden) {
      viewsHidden = false
      void viewManager.showViews()
    }
  })

  const filteredEntries = $derived.by<HistoryEntry[]>(() => {
    const map = $historyStore
    if (!map) return []
    const needle = query.trim().toLowerCase()
    const list: HistoryEntry[] = []
    for (const entry of map.values()) {
      if (!entry?.url || /^surf(-internal)?:/i.test(entry.url)) continue
      if (needle) {
        const hay = `${entry.title ?? ''} ${entry.url}`.toLowerCase()
        if (!hay.includes(needle)) continue
      }
      list.push(entry)
    }
    list.sort((a, b) => {
      const ta = new Date(a.updatedAt ?? a.createdAt ?? 0).getTime()
      const tb = new Date(b.updatedAt ?? b.createdAt ?? 0).getTime()
      return tb - ta
    })
    return list.slice(0, 120)
  })

  function formatTimestamp(entry: HistoryEntry): string {
    const raw = entry.updatedAt ?? entry.createdAt
    if (!raw) return ''
    const date = new Date(raw)
    if (Number.isNaN(date.getTime())) return ''
    return date.toLocaleString(langState.current === 'en' ? 'en-US' : 'tr-TR', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit'
    })
  }

  function openEntry(entry: HistoryEntry, event?: MouseEvent) {
    const inBackground = Boolean(event && (event.ctrlKey || event.metaKey || event.shiftKey))
    void tabsService.create(entry.url, { active: !inBackground, activate: !inBackground })
    if (!inBackground) onClose()
  }

  function removeEntry(entry: HistoryEntry, event: MouseEvent) {
    event.stopPropagation()
    void viewManager.historyEntriesManager.removeEntry(entry.id)
  }

  function handleKeyDown(event: KeyboardEvent) {
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      onClose()
    }
  }
</script>

{#if open}
  <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
  <div
    class="history-backdrop"
    role="dialog"
    aria-modal="true"
    aria-label={L('Tarama Geçmişi', 'Browsing History')}
    tabindex="-1"
    onclick={(e) => {
      if (e.target === e.currentTarget) onClose()
    }}
    onkeydown={handleKeyDown}
  >
    <div class="history-card">
      <header class="history-head">
        <div class="history-title">
          <Icon name="history" size="18px" />
          <h2>{L('Tarama Geçmişi', 'Browsing History')}</h2>
          <span class="count">{filteredEntries.length}</span>
        </div>
        <button
          type="button"
          class="close-btn"
          aria-label={L('Geçmişi kapat', 'Close history')}
          title={L('Kapat (Esc)', 'Close (Esc)')}
          onclick={onClose}
        >
          ×
        </button>
      </header>

      <div class="search-wrap">
        <input
          bind:this={inputEl}
          type="search"
          bind:value={query}
          placeholder={L('Geçmişte başlık veya adres ara…', 'Search history by title or URL…')}
          aria-label={L('Tarama geçmişinde ara', 'Search browsing history')}
        />
      </div>

      <div class="history-list">
        {#if filteredEntries.length === 0}
          <p class="empty">
            {query.trim()
              ? L('Eşleşen geçmiş kaydı bulunamadı.', 'No matching history entries found.')
              : L('Henüz tarama geçmişi yok.', 'No browsing history yet.')}
          </p>
        {:else}
          {#each filteredEntries as entry (entry.id)}
            {@const host = getCleanHostname(entry.url)}
            {@const icon = siteIconSrc(entry.url, $siteIconsStore)}
            <div class="history-row">
              <button
                type="button"
                class="history-open"
                onclick={(e) => openEntry(entry, e)}
                title={`${entry.title || host}\n${entry.url}`}
              >
                <span class="fav" aria-hidden="true">
                  {#if icon && !failedIcons[icon]}
                    <img
                      src={icon}
                      alt=""
                      loading="lazy"
                      onerror={() => {
                        failedIcons = { ...failedIcons, [icon]: true }
                        requestSiteIcon(entry.url)
                      }}
                    />
                  {:else}
                    <Icon name="world" size="14px" />
                  {/if}
                </span>
                <span class="meta">
                  <span class="name">{entry.title || host || entry.url}</span>
                  <span class="url">{host || entry.url}</span>
                </span>
                <span class="time">{formatTimestamp(entry)}</span>
              </button>
              <button
                type="button"
                class="del-btn"
                title={L('Geçmişten sil', 'Delete from history')}
                aria-label={L(
                  `${entry.title || host} kaydını geçmişten sil`,
                  `Delete ${entry.title || host} from history`
                )}
                onclick={(e) => removeEntry(entry, e)}
              >
                ×
              </button>
            </div>
          {/each}
        {/if}
      </div>
    </div>
  </div>
{/if}

<style lang="scss">
  .history-backdrop {
    position: fixed;
    inset: 0;
    z-index: 2000;
    background: light-dark(rgba(27, 23, 18, 0.34), rgba(0, 0, 0, 0.56));
    backdrop-filter: blur(4px);
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 24px;
    app-region: no-drag;
  }

  .history-card {
    width: min(680px, 92vw);
    max-height: min(76vh, 660px);
    display: flex;
    flex-direction: column;
    border-radius: 16px;
    border: 1px solid light-dark(rgba(27, 23, 18, 0.14), rgba(239, 228, 207, 0.16));
    background: light-dark(#fbf6ec, #1f1b16);
    color: light-dark(#1b1712, #efe4cf);
    box-shadow: 0 24px 64px rgba(0, 0, 0, 0.32);
    overflow: hidden;
  }

  .history-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 14px 18px 10px;
    border-bottom: 1px solid light-dark(rgba(27, 23, 18, 0.08), rgba(239, 228, 207, 0.1));
  }

  .history-title {
    display: flex;
    align-items: center;
    gap: 8px;

    h2 {
      margin: 0;
      font-size: 1rem;
      font-weight: 650;
    }

    .count {
      font-size: 11.5px;
      font-weight: 600;
      padding: 2px 7px;
      border-radius: 999px;
      background: light-dark(rgba(27, 23, 18, 0.08), rgba(239, 228, 207, 0.12));
      color: light-dark(#5a5247, #cbbda8);
    }
  }

  .close-btn {
    width: 28px;
    height: 28px;
    border-radius: 8px;
    border: none;
    background: transparent;
    color: inherit;
    font-size: 20px;
    line-height: 1;
    cursor: pointer;

    &:hover {
      background: light-dark(rgba(27, 23, 18, 0.08), rgba(255, 255, 255, 0.1));
    }
  }

  .search-wrap {
    padding: 10px 18px;

    input {
      width: 100%;
      padding: 9px 12px;
      border-radius: 10px;
      border: 1px solid light-dark(rgba(27, 23, 18, 0.16), rgba(239, 228, 207, 0.2));
      background: light-dark(#fffdf9, #2a251e);
      color: inherit;
      font: inherit;
      font-size: 13.5px;
      outline: none;

      &:focus {
        border-color: light-dark(#e07a3f, #f09559);
      }
    }
  }

  .history-list {
    flex: 1;
    overflow-y: auto;
    padding: 4px 12px 14px;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .empty {
    text-align: center;
    padding: 36px 16px;
    margin: 0;
    font-size: 13.5px;
    color: light-dark(#6c6356, #a99d8d);
  }

  .history-row {
    display: flex;
    align-items: center;
    gap: 4px;
    border-radius: 10px;

    &:hover {
      background: light-dark(rgba(27, 23, 18, 0.06), rgba(255, 255, 255, 0.07));
    }
  }

  .history-open {
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 8px 10px;
    border: none;
    background: transparent;
    color: inherit;
    text-align: left;
    cursor: pointer;
  }

  .fav {
    flex: none;
    width: 16px;
    height: 16px;
    display: inline-flex;
    align-items: center;
    justify-content: center;

    img {
      width: 16px;
      height: 16px;
      border-radius: 3px;
      object-fit: contain;
    }
  }

  .meta {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 1px;
  }

  .name {
    font-size: 13.5px;
    font-weight: 500;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .url {
    font-size: 11.5px;
    color: light-dark(#766d60, #a29788);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .time {
    flex: none;
    font-size: 11.5px;
    color: light-dark(#766d60, #a29788);
    font-variant-numeric: tabular-nums;
  }

  .del-btn {
    flex: none;
    width: 26px;
    height: 26px;
    margin-right: 4px;
    border: none;
    border-radius: 6px;
    background: transparent;
    color: light-dark(#766d60, #a29788);
    font-size: 16px;
    cursor: pointer;
    opacity: 0;

    .history-row:hover & {
      opacity: 1;
    }

    &:hover {
      background: light-dark(rgba(27, 23, 18, 0.1), rgba(255, 255, 255, 0.14));
      color: inherit;
    }
  }
</style>
