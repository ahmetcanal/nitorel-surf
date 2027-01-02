<svelte:options runes={true} />

<script lang="ts">
  import { onMount } from 'svelte'
  import { fromStore } from 'svelte/store'
  import { useViewManager, ViewManagerEmitterNames } from '@deta/services/views'
  import { appLanguage, pickLang } from '@deta/utils/i18n'
  import type { AppThemeId } from '@deta/types'
  import { APP_THEME_PRESETS, normalizeAppTheme } from '../../../../shared/themePresets'
  import appIcon from '../../../assets/icon.png'

  let {
    initialTheme = 'paper',
    initialDark = false,
    onSelectTheme,
    onSelectDarkMode,
    onSelectToolbarPreset,
    onFinish
  }: {
    initialTheme?: AppThemeId
    initialDark?: boolean
    onSelectTheme: (theme: AppThemeId) => void
    onSelectDarkMode: (dark: boolean) => void
    onSelectToolbarPreset: (preset: 'minimal' | 'standard' | 'full') => void
    onFinish: (preset?: 'minimal' | 'standard' | 'full' | null) => void | Promise<void>
  } = $props()

  const langState = fromStore(appLanguage)
  const L = (tr: string, en: string) => pickLang(tr, en, langState.current)

  const viewManager = useViewManager()
  let step = $state<0 | 1 | 2>(0)
  let selectedTheme = $state<AppThemeId>(normalizeAppTheme(initialTheme))
  let darkMode = $state<boolean>(initialDark)
  let toolbarPreset = $state<'minimal' | 'standard' | 'full'>('minimal')
  let finishing = $state(false)
  let dialogEl: HTMLDialogElement

  const buttonGuide = $derived([
    {
      icon: 'shield',
      title: L('Koruma Kalkanı', 'Protection Shield'),
      desc: L(
        'HTTPS durumu, reklam engelleyiciyi site bazında duraklatma, kalıcı yakınlaştırma ve site izinleri.',
        'HTTPS status, per-site ad blocker toggle, persistent zoom, and site permissions.'
      )
    },
    {
      icon: 'bookmark',
      title: L('Yer İmlerine Kaydet', 'Save to Bookmarks'),
      desc: L(
        'Sayfayı tek tıkla yer imi çubuğuna sabitle veya istediğin klasöre ekle.',
        'Pin the page to your bookmarks bar or file it into any folder in one click.'
      )
    },
    {
      icon: 'spark',
      title: L('Sor (Yan Sohbet)', 'Ask (Side Chat)'),
      desc: L(
        'Açık sekmeyi veya seçili metni inceleyip soru sor. Ücretsiz Surf, Gemini veya kendi OpenAI uyumlu sunucunu (Ollama, LM Studio) bağla.',
        'Ask about your active tab or selection. Use free Surf, Gemini, or connect your own OpenAI-compatible server (Ollama, LM Studio).'
      )
    },
    {
      icon: 'puzzle',
      title: L('Chrome Eklentileri', 'Chrome Extensions'),
      desc: L(
        'Chrome Web Mağazası’ndan CRX3 imza doğrulamalı eklenti kur ve yönet.',
        'Install and manage CRX3-verified extensions from the Chrome Web Store.'
      )
    },
    {
      icon: 'tools',
      title: L('İsteğe Bağlı Araçlar', 'Optional Tools'),
      desc: L(
        'Okuyucu Modu (Alt+R), Ekran Görüntüsü (Ctrl+Shift+1), GitHub, Feedcrumb ve Ajanda — kullanmadıklarını tek tıkla gizleyebilirsin.',
        'Reader Mode (Alt+R), Screenshot (Ctrl+Shift+1), GitHub, Feedcrumb, and Agenda — hide any button you do not use.'
      )
    },
    {
      icon: 'gear',
      title: L('Özelleştir ve Ayarlar', 'Customize & Settings'),
      desc: L(
        'Ana sayfadaki Özelleştir düğmesinden ya da Ayarlar → Genel’den tüm düğmeleri, temaları, yerel SearXNG motorunu ve AI sunucunu dilediğin gibi düzenle.',
        'Customize all buttons, themes, local SearXNG search engine, and AI servers from the home Customize button or Settings → General.'
      )
    }
  ])

  function chooseTheme(theme: AppThemeId) {
    selectedTheme = theme
    onSelectTheme(theme)
  }

  function chooseDark(next: boolean) {
    darkMode = next
    onSelectDarkMode(next)
  }

  function choosePreset(preset: 'minimal' | 'standard' | 'full') {
    toolbarPreset = preset
    onSelectToolbarPreset(preset)
  }

  async function completeIntro(applyPreset = true) {
    if (finishing) return
    finishing = true
    try {
      await onFinish(applyPreset && step === 2 ? toolbarPreset : null)
    } finally {
      finishing = false
    }
  }

  onMount(() => {
    let alive = true
    void viewManager.hideAll()
    const stopHidingActivated = viewManager.on(ViewManagerEmitterNames.ACTIVATED, () => {
      if (alive) void viewManager.hideAll()
    })
    dialogEl.showModal()
    return () => {
      alive = false
      stopHidingActivated()
      void viewManager.showViews()
    }
  })
