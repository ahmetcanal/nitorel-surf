<script lang="ts">
  import { onDestroy, tick } from 'svelte'
  import { fromStore } from 'svelte/store'
  import { appLanguage, pickLang } from '@deta/utils/i18n'
  import { useConfig } from '@deta/services'
  import { useViewManager } from '@deta/services/views'

  const langState = fromStore(appLanguage)
  const L = (tr: string, en: string) => pickLang(tr, en, langState.current)
  import {
    customizationOrigin,
    emptySiteCustomization,
    sanitizeSiteCustomizations,
    SITE_CODE_MAX,
    type SiteCustomization
  } from '@deta/types'

  let { open, url, onClose }: { open: boolean; url: string; onClose: () => void } = $props()
  const settings = useConfig().settings
  const viewManager = useViewManager()
  let origin = $state('')
  let draft = $state<SiteCustomization>(emptySiteCustomization())
  let enabled = $state(true)
  let error = $state('')
  let message = $state('')
  let dialog: HTMLDialogElement | undefined = $state()
  let hidden = false
  let previousFocus: HTMLElement | null = null
  const allRules = $derived(sanitizeSiteCustomizations($settings?.site_customizations))
  const options = $derived(
    Array.from(
      new Set([customizationOrigin(url), ...Object.keys(allRules)].filter((v): v is string => !!v))
    )
  )

  function selectOrigin(value: string) {
    origin = value
    draft = { ...(allRules[value] ?? emptySiteCustomization()) }
    error = ''
    message = ''
  }
  function restoreViews() {
    if (!hidden) return
    hidden = false
    void viewManager.showViews()
    previousFocus?.focus()
  }
  $effect(() => {
    if (open && !hidden) {
      hidden = true
      previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null
      enabled = $settings?.site_customizations_enabled !== false
      selectOrigin(customizationOrigin(url) ?? options[0] ?? '')
      void viewManager.hideAll()
      void tick().then(() => {
        if (open && dialog && !dialog.open) dialog.showModal()
      })
    } else if (!open && hidden) {
      if (dialog?.open) dialog.close()
      restoreViews()
    }
  })
  onDestroy(restoreViews)

  async function save(reset = false) {
    error = ''
    message = ''
    const next = { ...allRules }
    if (origin) {
      if (reset || (!draft.css.trim() && !draft.js.trim())) delete next[origin]
      else next[origin] = { ...draft }
    }
    const clean = sanitizeSiteCustomizations(next)
    if (Object.keys(clean).length !== Object.keys(next).length) {
      error = L('Kural veya toplam kod sınırı aşıldı.', 'Rule or total code limit exceeded.')
      return
    }
    try {
      await window.api.updateUserConfigSettings({
        site_customizations: clean,
        site_customizations_enabled: enabled
      })
      if (reset) draft = emptySiteCustomization()
      message = L(
        'Ayar gönderildi. Değişiklikleri uygulamak için ilgili sayfayı yenileyin.',
        'Settings saved. Reload the relevant page to apply changes.'
      )
    } catch {
      error = L('Ayar kaydedilemedi.', 'Could not save setting.')
    }
  }
</script>

