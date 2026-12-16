<svelte:options runes={true} />

<script lang="ts">
  import { onDestroy, tick } from 'svelte'
  import { Icon } from '@deta/icons'
  import { useViewManager } from '@deta/services/views'
  import { isMac } from '@deta/utils'
  import { useConfig } from '@deta/services'
  import {
    editableActions,
    editableShortcuts,
    assignableCombos,
    sanitizeShortcutOverrides,
    type EditableShortcut
  } from '../../../../shared/shortcutPolicy'

  let {
    open = false,
    onClose
  }: {
    open: boolean
    onClose: () => void
  } = $props()

  const viewManager = useViewManager()
  const mod = isMac() ? '⌘' : 'Ctrl'
  const alt = isMac() ? '⌥' : 'Alt'
  const settingsStore = useConfig().settings
  const overrides = $derived(sanitizeShortcutOverrides($settingsStore.shortcut_overrides))
  const labelCombo = (combo: string) => combo.replace('CmdOrCtrl', mod).replaceAll('+', ' + ')
  const editableDefaults = new Set(
    editableActions.map((action) => labelCombo(editableShortcuts[action].combo))
  )
  const filteredEditable = $derived(
    editableActions.filter((action) => {
      const needle = query.trim().toLocaleLowerCase('tr')
      return (
        !needle ||
        `${editableShortcuts[action].label} ${labelCombo(overrides[action] ?? editableShortcuts[action].combo)}`
          .toLocaleLowerCase('tr')
          .includes(needle)
      )
    })
  )
  const available = (action: EditableShortcut, combo: string) =>
    !editableActions.some((other) => other !== action && overrides[other] === combo)
  function changeShortcut(action: EditableShortcut, combo: string) {
    const next = { ...overrides }
    if (!combo) delete next[action]
    else if (available(action, combo) && assignableCombos.includes(combo)) next[action] = combo
    else return
    void window.api.updateUserConfigSettings({ shortcut_overrides: next })
  }

  const GROUPS = [
    {
      title: 'Gezinme ve Sekmeler',
      items: [
        { keys: `${mod} + T`, desc: 'Yeni sekme aç' },
        { keys: `${mod} + W`, desc: 'Aktif sekmeyi kapat' },
        { keys: `${mod} + Shift + T`, desc: 'Kapatılan son sekmeyi geri getir' },
        { keys: `${mod} + L`, desc: 'Adres çubuğuna odaklan (@gh, @yt, @mdn bang destekli)' },
        { keys: `${mod} + 1..9`, desc: 'Sekmeler arasında geçiş yap' },
        { keys: `${mod} + O`, desc: 'Dikey / yatay sekme görünümü' },
        { keys: `${mod} + Shift + P`, desc: 'Yeni Gizli Pencere (Incognito)' }
      ]
    },
    {
      title: 'Arama ve Araçlar',
      items: [
        { keys: `${mod} + K`, desc: 'Açık sekmelerde, koleksiyonlarda ve geçmişte hızlı ara' },
        { keys: `${mod} + F`, desc: 'Sayfada bul' },
        { keys: `${mod} + G / F3`, desc: 'Sonraki / önceki arama eşleşmesi' },
        { keys: `${mod} + Y`, desc: 'Tarama geçmişi' },
        { keys: `${mod} + J`, desc: 'İndirme yöneticisi' },
        { keys: `${mod} + Shift + B`, desc: 'Çevrimdışı Okuma Listesi ve Kalıcı Vurgular' },
        { keys: `${mod} + Shift + 1`, desc: 'Ekran görüntüsü (Görünür Alan / Tüm Sayfa)' },
        { keys: `${mod} + P`, desc: 'Yazdır / PDF kaydet' },
        { keys: `${alt} + R`, desc: 'Okuyucu Modu (reklamsız okuma)' },
        { keys: `${mod} + + / - / 0`, desc: 'Yakınlaştır / uzaklaştır / sıfırla' },
        { keys: 'F8', desc: 'Zen Modunu aç/kapat (Esc ile çık)' },
        { keys: 'F1', desc: 'Bu kısayol listesini aç/kapat' }
      ]
    },
    {
      title: 'Nitorel PKM',
      items: [
        { keys: `${mod} + Shift + M`, desc: "Sayfayı Nitorel Marks'a ekle (.md)" },
        { keys: `${mod} + Shift + D`, desc: "Seçili metni Nitorel Dump'a gönder" },
        { keys: `${mod} + Shift + A`, desc: 'Haftalık ajandayı aç' },
        { keys: `${mod} + Shift + C`, desc: 'Aktif sekme adresini kopyala' },
        { keys: `${mod} + ,`, desc: 'Ayarlar (Nitorel · Genel · Gizlilik)' }
      ]
    }
  ]

  let query = $state('')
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

  const filteredGroups = $derived.by(() => {
    const needle = query.trim().toLowerCase()
    return GROUPS.map((group) => ({
      ...group,
      items: group.items.filter(
        (item) =>
          !editableDefaults.has(item.keys) &&
          (!needle ||
            item.desc.toLowerCase().includes(needle) ||
            item.keys.toLowerCase().includes(needle))
      )
    })).filter((group) => group.items.length > 0)
  })

  function handleKeyDown(event: KeyboardEvent) {
    if (event.key === 'Escape' || event.key === 'F1') {
      event.preventDefault()
      event.stopPropagation()
      onClose()
    }
  }