</script>

<dialog
  bind:this={dialogEl}
  class="intro-dialog"
  data-welcome-intro-modal
  oncancel={(e) => {
    e.preventDefault()
    void completeIntro(false)
  }}
  aria-labelledby="intro-modal-title"
>
  <header class="intro-head">
    <div class="intro-brand">
      <img src={appIcon} alt="" width="40" height="40" class="intro-icon" />
      <div>
        <span class="intro-eyebrow">
          {L(`Adım ${step + 1} / 3 · Nitorel Surf`, `Step ${step + 1} / 3 · Nitorel Surf`)}
        </span>
        <h2 id="intro-modal-title">
          {#if step === 0}
            {L(
              'Sakin, sade ve sana ait bir tarayıcı.',
              'A calm, minimal browser that belongs to you.'
            )}
          {:else if step === 1}
            {L('Hangi buton ne için var?', 'What is each button for?')}
          {:else}
            {L('Başlamadan önce kendi düzenini seç.', 'Pick your setup before you start.')}
          {/if}
        </h2>
      </div>
    </div>

    <div class="intro-dots" aria-hidden="true">
      <span class:active={step === 0}></span>
      <span class:active={step === 1}></span>
      <span class:active={step === 2}></span>
    </div>
  </header>

  <div class="intro-body">
    {#if step === 0}
      <p class="intro-lead">
        {L(
          'Nitorel Surf, onlarca dağınık sekme ve gürültülü arayüzler yerine okuma, düşünme ve bilgiyi kendi notlarına bağlama odaklı yerel-öncelikli bir tarayıcıdır.',
          'Instead of tab chaos and noisy interfaces, Nitorel Surf is a local-first browser built around reading, thinking, and connecting knowledge to your own notes.'
        )}
      </p>

      <div class="philosophy-grid">
        <article class="phil-card">
          <span class="phil-num">01</span>
          <h3>{L('Önce sadelik ve kontrol', 'Simplicity and control first')}</h3>
          <p>
            {L(
              'Üst çubukta ve ana sayfada görmek istemediğin her düğmeyi kapatabilirsin. Kullanmadığın hiçbir araç gözünü yormaz.',
              'Hide any button or home section you do not want. Tools you do not use stay completely out of your way.'
            )}
          </p>
        </article>

        <article class="phil-card">
          <span class="phil-num">02</span>
          <h3>{L('Yerel-öncelikli ve açık', 'Local-first and open')}</h3>
          <p>
            {L(
              'Şifrelerin, yer imlerin, Markdown kırpmaların (.md) ve aramaların senin cihazında kalır. Yerel SearXNG veya kendi Ollama/LM Studio sunucunla çalışır.',
              'Your passwords, bookmarks, Markdown clips (.md), and searches stay on your device. Works with local SearXNG and your own Ollama/LM Studio server.'
            )}
          </p>
        </article>

        <article class="phil-card">
          <span class="phil-num">03</span>
          <h3>{L('Okuma → Düşünme → Kayıt', 'Read → Think → Keep')}</h3>
          <p>
            {L(
              'Sayfaları tek tıkla temiz Markdown olarak kaydet, seçtiğin satırları vurgula veya yan paneldeki asistanla okuduğun metni özetle.',
              'Clip clean Markdown in one click, highlight lines persistently, or ask the side assistant about what you are reading.'
            )}
          </p>
        </article>
      </div>
    {:else if step === 1}
      <p class="intro-lead">
        {L(
          'Üst çubuktaki her simgenin net bir görevi var; üstelik kullanmadığın araçları bir sonraki adımda veya istediğin zaman kapatabilirsin.',
          'Every icon in the top bar has a clear purpose — and you can turn off any optional tool on the next step or at any time.'
        )}
      </p>

      <div class="guide-grid">
        {#each buttonGuide as item (item.icon)}
          <div class="guide-card">
            <div class="guide-badge" aria-hidden="true">
              {#if item.icon === 'shield'}
                <svg
                  viewBox="0 0 24 24"
                  width="16"
                  height="16"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2"
                >
                  <path d="M12 3l7 3v6c0 4.5-3 7.5-7 9-4-1.5-7-4.5-7-9V6l7-3z" />
                </svg>
              {:else if item.icon === 'bookmark'}
                <svg
                  viewBox="0 0 24 24"
                  width="16"
                  height="16"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2"
                >
                  <path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z" />
                </svg>
              {:else if item.icon === 'spark'}
                <svg
                  viewBox="0 0 24 24"
                  width="16"
                  height="16"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2"
                >
                  <path d="M12 3l2.6 6.4L21 12l-6.4 2.6L12 21l-2.6-6.4L3 12l6.4-2.6L12 3z" />
                </svg>
              {:else if item.icon === 'puzzle'}
                <svg
                  viewBox="0 0 24 24"
                  width="16"
                  height="16"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2"
                >
                  <path
                    d="M19.4 13.5a2 2 0 1 1 0-3h.6V7a2 2 0 0 0-2-2h-3.5v-.6a2 2 0 1 0-3 0V5H8a2 2 0 0 0-2 2v3.5h-.6a2 2 0 1 0 0 3H6V17a2 2 0 0 0 2 2h3.5v.6a2 2 0 1 0 3 0V19H18a2 2 0 0 0 2-2v-3.5h-.6z"
                  />
                </svg>
              {:else if item.icon === 'tools'}
                <svg
                  viewBox="0 0 24 24"
                  width="16"
                  height="16"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2"
                >
                  <rect x="3" y="5" width="18" height="14" rx="2" />
                  <path d="M9 5v14M15 5v14" />
                </svg>
              {:else}
                <svg
                  viewBox="0 0 24 24"
                  width="16"
                  height="16"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2"
                >
                  <circle cx="12" cy="12" r="3.2" />
                  <path
                    d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c0 .67.39 1.27 1 1.51H21a2 2 0 1 1 0 4h-.09c-.67 0-1.27.39-1.51 1z"
                  />
                </svg>
              {/if}
            </div>
            <div>
              <strong>{item.title}</strong>
              <p>{item.desc}</p>
            </div>
          </div>
        {/each}
      </div>
    {:else}
      <div class="setup-section">
        <span class="setup-kicker">{L('ÜST ÇUBUK YOĞUNLUĞU', 'TOP BAR DENSITY')}</span>
        <div
          class="preset-row"
          role="radiogroup"
          aria-label={L('Üst çubuk düzeni', 'Toolbar preset')}
        >
          <button
            type="button"
            class="preset-card"
            role="radio"
            aria-checked={toolbarPreset === 'minimal'}
            data-intro-preset="minimal"
            onclick={() => choosePreset('minimal')}
          >
            <strong>{L('Sade (Önerilen)', 'Minimal (Recommended)')}</strong>
            <small>
              {L(
                'Sadece temel gezinti, yer imi ve Sor düğmesi. Okuyucu, ekran görüntüsü ve ekstra panel simgeleri gizli.',
                'Only essentials, bookmark, and Ask button. Reader, screenshot, and extra panel icons stay hidden.'
              )}
            </small>
          </button>

          <button
            type="button"
            class="preset-card"
            role="radio"
            aria-checked={toolbarPreset === 'standard'}
            data-intro-preset="standard"
            onclick={() => choosePreset('standard')}
          >
            <strong>{L('Dengeli', 'Balanced')}</strong>
            <small>
              {L(
                'Nitorel araçları ve eklentiler görünür; Okuyucu Modu ve Ekran Görüntüsü kısayolda kalır.',
                'Nitorel tools and extensions visible; Reader Mode and Screenshot stay on shortcuts.'
              )}
            </small>
          </button>

          <button
            type="button"
            class="preset-card"
            role="radio"
            aria-checked={toolbarPreset === 'full'}
            data-intro-preset="full"
            onclick={() => choosePreset('full')}
          >
            <strong>{L('Tam Araç Çubuğu', 'Full Toolbar')}</strong>
            <small>
              {L(
                'Okuyucu Modu, Ekran Görüntüsü ve tüm yan panel kısayolları üst çubukta görünür.',
                'Reader Mode, Screenshot, and all right-panel shortcuts visible in the top bar.'
              )}
            </small>
          </button>
        </div>
      </div>

      <div class="setup-section">
        <div class="setup-row-head">
          <span class="setup-kicker">{L('TEMA VE GÖRÜNÜM', 'THEME & APPEARANCE')}</span>
          <div class="mode-pills">
            <button
              type="button"
              class="mode-pill"
              class:active={!darkMode}
              onclick={() => chooseDark(false)}
            >
              {L('Açık', 'Light')}
            </button>
            <button
              type="button"
              class="mode-pill"
              class:active={darkMode}
              onclick={() => chooseDark(true)}
            >
              {L('Koyu', 'Dark')}
            </button>
          </div>
        </div>
        <div class="theme-swatches">
          {#each APP_THEME_PRESETS as preset (preset.id)}
            {@const p = darkMode ? preset.darkPreview : preset.lightPreview}
            <button
              type="button"
              class="theme-chip"
              class:selected={selectedTheme === preset.id}
              data-intro-theme={preset.id}
              onclick={() => chooseTheme(preset.id)}
            >
              <span class="swatch-dot" style="background: {p.bg}; border-color: {p.ink}">
                <span style="background: {p.accent}"></span>
              </span>
              <span>{L(preset.labelTr, preset.labelEn)}</span>
            </button>
          {/each}
        </div>
      </div>

      <p class="intro-tip">
        {L(
          'İpucu: Yerel SearXNG arama motorunu ve kendi OpenAI uyumlu sunucunu (Ollama, LM Studio, vLLM, OpenRouter) Ayarlar → Genel bölümünden hemen bağlayabilirsin.',
          'Tip: You can connect a local SearXNG search engine and your own OpenAI-compatible server (Ollama, LM Studio, vLLM, OpenRouter) anytime in Settings → General.'
        )}
      </p>
    {/if}
  </div>

  <footer class="intro-foot">
    <button
      type="button"
      class="intro-btn ghost"
      data-intro-skip
      disabled={finishing}
      onclick={() => void completeIntro(false)}
    >
      {L('Şimdilik geç', 'Skip for now')}
    </button>

    <div class="intro-foot-right">
      {#if step > 0}
        <button type="button" class="intro-btn" onclick={() => (step = (step - 1) as 0 | 1 | 2)}>
          {L('Geri', 'Back')}
        </button>
      {/if}

      {#if step < 2}
        <button
          type="button"
          class="intro-btn primary"
          data-intro-next
          onclick={() => (step = (step + 1) as 0 | 1 | 2)}
        >
          {L('Devam et', 'Continue')}
        </button>
      {:else}
        <button
          type="button"
          class="intro-btn primary"
          data-intro-finish
          disabled={finishing}
          onclick={() => void completeIntro(true)}
        >
          {L('Surf’ü Kullanmaya Başla', 'Start Using Surf')}
        </button>
      {/if}
    </div>
  </footer>
</dialog>

<style>
  .intro-dialog {
    margin: auto;
    width: min(680px, calc(100vw - 32px));
    max-height: calc(100vh - 36px);
    padding: 24px;
    border-radius: 18px;
    border: 1.5px solid var(--nt-line, rgba(27, 23, 18, 0.24));
    background: var(--nt-paper, #fbf6ec);
    color: var(--nt-ink, #1b1712);
    box-shadow: 0 26px 70px rgba(0, 0, 0, 0.28);
    font-family: inherit;
    display: flex;
    flex-direction: column;
    gap: 16px;
    overflow: hidden;
  }

  .intro-dialog::backdrop {
    background: rgba(16, 14, 11, 0.58);
    backdrop-filter: blur(4px);
  }

  .intro-head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 12px;
  }

  .intro-brand {
    display: flex;
    align-items: center;
    gap: 12px;
  }

  .intro-icon {
    border-radius: 11px;
    flex-shrink: 0;
  }

  .intro-eyebrow {
    display: block;
    font-size: 11px;
    font-weight: 700;
    letter-spacing: 0.05em;
    text-transform: uppercase;
    opacity: 0.65;
    margin-bottom: 2px;
  }

  .intro-head h2 {
    margin: 0;
    font-size: 19px;
    font-weight: 700;
    line-height: 1.25;
  }

  .intro-dots {
    display: inline-flex;
    gap: 6px;
    padding-top: 6px;
  }

  .intro-dots span {
    width: 8px;
    height: 8px;
    border-radius: 999px;
    background: color-mix(in srgb, currentColor 22%, transparent);
    transition:
      width 160ms ease,
      background-color 160ms ease;
  }

  .intro-dots span.active {
    width: 22px;
    background: var(--accent, #c9853e);
  }

  .intro-body {
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    gap: 14px;
    padding-right: 2px;
  }

  .intro-lead {
    margin: 0;
    font-size: 13.5px;
    line-height: 1.55;
    opacity: 0.85;
  }

  .philosophy-grid {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 10px;
  }

  .phil-card {
    padding: 14px;
    border-radius: 13px;
    border: 1px solid color-mix(in srgb, currentColor 15%, transparent);
    background: var(--nt-card, #ffffff);
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .phil-num {
    font-size: 11px;
    font-weight: 800;
    letter-spacing: 0.06em;
    color: var(--accent, #c9853e);
  }

  .phil-card h3 {
    margin: 0;
    font-size: 13.5px;
    font-weight: 700;
  }

  .phil-card p {
    margin: 0;
    font-size: 12px;
    line-height: 1.48;
    opacity: 0.8;
  }

  .guide-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 10px;
  }

  .guide-card {
    display: flex;
    align-items: flex-start;
    gap: 10px;
    padding: 11px 12px;
    border-radius: 12px;
    border: 1px solid color-mix(in srgb, currentColor 14%, transparent);
    background: var(--nt-card, #ffffff);
  }

  .guide-badge {
    width: 30px;
    height: 30px;
    border-radius: 8px;
    flex-shrink: 0;
    display: grid;
    place-items: center;
    background: color-mix(in srgb, var(--accent, #c9853e) 18%, transparent);
    color: inherit;
  }

  .guide-card strong {
    display: block;
    font-size: 12.8px;
    font-weight: 700;
    margin-bottom: 2px;
  }

  .guide-card p {
    margin: 0;
    font-size: 11.8px;
    line-height: 1.45;
    opacity: 0.78;
  }

  .setup-section {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .setup-row-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }

  .setup-kicker {
    font-size: 11px;
    font-weight: 700;
    letter-spacing: 0.05em;
    opacity: 0.65;
  }

  .preset-row {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 8px;
  }

  .preset-card {
    display: flex;
    flex-direction: column;
    gap: 4px;
    text-align: left;
    padding: 11px 12px;
    border-radius: 12px;
    border: 1.5px solid color-mix(in srgb, currentColor 16%, transparent);
    background: var(--nt-card, #ffffff);
    color: inherit;
    font: inherit;
    cursor: pointer;
    transition:
      border-color 130ms ease,
      transform 130ms ease;
  }

  .preset-card:hover {
    border-color: var(--accent, #c9853e);
    transform: translateY(-1px);
  }

  .preset-card[aria-checked='true'] {
    border-color: var(--accent, #c9853e);
    box-shadow: 0 0 0 1px var(--accent, #c9853e);
    background: color-mix(in srgb, var(--accent, #c9853e) 10%, var(--nt-card, #ffffff));
  }

  .preset-card strong {
    font-size: 12.6px;
    font-weight: 700;
  }

  .preset-card small {
    font-size: 11.4px;
    line-height: 1.4;
    opacity: 0.78;
  }

  .mode-pills {
    display: inline-flex;
    gap: 4px;
  }

  .mode-pill {
    padding: 4px 10px;
    border-radius: 999px;
    border: 1px solid color-mix(in srgb, currentColor 20%, transparent);
    background: transparent;
    color: inherit;
    font: inherit;
    font-size: 11.5px;
    font-weight: 600;
    cursor: pointer;
  }

  .mode-pill.active {
    background: var(--nt-ink, #1b1712);
    color: var(--nt-paper, #fbf6ec);
    border-color: var(--nt-ink, #1b1712);
  }

  .theme-swatches {
    display: flex;
    flex-wrap: wrap;
    gap: 7px;
  }

  .theme-chip {
    display: inline-flex;
    align-items: center;
    gap: 7px;
    padding: 6px 10px;
    border-radius: 999px;
    border: 1.4px solid color-mix(in srgb, currentColor 18%, transparent);
    background: var(--nt-card, #ffffff);
    color: inherit;
    font: inherit;
    font-size: 12px;
    font-weight: 600;
    cursor: pointer;
  }

  .theme-chip.selected {
    border-color: var(--accent, #c9853e);
    box-shadow: 0 0 0 1px var(--accent, #c9853e);
  }

  .swatch-dot {
    width: 16px;
    height: 16px;
    border-radius: 999px;
    border: 1.4px solid;
    display: grid;
    place-items: center;
    flex-shrink: 0;
  }

  .swatch-dot span {
    width: 7px;
    height: 7px;
    border-radius: 999px;
  }

  .intro-tip {
    margin: 0;
    padding: 10px 12px;
    border-radius: 10px;
    background: color-mix(in srgb, var(--accent, #c9853e) 13%, transparent);
    border: 1px solid color-mix(in srgb, var(--accent, #c9853e) 32%, transparent);
    font-size: 12px;
    line-height: 1.45;
  }

  .intro-foot {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    padding-top: 4px;
  }

  .intro-foot-right {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .intro-btn {
    padding: 9px 15px;
    border-radius: 10px;
    border: 1.4px solid color-mix(in srgb, currentColor 22%, transparent);
    background: transparent;
    color: inherit;
    font: inherit;
    font-size: 13px;
    font-weight: 650;
    cursor: pointer;
  }

  .intro-btn.ghost {
    border-color: transparent;
    opacity: 0.72;
  }

  .intro-btn.ghost:hover {
    opacity: 1;
  }

  .intro-btn.primary {
    background: var(--nt-peach, #f2c48d);
    color: #1b1712;
    border-color: #1b1712;
  }

  .intro-btn.primary:hover:not(:disabled) {
    filter: brightness(1.03);
  }

  @media (max-width: 600px) {
    .philosophy-grid,
    .guide-grid,
    .preset-row {
      grid-template-columns: 1fr;
    }
  }
</style>