{#if open}
  <dialog
    bind:this={dialog}
    class="site-dialog"
    aria-labelledby="site-code-title"
    oncancel={(e) => {
      e.preventDefault()
      onClose()
    }}
  >
    <header>
      <h2 id="site-code-title">{L('Site özelleştirmeleri', 'Site customizations')}</h2>
      <button type="button" onclick={onClose} aria-label={L('Kapat', 'Close')}>×</button>
    </header>
    <label class="toggle"
      ><input type="checkbox" bind:checked={enabled} />
      {L('Tüm kayıtlı özelleştirmelere izin ver', 'Allow all saved customizations')}</label
    >
    <p>
      {L(
        'Yalnız normal tarama oturumu; tam protokol, alan adı ve port eşleşmesi. Gizli pencerelerde çalışmaz.',
        'Normal browsing session only; exact protocol, domain, and port match. Disabled in private windows.'
      )}
    </p>
    {#if options.length}
      <label
        >{L('Site', 'Site')}
        <select value={origin} onchange={(e) => selectOrigin(e.currentTarget.value)}
          >{#each options as option (option)}<option value={option}>{option}</option>{/each}</select
        ></label
      >
      <label class="toggle"
        ><input type="checkbox" bind:checked={draft.cssEnabled} />
        {L('Bu site için CSS etkin', 'Enable CSS for this site')}</label
      >
      <textarea
        aria-label={L('Site CSS kodu', 'Site CSS code')}
        bind:value={draft.css}
        maxlength={SITE_CODE_MAX}
        placeholder={'body { font-size: 18px !important; }'}
        spellcheck={false}
      ></textarea>
      <label class="toggle"
        ><input type="checkbox" checked={false} disabled />
        {L('Bu sürümde JavaScript devre dışı', 'JavaScript is disabled in this version')}</label
      >
      <textarea
        aria-label={L('Site JavaScript kodu', 'Site JavaScript code')}
        bind:value={draft.js}
        maxlength={SITE_CODE_MAX}
        placeholder="document.documentElement.dataset.customized = 'true'"
        spellcheck={false}
      ></textarea>
      <p class="warning">
        {L(
          'JavaScript metni saklanır ancak güvenlik incelemesi tamamlanana kadar çalıştırılmaz. CSS etkin kalır; sayfa güvenlik politikası uygulanmasını engelleyebilir.',
          'JavaScript text is stored but will not run until security review is complete. CSS remains active; page Content Security Policy may block it.'
        )}
      </p>
    {:else}<p>
        {L(
          'Bir web sitesi açın veya kayıtlı kurallarınızı yönetin.',
          'Open a website or manage your saved rules.'
        )}
      </p>{/if}
    {#if error}<p role="alert" class="warning">{error}</p>{/if}
    {#if message}<p role="status">{message}</p>{/if}
    <footer>
      <button type="button" onclick={() => void save(true)} disabled={!origin}
        >{L('Siteyi sıfırla', 'Reset site')}</button
      ><button type="button" onclick={() => void save()}>{L('Kaydet', 'Save')}</button>
    </footer>
  </dialog>
{/if}

<style>
  .site-dialog {
    /* The global reset (`* { margin: 0 }`) removes the margin that centres a modal dialog. */
    margin: auto;
    width: min(680px, calc(100vw - 32px));
    max-height: calc(100vh - 32px);
    box-sizing: border-box;
    overflow: auto;
    padding: 18px;
    border: 1px solid light-dark(#d5cbbd, #59534b);
    border-radius: 14px;
    background: light-dark(#fbf6ec, #1f1c19);
    color: light-dark(#1b1712, #f4eee3);
    font: inherit;
  }
  .site-dialog::backdrop {
    background: rgba(0, 0, 0, 0.42);
  }
  header,
  footer {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }
  h2 {
    font-size: 18px;
    margin: 0;
  }
  label {
    display: grid;
    gap: 5px;
    margin: 12px 0 5px;
    font-size: 13px;
  }
  .toggle {
    display: flex;
    align-items: center;
    gap: 7px;
  }
  textarea,
  select {
    display: block;
    width: 100%;
    box-sizing: border-box;
    background: light-dark(#fffdf9, #292520);
    color: inherit;
    border: 1px solid light-dark(#c9beb1, #62594e);
    border-radius: 7px;
    padding: 8px;
  }
  textarea {
    height: 110px;
    resize: vertical;
    font:
      12px/1.5 ui-monospace,
      monospace;
  }
  p {
    font-size: 12px;
    line-height: 1.5;
  }
  .warning {
    color: light-dark(#8c421a, #ffba8a);
  }
  button {
    border: 1px solid light-dark(#c9beb1, #62594e);
    border-radius: 7px;
    background: transparent;
    color: inherit;
    padding: 7px 12px;
    cursor: pointer;
  }
  button:disabled {
    opacity: 0.45;
    cursor: default;
  }
  button:focus-visible,
  select:focus-visible,
  textarea:focus-visible,
  input:focus-visible {
    outline: 2px solid #c9853e;
    outline-offset: 2px;
  }
</style>