</script>

{#if open}
  <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
  <div
    class="modal-backdrop"
    role="dialog"
    aria-modal="true"
    aria-label="Klavye Kısayolları"
    tabindex="-1"
    onclick={(e) => {
      if (e.target === e.currentTarget) onClose()
    }}
    onkeydown={handleKeyDown}
  >
    <div class="modal-card">
      <header class="modal-head">
        <h2>Klavye Kısayolları</h2>
        <button
          type="button"
          class="close-btn"
          aria-label="Kapat"
          title="Kapat (Esc)"
          onclick={onClose}
        >
          <Icon name="close" size="16" />
        </button>
      </header>

      <div class="search-row">
        <input
          bind:this={inputEl}
          type="text"
          class="search-input"
          placeholder="Kısayol veya özellik ara…"
          bind:value={query}
        />
      </div>

      <div class="modal-list">
        {#if filteredEditable.length > 0}
          <section class="group editable-group">
            <h3>Düzenlenebilir kısayollar</h3>
            <p class="edit-hint">
              Çakışan ve sistem için ayrılmış kombinasyonlar seçilemez. F1 daima bu pencereyi açar.
            </p>
            <ul>
              {#each filteredEditable as action (action)}
                <li>
                  <span class="desc">{editableShortcuts[action].label}</span>
                  <select
                    aria-label={`${editableShortcuts[action].label} kısayolu`}
                    value={overrides[action] ?? ''}
                    onchange={(event) => changeShortcut(action, event.currentTarget.value)}
                  >
                    <option value=""
                      >{labelCombo(editableShortcuts[action].combo)} (varsayılan)</option
                    >
                    {#each assignableCombos as combo (combo)}
                      <option value={combo} disabled={!available(action, combo)}
                        >{labelCombo(combo)}</option
                      >
                    {/each}
                  </select>
                </li>
              {/each}
            </ul>
            <button
              class="reset-shortcuts"
              type="button"
              onclick={() => window.api.updateUserConfigSettings({ shortcut_overrides: {} })}
            >
              Varsayılanlara dön
            </button>
          </section>
        {/if}
        {#each filteredGroups as group (group.title)}
          <section class="group">
            <h3>{group.title}</h3>
            <ul>
              {#each group.items as item (item.keys + item.desc)}
                <li>
                  <span class="desc">{item.desc}</span>
                  <kbd>{item.keys}</kbd>
                </li>
              {/each}
            </ul>
          </section>
        {/each}
        {#if filteredGroups.length === 0 && filteredEditable.length === 0}
          <div class="empty-state">Eşleşen kısayol yok.</div>
        {/if}
      </div>

      <footer class="modal-foot">
        <span>F1 veya Esc ile kapat</span>
      </footer>
    </div>
  </div>
{/if}

<style lang="scss">
  .modal-backdrop {
    position: fixed;
    inset: 0;
    z-index: 10000;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 24px;
    background: light-dark(rgba(27, 23, 18, 0.32), rgba(0, 0, 0, 0.56));
    backdrop-filter: blur(4px);
  }

  .modal-card {
    width: min(640px, 100%);
    max-height: min(80vh, 660px);
    display: flex;
    flex-direction: column;
    overflow: hidden;
    border-radius: 14px;
    background: light-dark(var(--nt-paper, #fbf6ec), #1f1c19);
    color: light-dark(var(--nt-ink, #1b1712), #f4eee3);
    border: 1px solid light-dark(rgba(27, 23, 18, 0.16), rgba(255, 255, 255, 0.14));
    box-shadow: 0 22px 60px rgba(0, 0, 0, 0.3);
  }

  .modal-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 14px 16px 10px;
    border-bottom: 1px solid light-dark(rgba(27, 23, 18, 0.1), rgba(255, 255, 255, 0.1));

    h2 {
      margin: 0;
      font-size: 0.98rem;
      font-weight: 650;
    }
  }

  .close-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 28px;
    height: 28px;
    border-radius: 8px;
    border: none;
    background: transparent;
    color: inherit;
    cursor: pointer;

    &:hover {
      background: light-dark(rgba(27, 23, 18, 0.08), rgba(255, 255, 255, 0.1));
    }
  }

  .search-row {
    padding: 10px 16px;
  }

  .search-input {
    width: 100%;
    padding: 8px 12px;
    border-radius: 9px;
    border: 1px solid light-dark(rgba(27, 23, 18, 0.16), rgba(255, 255, 255, 0.16));
    background: light-dark(#fff, rgba(255, 255, 255, 0.05));
    color: inherit;
    font-size: 0.88rem;
    outline: none;

    &:focus {
      border-color: #c9853e;
    }
  }

  .modal-list {
    flex: 1;
    overflow-y: auto;
    padding: 4px 16px 16px;
    display: grid;
    gap: 16px;
  }

  .group {
    h3 {
      margin: 0 0 8px;
      font-size: 0.78rem;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: light-dark(rgba(27, 23, 18, 0.56), rgba(244, 238, 227, 0.56));
    }

    ul {
      margin: 0;
      padding: 0;
      list-style: none;
      display: grid;
      gap: 4px;
    }

    li {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding: 6px 8px;
      border-radius: 8px;
      font-size: 0.85rem;

      &:hover {
        background: light-dark(rgba(27, 23, 18, 0.04), rgba(255, 255, 255, 0.05));
      }
    }
  }

  .editable-group select,
  .reset-shortcuts {
    max-width: 52%;
    font: inherit;
    color: inherit;
    background: light-dark(#fff, #292521);
    border: 1px solid light-dark(#d5caba, #554c43);
    border-radius: 7px;
    padding: 5px 7px;
  }
  .edit-hint {
    font-size: 12px;
    opacity: 0.75;
    margin: 0 0 8px;
  }
  .reset-shortcuts {
    cursor: pointer;
    margin: 6px 8px;
    max-width: 100%;
  }

  kbd {
    flex-shrink: 0;
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    font-size: 0.76rem;
    font-weight: 600;
    padding: 3px 8px;
    border-radius: 6px;
    border: 1px solid light-dark(rgba(27, 23, 18, 0.18), rgba(255, 255, 255, 0.18));
    background: light-dark(#fff, rgba(255, 255, 255, 0.06));
  }

  .empty-state {
    padding: 28px;
    text-align: center;
    font-size: 0.86rem;
    opacity: 0.65;
  }

  .modal-foot {
    padding: 9px 16px;
    font-size: 0.75rem;
    color: light-dark(rgba(27, 23, 18, 0.56), rgba(244, 238, 227, 0.56));
    border-top: 1px solid light-dark(rgba(27, 23, 18, 0.08), rgba(255, 255, 255, 0.08));
  }
</style>
