<svelte:options runes={true} />

<script lang="ts">
  import { onDestroy, tick } from 'svelte'
  import { fromStore } from 'svelte/store'
  import { appLanguage, pickLang } from '@deta/utils/i18n'
  import { Icon } from '@deta/icons'
  import { useViewManager } from '@deta/services/views'
  import { isMac } from '@deta/utils'
  import { useConfig } from '@deta/services'

  const langState = fromStore(appLanguage)
  const L = (tr: string, en: string) => pickLang(tr, en, langState.current)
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
  const editableLabel = (action: EditableShortcut) => {
    void langState.current
    return editableShortcuts[action].label
  }
  const filteredEditable = $derived(
    editableActions.filter((action) => {
      const needle = query.trim().toLocaleLowerCase('tr')
      return (
        !needle ||
        `${editableLabel(action)} ${labelCombo(overrides[action] ?? editableShortcuts[action].combo)}`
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

  const GROUPS = $derived([
    {
      title: L('Gezinme ve Sekmeler', 'Navigation & Tabs'),
      items: [
        { keys: `${mod} + T`, desc: L('Yeni sekme aç', 'Open new tab') },
        { keys: `${mod} + W`, desc: L('Aktif sekmeyi kapat', 'Close active tab') },
        {
          keys: `${mod} + Shift + T`,
          desc: L('Kapatılan son sekmeyi geri getir', 'Reopen last closed tab')
        },
        {
          keys: `${mod} + L`,
          desc: L(
            'Adres çubuğuna odaklan (@gh, @yt, @mdn bang destekli)',
            'Focus address bar (supports @gh, @yt, @mdn bangs)'
          )
        },
        { keys: `${mod} + 1..9`, desc: L('Sekmeler arasında geçiş yap', 'Switch between tabs') },
        {
          keys: `${mod} + O`,
          desc: L('Dikey / yatay sekme görünümü', 'Vertical / horizontal tab layout')
        },
        {
          keys: `${mod} + Shift + P`,
          desc: L('Yeni Gizli Pencere (Incognito)', 'New Private Window (Incognito)')
        }
      ]
    },
    {
      title: L('Arama ve Araçlar', 'Search & Tools'),
      items: [
        {
          keys: `${mod} + K`,
          desc: L(
            'Açık sekmelerde, koleksiyonlarda ve geçmişte hızlı ara',
            'Quick search across open tabs, collections, and history'
          )
        },
        { keys: `${mod} + F`, desc: L('Sayfada bul', 'Find in page') },
        {
          keys: `${mod} + G / F3`,
          desc: L('Sonraki / önceki arama eşleşmesi', 'Next / previous search match')
        },
        { keys: `${mod} + Y`, desc: L('Tarama geçmişi', 'Browsing history') },
        { keys: `${mod} + J`, desc: L('İndirme yöneticisi', 'Downloads manager') },
        {
          keys: `${mod} + Shift + B`,
          desc: L(
            'Çevrimdışı Okuma Listesi ve Kalıcı Vurgular',
            'Offline Reading List and Permanent Highlights'
          )
        },
        {
          keys: `${mod} + Shift + 1`,
          desc: L(
            'Ekran görüntüsü (Görünür Alan / Tüm Sayfa)',
            'Screenshot (Visible Area / Full Page)'
          )
        },
        { keys: `${mod} + P`, desc: L('Yazdır / PDF kaydet', 'Print / Save PDF') },
        {
          keys: `${alt} + R`,
          desc: L('Okuyucu Modu (reklamsız okuma)', 'Reader Mode (distraction-free reading)')
        },
        {
          keys: `${mod} + + / - / 0`,
          desc: L('Yakınlaştır / uzaklaştır / sıfırla', 'Zoom in / zoom out / reset')
        },
        {
          keys: 'F8',
          desc: L('Zen Modunu aç/kapat (Esc ile çık)', 'Toggle Zen Mode (Esc to exit)')
        },
        {
          keys: 'F1',
          desc: L('Bu kısayol listesini aç/kapat', 'Toggle this shortcuts list')
        }
      ]
    },
    {
      title: 'Nitorel PKM',
      items: [
        {
          keys: `${mod} + Shift + M`,
          desc: L("Sayfayı Nitorel Marks'a ekle (.md)", 'Add page to Nitorel Marks (.md)')
        },
        {
          keys: `${mod} + Shift + D`,
          desc: L("Seçili metni Nitorel Dump'a gönder", 'Send selected text to Nitorel Dump')
        },
        { keys: `${mod} + Shift + A`, desc: L('Haftalık ajandayı aç', 'Open weekly agenda') },
        {
          keys: `${mod} + Shift + C`,
          desc: L('Aktif sekme adresini kopyala', 'Copy active tab URL')
        },
        {
          keys: `${mod} + ,`,
          desc: L('Ayarlar (Nitorel · Genel · Gizlilik)', 'Settings (Nitorel · General · Privacy)')
        }
      ]
    }
  ])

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
    aria-label={L('Klavye Kısayolları', 'Keyboard Shortcuts')}
    tabindex="-1"
    onclick={(e) => {
      if (e.target === e.currentTarget) onClose()
    }}
    onkeydown={handleKeyDown}
  >
    <div class="modal-card">
      <header class="modal-head">
        <h2>{L('Klavye Kısayolları', 'Keyboard Shortcuts')}</h2>
        <button
          type="button"
          class="close-btn"
          aria-label={L('Kapat', 'Close')}
          title={L('Kapat (Esc)', 'Close (Esc)')}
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
          placeholder={L('Kısayol veya özellik ara…', 'Search shortcuts or features…')}
          bind:value={query}
        />
      </div>

      <div class="modal-list">
        {#if filteredEditable.length > 0}
          <section class="group editable-group">
            <h3>{L('Düzenlenebilir kısayollar', 'Customizable shortcuts')}</h3>
            <p class="edit-hint">
              {L(
                'Çakışan ve sistem için ayrılmış kombinasyonlar seçilemez. F1 daima bu pencereyi açar.',
                'Conflicting and system-reserved combinations cannot be selected. F1 always opens this dialog.'
              )}
            </p>
            <ul>
              {#each filteredEditable as action (action)}
                <li>
                  <span class="desc">{editableLabel(action)}</span>
                  <select
                    aria-label={L(
                      `${editableLabel(action)} kısayolu`,
                      `${editableLabel(action)} shortcut`
                    )}
                    value={overrides[action] ?? ''}
                    onchange={(event) => changeShortcut(action, event.currentTarget.value)}
                  >
                    <option value=""
                      >{labelCombo(editableShortcuts[action].combo)}
                      ({L('varsayılan', 'default')})</option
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
              {L('Varsayılanlara dön', 'Reset to defaults')}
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
          <div class="empty-state">{L('Eşleşen kısayol yok.', 'No matching shortcuts.')}</div>
        {/if}
      </div>

      <footer class="modal-foot">
        <span>{L('F1 veya Esc ile kapat', 'Press F1 or Esc to close')}</span>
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
