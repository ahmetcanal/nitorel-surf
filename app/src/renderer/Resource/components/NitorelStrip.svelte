<script lang="ts">
  import { onMount } from 'svelte'
  import { fromStore } from 'svelte/store'
  import { useMessagePortClient } from '@deta/services/messagePort'
  import { appLanguage, pickLang } from '@deta/utils/i18n'
  import {
    addCustomShortcut,
    applyFullToolbarPreset,
    applyMinimalToolbarPreset,
    DEFAULT_DESK_CUSTOMIZATION,
    removeCustomShortcut,
    resetDeskCustomization,
    type NormalizedDeskCustomization
  } from '../../../shared/deskCustomization'
  import type { DeskCustomShortcut } from '@deta/types'

  /*
   * New-tab greeting, Nitorel app shortcuts (sidebar + open-in-new-tab button),
   * homepage intro guide (`i`) and full workspace/toolbar customization (`⚙`).
   */

  type Account = { signedIn: false } | { signedIn: true; email: string; name: string }

  let {
    customization = DEFAULT_DESK_CUSTOMIZATION,
    onUpdateCustomization
  }: {
    customization?: NormalizedDeskCustomization
    onUpdateCustomization?: (next: NormalizedDeskCustomization) => void
  } = $props()

  const langState = fromStore(appLanguage)
  const L = (tr: string, en: string) => pickLang(tr, en, langState.current)

  const APPS = $derived([
    {
      id: 'dump',
      name: 'Dump',
      hint: L('Aklındakini boşalt', 'Empty your head'),
      url: 'https://dump.nitorel.com',
      tint: '#fdeee0'
    },
    {
      id: 'marks',
      name: 'Marks',
      hint: L('Okuma listesi, projeler', 'Reading list, projects'),
      url: 'https://marks.nitorel.com/app',
      tint: '#fde8ea'
    },
    {
      id: 'day',
      name: 'Day',
      hint: L('Bugünün kaydı', 'Today’s log'),
      url: 'https://day.nitorel.com/today',
      tint: '#e8eefb'
    }
  ] as const)

  let account = $state<Account>({ signedIn: false })
  const messagePort = useMessagePortClient()
  let activePanel = $state<'none' | 'intro' | 'customize'>('none')
  let shortcutName = $state('')
  let shortcutUrl = $state('')
  let shortcutTarget = $state<'sidebar' | 'tab'>('sidebar')
  let shortcutError = $state('')

  const greeting = () => {
    const h = new Date().getHours()
    return h < 5
      ? L('İyi geceler', 'Good night')
      : h < 12
        ? L('Günaydın', 'Good morning')
        : h < 18
          ? L('İyi günler', 'Good afternoon')
          : L('İyi akşamlar', 'Good evening')
  }

  const firstName = $derived(
    account.signedIn ? (account.name || account.email.split('@')[0] || '').split(' ')[0] : ''
  )

  const visibleApps = $derived(
    customization.show_nitorel_apps
      ? APPS.filter((app) => customization.visible_nitorel_apps[app.id] !== false)
      : []
  )

  onMount(async () => {
    const api = window.api as unknown as { nitorelAccount?: () => Promise<Account> }
    if (api.nitorelAccount) account = await api.nitorelAccount()
  })

  const openApp = (id: 'dump' | 'marks' | 'day', url: string, target: 'sidebar' | 'tab') => {
    const api = window.api as unknown as {
      nitorelOpenApp?: (app: 'dump' | 'marks' | 'day', target?: 'sidebar' | 'tab') => void
      openURL: (u: string, active: boolean) => void
    }
    if (target === 'tab') {
      if (api.nitorelOpenApp) api.nitorelOpenApp(id, 'tab')
      else api.openURL(url, true)
      return
    }
    if (api.nitorelOpenApp) api.nitorelOpenApp(id, 'sidebar')
    else api.openURL(url, true)
  }

  const openCustomShortcut = (item: DeskCustomShortcut, forceTab = false) => {
    const api = window.api as unknown as { openURL: (u: string, active: boolean) => void }
    if (forceTab || item.target === 'tab') {
      api.openURL(item.url, true)
    } else {
      void messagePort.navigateURL.send({ url: item.url, target: 'sidebar' })
    }
  }

  const hostLabel = (rawUrl: string) => {
    try {
      return new URL(rawUrl).hostname.replace(/^www\./, '')
    } catch {
      return rawUrl
    }
  }

  const patch = (updater: (prev: NormalizedDeskCustomization) => NormalizedDeskCustomization) => {
    onUpdateCustomization?.(updater(customization))
  }

  const handleAddShortcut = (e: Event) => {
    e.preventDefault()
    shortcutError = ''
    const res = addCustomShortcut(customization, {
      name: shortcutName,
      url: shortcutUrl,
      target: shortcutTarget
    })
    if (!res.ok) {
      shortcutError = res.error
      return
    }
    shortcutName = ''
    shortcutUrl = ''
    onUpdateCustomization?.(res.next)
  }

  const handleRemoveShortcut = (id: string) => {
    onUpdateCustomization?.(removeCustomShortcut(customization, id))
  }

  const handleReset = () => {
    shortcutError = ''
    onUpdateCustomization?.(resetDeskCustomization())
  }

  const handleApplyMinimal = () => {
    shortcutError = ''
    onUpdateCustomization?.(applyMinimalToolbarPreset(customization))
  }

  const handleApplyFull = () => {
    shortcutError = ''
    onUpdateCustomization?.(applyFullToolbarPreset(customization))
  }

  const handleReplayInteractiveTour = () => {
    activePanel = 'none'
    const api = (
      window as unknown as {
        api?: { updateUserConfigSettings?: (patch: Record<string, unknown>) => Promise<void> }
      }
    ).api
    void api?.updateUserConfigSettings?.({ intro_completed: false })
  }
