<script lang="ts">
  import { onMount } from 'svelte'
  import { useViewManager, ViewManagerEmitterNames } from '@deta/services/views'
  import { detectSystemLanguage, setAppLanguage, t, type AppLanguage } from '@deta/utils/i18n'
  import appIcon from '../../../assets/icon.png'

  let {
    initialLanguage,
    onConfirm
  }: {
    initialLanguage: AppLanguage
    onConfirm: (lang: AppLanguage) => void | Promise<void>
  } = $props()

  const viewManager = useViewManager()
  const systemLang = detectSystemLanguage()
  let selected = $state<AppLanguage>(initialLanguage)
  let saving = $state(false)
  let dialogEl: HTMLDialogElement

  function choose(lang: AppLanguage) {
    selected = lang
    setAppLanguage(lang)
  }

  async function confirmSelection() {
    if (saving) return
    saving = true
    try {
      setAppLanguage(selected)
      await onConfirm(selected)
    } finally {
      saving = false
    }
  }

  onMount(() => {
    let alive = true
    setAppLanguage(selected)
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
  class="lang-setup-dialog"
  data-language-setup-modal
  oncancel={(e) => {
    e.preventDefault()
    void confirmSelection()
  }}
  aria-labelledby="lang-setup-title"
>
  <div class="lang-setup-head">
    <img src={appIcon} alt="" width="44" height="44" class="lang-setup-icon" />
    <div>
      <span class="lang-setup-eyebrow">{t('language.setup.eyebrow', undefined, selected)}</span>
      <h2 id="lang-setup-title">{t('language.setup.title', undefined, selected)}</h2>
    </div>
  </div>

  <p class="lang-setup-sub">{t('language.setup.subtitle', undefined, selected)}</p>

  <div class="lang-options" role="radiogroup" aria-label="Language / Dil">
    <button
      type="button"
      class="lang-card"
      role="radio"
      aria-checked={selected === 'tr'}
      data-lang-option="tr"
      onclick={() => choose('tr')}
    >
      <div class="lang-card-top">
        <span class="lang-badge">TR</span>
        <strong>Türkçe</strong>
        {#if systemLang === 'tr'}
          <span class="lang-detected">{t('language.setup.detected', undefined, 'tr')}</span>
        {/if}
      </div>
      <span class="lang-card-desc">{t('language.setup.trDesc', undefined, 'tr')}</span>
    </button>

    <button
      type="button"
      class="lang-card"
      role="radio"
      aria-checked={selected === 'en'}
      data-lang-option="en"
      onclick={() => choose('en')}
    >
      <div class="lang-card-top">
        <span class="lang-badge">EN</span>
        <strong>English</strong>
        {#if systemLang === 'en'}
          <span class="lang-detected">{t('language.setup.detected', undefined, 'en')}</span>
        {/if}
      </div>
      <span class="lang-card-desc">{t('language.setup.enDesc', undefined, 'en')}</span>
    </button>
  </div>

  <div class="lang-setup-foot">
    <button
      type="button"
      class="lang-confirm-btn"
      data-lang-confirm
      disabled={saving}
      onclick={() => void confirmSelection()}
    >
      {t('language.setup.confirm', undefined, selected)}
    </button>
  </div>
</dialog>

<style>
  .lang-setup-dialog {
    /* The global reset (`* { margin: 0 }`) removes the margin that centres a modal dialog. */
    margin: auto;
    width: min(500px, calc(100vw - 32px));
    padding: 24px;
    border-radius: 18px;
    border: 1.5px solid var(--border-subtle, rgba(27, 23, 18, 0.16));
    background: var(--app-background, #fbf6ec);
    color: var(--on-app-background, #1b1712);
    box-shadow: 0 24px 60px rgba(27, 23, 18, 0.24);
    font-family: inherit;
  }

  .lang-setup-dialog::backdrop {
    background: rgba(20, 17, 13, 0.56);
    backdrop-filter: blur(4px);
  }

  .lang-setup-head {
    display: flex;
    align-items: center;
    gap: 14px;
    margin-bottom: 12px;
  }

  .lang-setup-icon {
    border-radius: 12px;
    flex-shrink: 0;
  }

  .lang-setup-eyebrow {
    display: block;
    font-size: 11px;
    font-weight: 600;
    letter-spacing: 0.04em;
    text-transform: uppercase;
    opacity: 0.65;
    margin-bottom: 2px;
  }

  .lang-setup-head h2 {
    margin: 0;
    font-size: 20px;
    font-weight: 700;
    line-height: 1.25;
  }

  .lang-setup-sub {
    margin: 0 0 18px;
    font-size: 13px;
    line-height: 1.5;
    opacity: 0.8;
  }

  .lang-options {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 12px;
    margin-bottom: 20px;
  }

  .lang-card {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 8px;
    padding: 14px;
    text-align: left;
    border-radius: 14px;
    border: 1.5px solid rgba(128, 128, 128, 0.25);
    background: rgba(128, 128, 128, 0.06);
    color: inherit;
    cursor: pointer;
    transition:
      border-color 140ms ease,
      background-color 140ms ease,
      transform 140ms ease;
  }

  .lang-card:hover {
    border-color: #5aa9dc;
    transform: translateY(-1px);
  }

  .lang-card[aria-checked='true'] {
    border-color: #5aa9dc;
    background: rgba(143, 208, 242, 0.18);
    box-shadow: 0 0 0 1px rgba(90, 169, 220, 0.45);
  }

  .lang-card-top {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px;
    width: 100%;
  }

  .lang-badge {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-width: 28px;
    height: 22px;
    padding: 0 6px;
    border-radius: 6px;
    background: rgba(128, 128, 128, 0.16);
    font-size: 11px;
    font-weight: 700;
    letter-spacing: 0.03em;
  }

  .lang-card[aria-checked='true'] .lang-badge {
    background: #8fd0f2;
    color: #1b1712;
  }

  .lang-detected {
    margin-left: auto;
    font-size: 10px;
    font-weight: 600;
    padding: 2px 6px;
    border-radius: 999px;
    background: rgba(134, 216, 176, 0.28);
  }

  .lang-card-desc {
    font-size: 12px;
    line-height: 1.45;
    opacity: 0.78;
  }

  .lang-setup-foot {
    display: flex;
    justify-content: flex-end;
  }

  .lang-confirm-btn {
    padding: 10px 18px;
    border-radius: 11px;
    border: 1.5px solid #1b1712;
    background: #8fd0f2;
    color: #1b1712;
    font-size: 13px;
    font-weight: 700;
    cursor: pointer;
    transition:
      transform 120ms ease,
      filter 120ms ease;
  }

  .lang-confirm-btn:hover:not(:disabled) {
    filter: brightness(1.03);
    transform: translateY(-1px);
  }

  .lang-confirm-btn:disabled {
    opacity: 0.6;
    cursor: default;
  }

  @media (max-width: 480px) {
    .lang-options {
      grid-template-columns: 1fr;
    }
  }
</style>
