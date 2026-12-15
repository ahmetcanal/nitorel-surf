<script lang="ts">
  import { onDestroy, tick } from 'svelte'
  import { useConfig } from '@deta/services'
  import { useViewManager } from '@deta/services/views'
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
      error = 'Kural veya toplam kod sınırı aşıldı.'
      return
    }
    try {
      await window.api.updateUserConfigSettings({
        site_customizations: clean,
        site_customizations_enabled: enabled
      })
      if (reset) draft = emptySiteCustomization()
      message = 'Ayar gönderildi. Değişiklikleri uygulamak için ilgili sayfayı yenileyin.'
    } catch {
      error = 'Ayar kaydedilemedi.'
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
      <h2 id="site-code-title">Site özelleştirmeleri</h2>
      <button type="button" onclick={onClose} aria-label="Kapat">×</button>
    </header>
    <label class="toggle"
      ><input type="checkbox" bind:checked={enabled} /> Tüm kayıtlı özelleştirmelere izin ver</label
    >
    <p>
      Yalnız normal tarama oturumu; tam protokol, alan adı ve port eşleşmesi. Gizli pencerelerde
      çalışmaz.
    </p>
    {#if options.length}
      <label
        >Site <select value={origin} onchange={(e) => selectOrigin(e.currentTarget.value)}
          >{#each options as option (option)}<option value={option}>{option}</option>{/each}</select
        ></label
      >
      <label class="toggle"
        ><input type="checkbox" bind:checked={draft.cssEnabled} /> Bu site için CSS etkin</label
      >
      <textarea
        aria-label="Site CSS kodu"
        bind:value={draft.css}
        maxlength={SITE_CODE_MAX}
        placeholder={'body { font-size: 18px !important; }'}
        spellcheck={false}
      ></textarea>
      <label class="toggle"
        ><input type="checkbox" bind:checked={draft.jsEnabled} /> Bu site için JavaScript etkin</label
      >
      <textarea
        aria-label="Site JavaScript kodu"
        bind:value={draft.js}
        maxlength={SITE_CODE_MAX}
        placeholder="document.documentElement.dataset.customized = 'true'"
        spellcheck={false}
      ></textarea>
      <p class="warning">
        Yalnız güvendiğiniz kodu çalıştırın. JS sayfa içeriğini ve verilerini okuyabilir,
        değiştirebilir ve ağ isteği yapabilir. Sayfa güvenlik politikaları CSS/JS uygulamasını
        engelleyebilir.
      </p>
    {:else}<p>Bir web sitesi açın veya kayıtlı kurallarınızı yönetin.</p>{/if}
    {#if error}<p role="alert" class="warning">{error}</p>{/if}
    {#if message}<p role="status">{message}</p>{/if}
    <footer>
      <button type="button" onclick={() => void save(true)} disabled={!origin}
        >Siteyi sıfırla</button
      ><button type="button" onclick={() => void save()}>Kaydet</button>
    </footer>
  </dialog>
{/if}

<style>
  .site-dialog {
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
