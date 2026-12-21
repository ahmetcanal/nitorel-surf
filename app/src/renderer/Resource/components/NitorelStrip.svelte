<script lang="ts">
  import { onMount } from 'svelte'
  import { useMessagePortClient } from '@deta/services/messagePort'
  import {
    addCustomShortcut,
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

  const APPS = [
    {
      id: 'dump',
      name: 'Dump',
      hint: 'Aklındakini boşalt',
      url: 'https://dump.nitorel.com',
      tint: '#fdeee0'
    },
    {
      id: 'marks',
      name: 'Marks',
      hint: 'Okuma listesi, projeler',
      url: 'https://marks.nitorel.com/app',
      tint: '#fde8ea'
    },
    {
      id: 'day',
      name: 'Day',
      hint: 'Bugünün kaydı',
      url: 'https://day.nitorel.com/today',
      tint: '#e8eefb'
    }
  ] as const

  let account = $state<Account>({ signedIn: false })
  const messagePort = useMessagePortClient()
  let activePanel = $state<'none' | 'intro' | 'customize'>('none')
  let shortcutName = $state('')
  let shortcutUrl = $state('')
  let shortcutTarget = $state<'sidebar' | 'tab'>('sidebar')
  let shortcutError = $state('')

  const greeting = () => {
    const h = new Date().getHours()
    return h < 5 ? 'İyi geceler' : h < 12 ? 'Günaydın' : h < 18 ? 'İyi günler' : 'İyi akşamlar'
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
</script>

<section class="nitorel-strip" aria-label="Nitorel çalışma alanı ve kısayollar">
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

    <div class="strip-tools">
      <button
        type="button"
        class="strip-icon-btn"
        class:active={activePanel === 'intro'}
        data-desk-intro-btn
        title="Ana sayfa tanıtımı ve ipuçları"
        aria-label="Ana sayfa tanıtımı ve ipuçları"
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
      </button>

      <button
        type="button"
        class="strip-icon-btn"
        class:active={activePanel === 'customize'}
        data-desk-customize-btn
        title="Çalışma alanını ve üst çubuğu özelleştir"
        aria-label="Çalışma alanını ve üst çubuğu özelleştir"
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
      </button>
    </div>
  </div>

  {#if activePanel === 'intro'}
    <div
      class="desk-panel intro-panel"
      role="region"
      aria-label="Nitorel Surf Ana Sayfa Tanıtımı"
      data-desk-intro-panel
    >
      <div class="panel-head">
        <div>
          <strong>Nitorel Surf Çalışma Alanına Hoş Geldin</strong>
          <p class="panel-sub">Okuyan, yakalayan ve düzenli tutan kişisel bilgi tarayıcın.</p>
        </div>
        <button type="button" class="panel-close" onclick={() => (activePanel = 'none')}>
          Kapat
        </button>
      </div>
      <div class="intro-grid">
        <div class="intro-item">
          <b>Dump · Marks · Day</b>
          <p>
            Kartlara tıklayınca sağ panelde açılır; kartın sağ üstündeki <code>↗</code> düğmesiyle doğrudan
            yeni sekmede açabilirsin.
          </p>
        </div>
        <div class="intro-item">
          <b>Hızlı Yakalama & Arama</b>
          <p>
            <code>Enter</code> ile web’de ara veya adrese git, <code>Ctrl+Enter</code> ile metni
            Dump’a / linki Marks’a gönder, <code>Alt+1/2/3</code> ile hedef seç.
          </p>
        </div>
        <div class="intro-item">
          <b>Yer İmlerin & Klasörler</b>
          <p>
            Sık kullandığın siteleri renkli klasörlerde topla; tek tıkla kaldığın yerden aç ya da
            tüm klasörü sekmelere yay.
          </p>
        </div>
        <div class="intro-item">
          <b>Sağ Tık Süper Güçleri</b>
          <p>
            Herhangi bir sayfada sağ tıklayıp <b>Sayfayı Özetle (AI)</b>, <b>Türkçe’ye Çevir</b>,
            <b>Kalıcı Vurgula</b> veya <b>Marks’a Ekle (.md)</b> kullan.
          </p>
        </div>
      </div>
    </div>
  {/if}

  {#if activePanel === 'customize'}
    <div
      class="desk-panel customize-panel"
      role="region"
      aria-label="Çalışma Alanını Özelleştir"
      data-desk-customize-panel
    >
      <div class="panel-head">
        <div>
          <strong>Çalışma Alanını Özelleştir</strong>
          <p class="panel-sub">
            Ana sayfa bileşenlerini, üst çubuk araçlarını ve kendi kısayollarını yönet.
          </p>
        </div>
        <div class="panel-head-actions">
          <button type="button" class="panel-ghost" onclick={handleReset}>Varsayılanlar</button>
          <button type="button" class="panel-close" onclick={() => (activePanel = 'none')}>
            Bitti
          </button>
        </div>
      </div>

      <div class="cust-grid">
        <div class="cust-group">
          <span class="cust-kicker">ANA SAYFA BÖLÜMLERİ</span>
          <label class="cust-check">
            <input
              type="checkbox"
              checked={customization.show_greeting}
              onchange={(e) => patch((p) => ({ ...p, show_greeting: e.currentTarget.checked }))}
            />
            <span>Karşılama başlığı</span>
          </label>
          <label class="cust-check">
            <input
              type="checkbox"
              checked={customization.show_nitorel_apps}
              onchange={(e) => patch((p) => ({ ...p, show_nitorel_apps: e.currentTarget.checked }))}
            />
            <span>Nitorel uygulamaları (Dump / Marks / Day)</span>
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
            <span>Hızlı yakalama ve arama kutusu</span>
          </label>
          <label class="cust-check">
            <input
              type="checkbox"
              checked={customization.show_bookmarks}
              onchange={(e) => patch((p) => ({ ...p, show_bookmarks: e.currentTarget.checked }))}
            />
            <span>Yer İmlerin ve klasörler</span>
          </label>
          <label class="cust-check">
            <input
              type="checkbox"
              checked={customization.show_media}
              onchange={(e) => patch((p) => ({ ...p, show_media: e.currentTarget.checked }))}
            />
            <span>Kayıtlı dosyalar bölümü</span>
          </label>
          <label class="cust-check cust-select-row">
            <span>Yer imi çubuğu</span>
            <select
              data-cust-bookmarks-bar-mode
              aria-label="Yer imi çubuğu görünümü"
              value={customization.bookmarks_bar_mode}
              onchange={(e) =>
                patch((p) => ({
                  ...p,
                  bookmarks_bar_mode: e.currentTarget.value as 'horizontal' | 'always' | 'off'
                }))}
            >
              <option value="horizontal">Yatay sekmelerde</option>
              <option value="always">Her zaman göster</option>
              <option value="off">Gizle</option>
            </select>
          </label>
        </div>

        <div class="cust-group">
          <span class="cust-kicker">ÜST ÇUBUK & SAĞ PANEL ARAÇLARI</span>
          <label class="cust-check">
            <input
              type="checkbox"
              data-cust-toggle-nito
              checked={customization.toolbar_nito}
              onchange={(e) => patch((p) => ({ ...p, toolbar_nito: e.currentTarget.checked }))}
            />
            <span>Surf’e sor düğmesi</span>
          </label>
          <label class="cust-check">
            <input
              type="checkbox"
              data-cust-toggle-github
              checked={customization.toolbar_github}
              onchange={(e) => patch((p) => ({ ...p, toolbar_github: e.currentTarget.checked }))}
            />
            <span>GitHub panel düğmesi</span>
          </label>
          <label class="cust-check">
            <input
              type="checkbox"
              data-cust-toggle-feedcrumb
              checked={customization.toolbar_feedcrumb}
              onchange={(e) => patch((p) => ({ ...p, toolbar_feedcrumb: e.currentTarget.checked }))}
            />
            <span>Feedcrumb okuyucu düğmesi</span>
          </label>
          <label class="cust-check">
            <input
              type="checkbox"
              data-cust-toggle-marks-writings
              checked={customization.toolbar_marks_writings}
              onchange={(e) =>
                patch((p) => ({ ...p, toolbar_marks_writings: e.currentTarget.checked }))}
            />
            <span>Marks Yeni Yazı düğmesi</span>
          </label>
          <label class="cust-check">
            <input
              type="checkbox"
              data-cust-toggle-agenda
              checked={customization.toolbar_agenda}
              onchange={(e) => patch((p) => ({ ...p, toolbar_agenda: e.currentTarget.checked }))}
            />
            <span>Haftalık Ajanda düğmesi</span>
          </label>
        </div>
      </div>

      <div class="cust-shortcuts">
        <span class="cust-kicker">ÖZEL KISAYOLLAR (ANA SAYFA + ÜST ÇUBUK)</span>
        <form class="shortcut-form" onsubmit={handleAddShortcut}>
          <input
            type="text"
            placeholder="Ad (ör. Linear, Gmail)"
            maxlength="32"
            bind:value={shortcutName}
          />
          <input type="text" placeholder="https://linear.app" bind:value={shortcutUrl} />
          <select bind:value={shortcutTarget} aria-label="Açılış hedefi">
            <option value="sidebar">Sağ panel</option>
            <option value="tab">Yeni sekme</option>
          </select>
          <button type="submit" class="shortcut-add-btn">Ekle</button>
        </form>
        {#if shortcutError}
          <p class="shortcut-err" role="alert">{shortcutError}</p>
        {/if}
        {#if customization.custom_shortcuts.length > 0}
          <div class="shortcut-chips">
            {#each customization.custom_shortcuts as sc (sc.id)}
              <span class="shortcut-chip">
                <span>{sc.name}</span>
                <small>{sc.target === 'sidebar' ? 'Panel' : 'Sekme'}</small>
                <button
                  type="button"
                  title={`${sc.name} kısayolunu kaldır`}
                  aria-label={`${sc.name} kısayolunu kaldır`}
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

  {#if visibleApps.length > 0}
    <div class="apps" style:--cols={Math.min(3, visibleApps.length)}>
      {#each visibleApps as app (app.id)}
        <div class="app-card" style="--tint: {app.tint}">
          <button
            type="button"
            class="app"
            onclick={(e) => openApp(app.id, app.url, e.ctrlKey || e.metaKey ? 'tab' : 'sidebar')}
            onauxclick={(e) => {
              if (e.button === 1) openApp(app.id, app.url, 'tab')
            }}
          >
            <b>{app.name}</b>
            <span>{app.hint}</span>
          </button>
          <button
            type="button"
            class="app-new-tab"
            data-nitorel-open-tab={app.id}
            title={`${app.name} uygulamasını yeni sekmede aç`}
            aria-label={`${app.name} uygulamasını yeni sekmede aç`}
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

  {#if customization.custom_shortcuts.length > 0}
    <div class="custom-row" aria-label="Özel kısayollar">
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
    gap: 0.75rem;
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
    display: inline-grid;
    place-items: center;
    width: 30px;
    height: 30px;
    padding: 0;
    border-radius: 9px;
    border: 1.4px solid light-dark(rgba(27, 23, 18, 0.22), rgba(239, 228, 207, 0.22));
    background: light-dark(rgba(255, 253, 248, 0.85), rgba(38, 34, 28, 0.85));
    color: var(--nt-ink, #1b1712);
    cursor: pointer;
    transition:
      background 120ms ease,
      border-color 120ms ease,
      transform 120ms ease;

    &:hover,
    &.active {
      background: light-dark(#f2c48d55, rgba(242, 196, 141, 0.2));
      border-color: var(--nt-line, #1b1712);
    }

    &:focus-visible {
      outline: 2px solid var(--accent, #c9853e);
      outline-offset: 2px;
    }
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
    display: grid;
    grid-template-columns: repeat(var(--cols, 3), minmax(0, 1fr));
    gap: 0.7rem;
  }

  .app-card {
    position: relative;
    display: flex;
    border-radius: 13px;
    border: 1.6px solid var(--nt-line, #1b1712);
    background: light-dark(var(--tint), var(--nt-card, #26221c));
    color: var(--nt-ink, #1b1712);
    transition:
      transform 120ms ease-out,
      box-shadow 120ms ease-out;

    &:hover {
      transform: translate(-1px, -1px);
      box-shadow: 3px 3px 0 var(--nt-shadow, #1b1712);
    }
  }

  .app {
    flex: 1;
    min-width: 0;
    text-align: left;
    padding: 0.65rem 2.2rem 0.65rem 0.85rem;
    border: 0;
    border-radius: 12px;
    background: transparent;
    color: inherit;
    cursor: pointer;
    font: inherit;

    b {
      display: block;
      font-size: 0.9rem;
      font-weight: 700;
      line-height: 1.3;
    }

    span {
      display: block;
      margin-top: 0.14rem;
      font-size: 0.78rem;
      color: var(--nt-ink-soft, #5b544a);
    }

    &:focus-visible {
      outline: 2px solid var(--nt-ink, #1b1712);
      outline-offset: -2px;
    }
  }

  .app-new-tab {
    position: absolute;
    top: 0.45rem;
    right: 0.45rem;
    display: inline-grid;
    place-items: center;
    width: 24px;
    height: 24px;
    padding: 0;
    border-radius: 7px;
    border: 1px solid transparent;
    background: transparent;
    color: var(--nt-ink-soft, #5b544a);
    cursor: pointer;
    opacity: 0.72;
    transition:
      opacity 120ms ease,
      background 120ms ease,
      border-color 120ms ease;

    &:hover {
      opacity: 1;
      color: var(--nt-ink, #1b1712);
      background: light-dark(rgba(27, 23, 18, 0.08), rgba(255, 255, 255, 0.12));
      border-color: light-dark(rgba(27, 23, 18, 0.16), rgba(255, 255, 255, 0.2));
    }

    &:focus-visible {
      opacity: 1;
      outline: 2px solid var(--accent, #c9853e);
      outline-offset: 1px;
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
    .apps,
    .intro-grid,
    .cust-grid {
      grid-template-columns: 1fr;
    }

    .shortcut-form {
      grid-template-columns: 1fr;
    }
  }
</style>