</script>

<section
  class="nitorel-strip"
  aria-label={L('Nitorel çalışma alanı ve kısayollar', 'Nitorel workspace and shortcuts')}
>
  <div class="strip-head">
    {#if customization.show_greeting}
      <h1 class="hello">
        <svg class="logo" viewBox="0 0 64 64" aria-hidden="true">
          <rect
            x="6"
            y="9"
            width="52"
            height="52"
            rx="14"
            fill="#fbf6ec"
            stroke="#1b1712"
            stroke-width="3"
          />
          <path d="M42 9v15l3.6-2.9 3.6 2.9V9z" fill="#f2c48d" stroke="#1b1712" stroke-width="2" />
          <ellipse cx="22.5" cy="35" rx="4.4" ry="5" fill="#1b1712" />
          <ellipse cx="41.5" cy="35" rx="4.4" ry="5" fill="#1b1712" />
          <path
            d="M27 44.5c2.8 3.4 7.2 3.4 10 0"
            stroke="#1b1712"
            stroke-width="2.6"
            fill="none"
            stroke-linecap="round"
          />
        </svg>
        <span>{greeting()}{firstName ? ` ${firstName}` : ''}</span>
      </h1>
    {:else}
      <span class="hello-placeholder">Nitorel Surf</span>
    {/if}

    {#if visibleApps.length > 0}
      <div class="apps" aria-label={L('Nitorel uygulamaları', 'Nitorel apps')} role="group">
        {#each visibleApps as app (app.id)}
          <div class="app-card" style="--tint: {app.tint}">
            <button
              type="button"
              class="app"
              title={app.hint}
              onclick={(e) => openApp(app.id, app.url, e.ctrlKey || e.metaKey ? 'tab' : 'sidebar')}
              onauxclick={(e) => {
                if (e.button === 1) openApp(app.id, app.url, 'tab')
              }}
            >
              {app.name}
            </button>
            <button
              type="button"
              class="app-new-tab"
              data-nitorel-open-tab={app.id}
              title={L(`${app.name} uygulamasını yeni sekmede aç`, `Open ${app.name} in a new tab`)}
              aria-label={L(
                `${app.name} uygulamasını yeni sekmede aç`,
                `Open ${app.name} in a new tab`
              )}
              onclick={(e) => {
                e.stopPropagation()
                openApp(app.id, app.url, 'tab')
              }}
            >
              <svg
                viewBox="0 0 24 24"
                width="13"
                height="13"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                stroke-linecap="round"
                stroke-linejoin="round"
                aria-hidden="true"
              >
                <path d="M13 5h6v6M19 5l-9 9M19 13v6H5V5h6" />
              </svg>
            </button>
          </div>
        {/each}
      </div>
    {/if}
    <div class="strip-tools">
      <button
        type="button"
        class="strip-icon-btn"
        class:active={activePanel === 'intro'}
        data-desk-intro-btn
        title={L('Ana sayfa tanıtımı ve ipuçları', 'Home page guide and tips')}
        aria-label={L('Ana sayfa tanıtımı ve ipuçları', 'Home page guide and tips')}
        aria-expanded={activePanel === 'intro'}
        onclick={() => (activePanel = activePanel === 'intro' ? 'none' : 'intro')}
      >
        <svg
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
          <circle cx="12" cy="12" r="9.5" />
          <line x1="12" y1="16" x2="12" y2="11.5" />
          <circle cx="12" cy="8" r="0.7" fill="currentColor" stroke="none" />
        </svg>
        <span class="strip-btn-label">{L('Rehber', 'Guide')}</span>
      </button>

      <button
        type="button"
        class="strip-icon-btn strip-customize-pill"
        class:active={activePanel === 'customize'}
        data-desk-customize-btn
        title={L('Çalışma alanını ve üst çubuğu özelleştir', 'Customize workspace and top bar')}
        aria-label={L(
          'Çalışma alanını ve üst çubuğu özelleştir',
          'Customize workspace and top bar'
        )}
        aria-expanded={activePanel === 'customize'}
        onclick={() => (activePanel = activePanel === 'customize' ? 'none' : 'customize')}
      >
        <svg
          viewBox="0 0 24 24"
          width="15"
          height="15"
          fill="none"
          stroke="currentColor"
          stroke-width="1.9"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        >
          <circle cx="12" cy="12" r="3.2" />
          <path
            d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c0 .67.39 1.27 1 1.51H21a2 2 0 1 1 0 4h-.09c-.67 0-1.27.39-1.51 1z"
          />
        </svg>
        <span class="strip-btn-label">{L('Özelleştir', 'Customize')}</span>
      </button>
    </div>
  </div>

  {#if activePanel === 'intro'}
    <div
      class="desk-panel intro-panel"
      role="region"
      aria-label={L('Nitorel Surf Ana Sayfa Tanıtımı', 'Nitorel Surf Home Page Guide')}
      data-desk-intro-panel
    >
      <div class="panel-head">
        <div>
          <strong>
            {L('Nitorel Surf Çalışma Alanına Hoş Geldin', 'Welcome to the Nitorel Surf Workspace')}
          </strong>
          <p class="panel-sub">
            {L(
              'Okuyan, yakalayan ve düzenli tutan kişisel bilgi tarayıcın.',
              'Your personal knowledge browser for reading, capturing, and staying organized.'
            )}
          </p>
        </div>
        <div class="panel-head-actions">
          <button
            type="button"
            class="panel-ghost"
            data-desk-replay-tour
            onclick={handleReplayInteractiveTour}
          >
            {L('Tanıtım turunu aç', 'Open guided tour')}
          </button>
          <button type="button" class="panel-close" onclick={() => (activePanel = 'none')}>
            {L('Kapat', 'Close')}
          </button>
        </div>
      </div>
      <div class="intro-grid">
        <div class="intro-item">
          <b>Dump · Marks · Day</b>
          <p>
            {L(
              'Kartlara tıklayınca sağ panelde açılır; kartın sağ üstündeki',
              'Click a card to open it in the right panel; use the'
            )}
            <code>↗</code>
            {L(
              'düğmesiyle doğrudan yeni sekmede açabilirsin.',
              'button in the corner to open it directly in a new tab.'
            )}
          </p>
        </div>
        <div class="intro-item">
          <b>{L('Hızlı Yakalama & Arama', 'Quick Capture & Search')}</b>
          <p>
            <code>Enter</code>
            {L('ile web’de ara veya adrese git,', 'to search the web or go to a URL,')}
            <code>Ctrl+Enter</code>
            {L(
              'ile metni Dump’a / linki Marks’a gönder,',
              'to send text to Dump or links to Marks, and'
            )}
            <code>Alt+1/2/3</code>
            {L('ile hedef seç.', 'to pick a destination.')}
          </p>
        </div>
        <div class="intro-item">
          <b>{L('Yer İmlerin & Klasörler', 'Your Bookmarks & Folders')}</b>
          <p>
            {L(
              'Sık kullandığın siteleri renkli klasörlerde topla; tek tıkla kaldığın yerden aç ya da tüm klasörü sekmelere yay.',
              'Group your frequent sites into colorful folders; resume with one click or open an entire folder across tabs.'
            )}
          </p>
        </div>
        <div class="intro-item">
          <b>{L('Sağ Tık Süper Güçleri', 'Right-Click Superpowers')}</b>
          <p>
            {L('Herhangi bir sayfada sağ tıklayıp', 'Right-click any page to use')}
            <b>{L('Sayfayı Özetle (AI)', 'Summarize Page (AI)')}</b>,
            <b>{L('Türkçe’ye Çevir', 'Translate')}</b>,
            <b>{L('Kalıcı Vurgula', 'Permanent Highlight')}</b>
            {L('veya', 'or')}
            <b>{L('Marks’a Ekle (.md)', 'Add to Marks (.md)')}</b>
            {L('kullan.', '.')}
          </p>
        </div>
      </div>
    </div>
  {/if}

  {#if activePanel === 'customize'}
    <div
      class="desk-panel customize-panel"
      role="region"
      aria-label={L('Çalışma Alanını Özelleştir', 'Customize Workspace')}
      data-desk-customize-panel
    >
      <div class="panel-head">
        <div>
          <strong>{L('Çalışma Alanını Özelleştir', 'Customize Workspace')}</strong>
          <p class="panel-sub">
            {L(
              'Ana sayfa bileşenlerini, üst çubuk araçlarını ve kendi kısayollarını yönet.',
              'Manage home page sections, top bar tools, and your custom shortcuts.'
            )}
          </p>
        </div>
        <div class="panel-head-actions">
          <button
            type="button"
            class="panel-ghost"
            data-cust-preset-minimal
            onclick={handleApplyMinimal}
          >
            {L('Sade düzen', 'Minimal')}
          </button>
          <button type="button" class="panel-ghost" data-cust-preset-full onclick={handleApplyFull}>
            {L('Tam düzen', 'Full')}
          </button>
          <button type="button" class="panel-ghost" onclick={handleReset}>
            {L('Varsayılanlar', 'Defaults')}
          </button>
          <button type="button" class="panel-close" onclick={() => (activePanel = 'none')}>
            {L('Bitti', 'Done')}
          </button>
        </div>
      </div>

      <div class="cust-grid">
        <div class="cust-group">
          <span class="cust-kicker">{L('ANA SAYFA BÖLÜMLERİ', 'HOME PAGE SECTIONS')}</span>
          <label class="cust-check">
            <input
              type="checkbox"
              checked={customization.show_greeting}
              onchange={(e) => patch((p) => ({ ...p, show_greeting: e.currentTarget.checked }))}
            />
            <span>{L('Karşılama başlığı', 'Greeting header')}</span>
          </label>
          <label class="cust-check">
            <input
              type="checkbox"
              checked={customization.show_nitorel_apps}
              onchange={(e) => patch((p) => ({ ...p, show_nitorel_apps: e.currentTarget.checked }))}
            />
            <span
              >{L(
                'Nitorel uygulamaları (Dump / Marks / Day)',
                'Nitorel apps (Dump / Marks / Day)'
              )}</span
            >
          </label>
          {#if customization.show_nitorel_apps}
            <div class="cust-subrow">
              {#each APPS as app (app.id)}
                <label class="cust-pill">
                  <input
                    type="checkbox"
                    checked={customization.visible_nitorel_apps[app.id] !== false}
                    onchange={(e) =>
                      patch((p) => ({
                        ...p,
                        visible_nitorel_apps: {
                          ...p.visible_nitorel_apps,
                          [app.id]: e.currentTarget.checked
                        }
                      }))}
                  />
                  <span>{app.name}</span>
                </label>
              {/each}
            </div>
          {/if}
          <label class="cust-check">
            <input
              type="checkbox"
              checked={customization.show_capture}
              onchange={(e) => patch((p) => ({ ...p, show_capture: e.currentTarget.checked }))}
            />
            <span>{L('Hızlı yakalama ve arama kutusu', 'Quick capture and search box')}</span>
          </label>
          <label class="cust-check">
            <input
              type="checkbox"
              checked={customization.show_bookmarks}
              onchange={(e) => patch((p) => ({ ...p, show_bookmarks: e.currentTarget.checked }))}
            />
            <span>{L('Yer İmlerin ve klasörler', 'Your Bookmarks and folders')}</span>
          </label>
          <label class="cust-check">
            <input
              type="checkbox"
              checked={customization.show_media}
              onchange={(e) => patch((p) => ({ ...p, show_media: e.currentTarget.checked }))}
            />
            <span>{L('Kayıtlı dosyalar bölümü', 'Saved files section')}</span>
          </label>
          <label class="cust-check cust-select-row">
            <span>{L('Yer imi çubuğu', 'Bookmarks bar')}</span>
            <select
              data-cust-bookmarks-bar-mode
              aria-label={L('Yer imi çubuğu görünümü', 'Bookmarks bar visibility')}
              value={customization.bookmarks_bar_mode}
              onchange={(e) =>
                patch((p) => ({
                  ...p,
                  bookmarks_bar_mode: e.currentTarget.value as 'horizontal' | 'always' | 'off'
                }))}
            >
              <option value="horizontal">{L('Yatay sekmelerde', 'With horizontal tabs')}</option>
              <option value="always">{L('Her zaman göster', 'Always show')}</option>
              <option value="off">{L('Gizle', 'Hide')}</option>
            </select>
          </label>
        </div>

        <div class="cust-group">
          <span class="cust-kicker">
            {L('ÜST ÇUBUK & SAĞ PANEL ARAÇLARI', 'TOP BAR & RIGHT PANEL TOOLS')}
          </span>
          <label class="cust-check">
            <input
              type="checkbox"
              data-cust-toggle-reader
              checked={customization.toolbar_reader_mode}
              onchange={(e) =>
                patch((p) => ({ ...p, toolbar_reader_mode: e.currentTarget.checked }))}
            />
            <span>{L('Okuyucu Modu düğmesi (Alt+R)', 'Reader Mode button (Alt+R)')}</span>
          </label>
          <label class="cust-check">
            <input
              type="checkbox"
              data-cust-toggle-screenshot
              checked={customization.toolbar_screenshot}
              onchange={(e) =>
                patch((p) => ({ ...p, toolbar_screenshot: e.currentTarget.checked }))}
            />
            <span
              >{L(
                'Ekran Görüntüsü düğmesi (Ctrl+Shift+1)',
                'Screenshot button (Ctrl+Shift+1)'
              )}</span
            >
          </label>
          <label class="cust-check">
            <input
              type="checkbox"
              data-cust-toggle-password-vault
              checked={customization.toolbar_password_vault}
              onchange={(e) =>
                patch((p) => ({ ...p, toolbar_password_vault: e.currentTarget.checked }))}
            />
            <span
              >{L(
                'Şifre Kasası düğmesi (Ctrl+Shift+L)',
                'Password Vault button (Ctrl+Shift+L)'
              )}</span
            >
          </label>
          <label class="cust-check">
            <input
              type="checkbox"
              data-cust-toggle-bookmarks-save
              checked={customization.toolbar_bookmarks_save}
              onchange={(e) =>
                patch((p) => ({ ...p, toolbar_bookmarks_save: e.currentTarget.checked }))}
            />
            <span>{L('Yer İmlerine Ekle düğmesi', 'Save to Bookmarks button')}</span>
          </label>
          <label class="cust-check">
            <input
              type="checkbox"
              data-cust-toggle-extensions
              checked={customization.toolbar_extensions}
              onchange={(e) =>
                patch((p) => ({ ...p, toolbar_extensions: e.currentTarget.checked }))}
            />
            <span
              >{L('Chrome Eklentileri (yapboz) düğmesi', 'Chrome Extensions (puzzle) button')}</span
            >
          </label>
          <label class="cust-check">
            <input
              type="checkbox"
              data-cust-toggle-nito
              checked={customization.toolbar_nito}
              onchange={(e) => patch((p) => ({ ...p, toolbar_nito: e.currentTarget.checked }))}
            />
            <span>{L('Surf’e sor düğmesi', 'Ask Surf button')}</span>
          </label>
          <label class="cust-check">
            <input
              type="checkbox"
              data-cust-toggle-github
              checked={customization.toolbar_github}
              onchange={(e) => patch((p) => ({ ...p, toolbar_github: e.currentTarget.checked }))}
            />
            <span>{L('GitHub panel düğmesi', 'GitHub panel button')}</span>
          </label>
          <label class="cust-check">
            <input
              type="checkbox"
              data-cust-toggle-feedcrumb
              checked={customization.toolbar_feedcrumb}
              onchange={(e) => patch((p) => ({ ...p, toolbar_feedcrumb: e.currentTarget.checked }))}
            />
            <span>{L('Feedcrumb okuyucu düğmesi', 'Feedcrumb reader button')}</span>
          </label>
          <label class="cust-check">
            <input
              type="checkbox"
              data-cust-toggle-marks-writings
              checked={customization.toolbar_marks_writings}
              onchange={(e) =>
                patch((p) => ({ ...p, toolbar_marks_writings: e.currentTarget.checked }))}
            />
            <span>{L('Marks Yeni Yazı düğmesi', 'Marks New Post button')}</span>
          </label>
          <label class="cust-check">
            <input
              type="checkbox"
              data-cust-toggle-agenda
              checked={customization.toolbar_agenda}
              onchange={(e) => patch((p) => ({ ...p, toolbar_agenda: e.currentTarget.checked }))}
            />
            <span>{L('Haftalık Ajanda düğmesi', 'Weekly Agenda button')}</span>
          </label>
        </div>
      </div>

      <div class="cust-shortcuts">
        <span class="cust-kicker">
          {L('ÖZEL KISAYOLLAR (ANA SAYFA + ÜST ÇUBUK)', 'CUSTOM SHORTCUTS (HOME + TOP BAR)')}
        </span>
        <form class="shortcut-form" onsubmit={handleAddShortcut}>
          <input
            type="text"
            placeholder={L('Ad (ör. Linear, Gmail)', 'Name (e.g. Linear, Gmail)')}
            maxlength="32"
            bind:value={shortcutName}
          />
          <input type="text" placeholder="https://linear.app" bind:value={shortcutUrl} />
          <select bind:value={shortcutTarget} aria-label={L('Açılış hedefi', 'Open target')}>
            <option value="sidebar">{L('Sağ panel', 'Right panel')}</option>
            <option value="tab">{L('Yeni sekme', 'New tab')}</option>
          </select>
          <button type="submit" class="shortcut-add-btn">{L('Ekle', 'Add')}</button>
        </form>
        {#if shortcutError}
          <p class="shortcut-err" role="alert">{shortcutError}</p>
        {/if}
        {#if customization.custom_shortcuts.length > 0}
          <div class="shortcut-chips">
            {#each customization.custom_shortcuts as sc (sc.id)}
              <span class="shortcut-chip">
                <span>{sc.name}</span>
                <small>{sc.target === 'sidebar' ? L('Panel', 'Panel') : L('Sekme', 'Tab')}</small>
                <button
                  type="button"
                  title={L(`${sc.name} kısayolunu kaldır`, `Remove ${sc.name} shortcut`)}
                  aria-label={L(`${sc.name} kısayolunu kaldır`, `Remove ${sc.name} shortcut`)}
                  onclick={() => handleRemoveShortcut(sc.id)}
                >
                  ×
                </button>
              </span>
            {/each}
          </div>
        {/if}
      </div>
    </div>
  {/if}

  {#if customization.custom_shortcuts.length > 0}
    <div class="custom-row" aria-label={L('Özel kısayollar', 'Custom shortcuts')}>
      {#each customization.custom_shortcuts as sc (sc.id)}
        <button
          type="button"
          class="custom-card"
          title={`${sc.name} — ${sc.url}`}
          onclick={(e) => openCustomShortcut(sc, e.ctrlKey || e.metaKey)}
        >
          <span class="custom-name">{sc.name}</span>
          <span class="custom-host">{hostLabel(sc.url)} ↗</span>
        </button>
      {/each}
    </div>
  {/if}
</section>

<style lang="scss">
  .nitorel-strip {
    width: 100%;
    display: flex;
    flex-direction: column;
    gap: 0.65rem;
  }

  .strip-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem 0.75rem;
    flex-wrap: wrap;
  }

  .hello {
    margin: 0;
    display: flex;
    align-items: center;
    gap: 0.55rem;
    font-family: 'Fraunces', 'Gambarino', Georgia, serif;
    font-weight: 700;
    font-size: 1.08rem;
    line-height: 1.25;
    color: var(--nt-ink, #1b1712);
  }

  .hello-placeholder {
    font-size: 0.82rem;
    font-weight: 650;
    color: var(--nt-ink-soft, #5b544a);
  }

  .logo {
    width: 24px;
    height: 24px;
    flex-shrink: 0;
  }

  .strip-tools {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
  }

  .strip-icon-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 5px;
    height: 30px;
    padding: 0 10px;
    border-radius: 999px;
    border: 1.4px solid light-dark(rgba(27, 23, 18, 0.24), rgba(239, 228, 207, 0.3));
    background: light-dark(rgba(255, 253, 248, 0.92), rgba(48, 43, 36, 0.95));
    color: var(--nt-ink, light-dark(#1b1712, #efe4cf));
    font: inherit;
    font-size: 0.78rem;
    font-weight: 600;
    cursor: pointer;
    transition:
      background 120ms ease,
      border-color 120ms ease,
      transform 120ms ease;

    &:hover,
    &.active {
      background: light-dark(#f2c48d66, rgba(242, 196, 141, 0.24));
      border-color: light-dark(var(--nt-line, #1b1712), rgba(242, 196, 141, 0.65));
    }

    &:focus-visible {
      outline: 2px solid var(--accent, #c9853e);
      outline-offset: 2px;
    }
  }

  .strip-customize-pill {
    border-color: light-dark(rgba(201, 133, 62, 0.5), rgba(242, 196, 141, 0.45));
  }

  .strip-btn-label {
    white-space: nowrap;
  }

  .desk-panel {
    padding: 0.9rem 1rem;
    border-radius: 14px;
    border: 1.5px solid var(--nt-line, #1b1712);
    background: light-dark(#fffdf8, var(--nt-card, #26221c));
    color: var(--nt-ink, #1b1712);
    box-shadow: 3px 3px 0 var(--nt-shadow, #1b1712);
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
  }

  .panel-head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 0.75rem;

    strong {
      font-size: 0.94rem;
    }
  }

  .panel-sub {
    margin: 0.15rem 0 0;
    font-size: 0.78rem;
    color: var(--nt-ink-soft, #5b544a);
  }

  .panel-head-actions {
    display: flex;
    align-items: center;
    gap: 0.4rem;
  }

  .panel-close,
  .panel-ghost {
    padding: 0.28rem 0.65rem;
    border-radius: 8px;
    border: 1px solid light-dark(rgba(27, 23, 18, 0.2), rgba(239, 228, 207, 0.2));
    background: transparent;
    color: inherit;
    font: inherit;
    font-size: 0.76rem;
    font-weight: 600;
    cursor: pointer;

    &:hover {
      background: light-dark(rgba(27, 23, 18, 0.06), rgba(255, 255, 255, 0.08));
    }
  }

  .panel-close {
    background: var(--nt-ink, #1b1712);
    color: light-dark(#fbf6ec, #1b1712);
    border-color: var(--nt-ink, #1b1712);
  }

  .intro-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.65rem;
  }

  .intro-item {
    padding: 0.65rem 0.75rem;
    border-radius: 10px;
    background: light-dark(#f8f1e4, #1e1b17);
    border: 1px solid light-dark(rgba(27, 23, 18, 0.1), rgba(239, 228, 207, 0.1));

    b {
      display: block;
      font-size: 0.82rem;
      margin-bottom: 0.22rem;
    }

    p {
      margin: 0;
      font-size: 0.77rem;
      line-height: 1.45;
      color: var(--nt-ink-soft, #5b544a);
    }

    code {
      font-size: 0.72rem;
      padding: 0.05rem 0.28rem;
      border-radius: 5px;
      background: light-dark(rgba(27, 23, 18, 0.08), rgba(255, 255, 255, 0.1));
    }
  }

  .cust-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.85rem;
  }

  .cust-group {
    display: flex;
    flex-direction: column;
    gap: 0.42rem;
  }

  .cust-kicker {
    font-size: 0.68rem;
    font-weight: 700;
    letter-spacing: 0.05em;
    color: var(--nt-ink-soft, #5b544a);
  }

  .cust-check {
    display: flex;
    align-items: center;
    gap: 0.45rem;
    font-size: 0.82rem;
    cursor: pointer;

    input {
      accent-color: #c9853e;
    }
  }

  .cust-subrow {
    display: flex;
    flex-wrap: wrap;
    gap: 0.45rem;
    padding-left: 1.35rem;
  }

  .cust-select-row {
    justify-content: space-between;
    padding-top: 0.25rem;

    select {
      padding: 0.25rem 0.5rem;
      border-radius: 7px;
      border: 1px solid light-dark(rgba(27, 23, 18, 0.2), rgba(239, 228, 207, 0.22));
      background: light-dark(#fff, #1c1915);
      color: inherit;
      font: inherit;
      font-size: 0.78rem;
    }
  }

  .cust-pill {
    display: inline-flex;
    align-items: center;
    gap: 0.3rem;
    padding: 0.18rem 0.5rem;
    border-radius: 999px;
    border: 1px solid light-dark(rgba(27, 23, 18, 0.16), rgba(239, 228, 207, 0.18));
    font-size: 0.74rem;
    cursor: pointer;

    input {
      accent-color: #c9853e;
    }
  }

  .cust-shortcuts {
    display: flex;
    flex-direction: column;
    gap: 0.45rem;
    padding-top: 0.55rem;
    border-top: 1px solid light-dark(rgba(27, 23, 18, 0.12), rgba(239, 228, 207, 0.12));
  }

  .shortcut-form {
    display: grid;
    grid-template-columns: 1fr 1.4fr auto auto;
    gap: 0.45rem;

    input,
    select {
      padding: 0.36rem 0.55rem;
      border-radius: 8px;
      border: 1px solid light-dark(rgba(27, 23, 18, 0.2), rgba(239, 228, 207, 0.2));
      background: light-dark(#fff, #1c1915);
      color: inherit;
      font: inherit;
      font-size: 0.8rem;
    }
  }

  .shortcut-add-btn {
    padding: 0.36rem 0.75rem;
    border-radius: 8px;
    border: 1.4px solid var(--nt-line, #1b1712);
    background: var(--nt-peach, #f2c48d);
    color: #1b1712;
    font: inherit;
    font-size: 0.8rem;
    font-weight: 700;
    cursor: pointer;
  }

  .shortcut-err {
    margin: 0;
    font-size: 0.75rem;
    color: light-dark(#b42318, #fca5a5);
  }

  .shortcut-chips {
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem;
  }

  .shortcut-chip {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
    padding: 0.2rem 0.5rem;
    border-radius: 999px;
    background: light-dark(#f4ead7, #2f2a23);
    border: 1px solid light-dark(rgba(27, 23, 18, 0.14), rgba(239, 228, 207, 0.14));
    font-size: 0.76rem;

    small {
      opacity: 0.65;
      font-size: 0.68rem;
    }

    button {
      border: 0;
      background: transparent;
      color: inherit;
      cursor: pointer;
      font-weight: 700;
      padding: 0 2px;
      line-height: 1;
    }
  }

  .apps {
    display: flex;
    gap: 0.4rem;
    margin-left: auto;
  }

  .app-card {
    display: flex;
    align-items: center;
    border-radius: 999px;
    border: 1.4px solid light-dark(rgba(27, 23, 18, 0.28), rgba(239, 228, 207, 0.22));
    background: light-dark(var(--tint), var(--nt-card, #26221c));
    color: var(--nt-ink, #1b1712);
    transition: border-color 120ms ease;

    &:hover {
      border-color: var(--nt-line, #1b1712);
    }
  }

  .app,
  .app-new-tab {
    height: 28px;
    border: 0;
    background: transparent;
    color: inherit;
    cursor: pointer;

    &:focus-visible {
      outline: 2px solid var(--nt-ink, #1b1712);
      outline-offset: -2px;
    }
  }

  .app {
    padding: 0 0.2rem 0 0.8rem;
    border-radius: 999px 0 0 999px;
    font: inherit;
    font-size: 0.82rem;
    font-weight: 650;
  }

  .app-new-tab {
    display: inline-grid;
    place-items: center;
    padding: 0 0.6rem 0 0.25rem;
    border-radius: 0 999px 999px 0;
    opacity: 0.65;

    &:hover {
      opacity: 1;
    }
  }

  .custom-row {
    display: flex;
    flex-wrap: wrap;
    gap: 0.45rem;
  }

  .custom-card {
    display: inline-flex;
    align-items: center;
    gap: 0.45rem;
    padding: 0.36rem 0.7rem;
    border-radius: 10px;
    border: 1.4px solid light-dark(rgba(27, 23, 18, 0.24), rgba(239, 228, 207, 0.22));
    background: light-dark(#fffdf8, var(--nt-card, #26221c));
    color: var(--nt-ink, #1b1712);
    font: inherit;
    font-size: 0.8rem;
    cursor: pointer;

    &:hover {
      border-color: var(--nt-line, #1b1712);
      transform: translate(-1px, -1px);
      box-shadow: 2px 2px 0 var(--nt-shadow, #1b1712);
    }
  }

  .custom-name {
    font-weight: 650;
  }

  .custom-host {
    font-size: 0.72rem;
    color: var(--nt-ink-soft, #5b544a);
  }

  @media (max-width: 680px) {
    .intro-grid,
    .cust-grid {
      grid-template-columns: 1fr;
    }

    .shortcut-form {
      grid-template-columns: 1fr;
    }
  }
</style>
