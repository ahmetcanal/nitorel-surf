<script lang="ts">
  import { onMount } from 'svelte'
  import { fromStore } from 'svelte/store'
  import { appLanguage, pickLang } from '@deta/utils/i18n'
  import { useViewManager, ViewManagerEmitterNames } from '@deta/services/views'

  const langState = fromStore(appLanguage)
  const L = (tr: string, en: string) => pickLang(tr, en, langState.current)
  let { captureState, onClose }: { captureState: () => unknown; onClose: () => void } = $props()
  const viewManager = useViewManager()
  let status = $state<'loading' | 'new' | 'locked' | 'on' | 'error'>('loading')
  let passphrase = $state('')
  let repeat = $state('')
  let resetting = $state(false)
  let reveal = $state(false)
  let busy = $state(false)
  let error = $state('')
  let panel: HTMLDialogElement
  const creating = $derived(status === 'new' || resetting)

  async function run(action: 'status' | 'unlock' | 'reset' | 'forget') {
    busy = true
    error = ''
    try {
      const result = await window.api.surfSyncEncryption(
        action,
        passphrase,
        action === 'reset' ? captureState() : undefined
      )
      if (result.ok) {
        status = result.state
        passphrase = ''
        repeat = ''
        resetting = false
      } else {
        error = result.error
        if (status === 'loading') status = 'error'
      }
    } catch {
      error = L('İşlem tamamlanamadı.', 'Operation could not be completed.')
      if (status === 'loading') status = 'error'
    } finally {
      busy = false
    }
  }

  function submit() {
    if (busy) return
    if (creating && (passphrase.length < 12 || passphrase !== repeat)) {
      error = L(
        'En az 12 karakter girin; parolalar aynı olmalı.',
        'Enter at least 12 characters; passphrases must match.'
      )
      return
    }
    void run(resetting ? 'reset' : 'unlock')
  }

  onMount(() => {
    let alive = true
    void viewManager.hideAll()
    // The command palette's own close shows the page again after this hideAll.
    const stopHidingActivated = viewManager.on(ViewManagerEmitterNames.ACTIVATED, () => {
      if (alive) void viewManager.hideAll()
    })
    panel.showModal()
    void run('status')
    return () => {
      alive = false
      stopHidingActivated()
      passphrase = ''
      repeat = ''
      void viewManager.showViews()
    }
  })
</script>

<dialog
  bind:this={panel}
  oncancel={(e) => {
    e.preventDefault()
    if (!busy) onClose()
  }}
  aria-labelledby="sync-encryption-title"
>
  <header>
    <h2 id="sync-encryption-title">{L('Senkron şifrelemesi', 'Sync encryption')}</h2>
    <button type="button" onclick={onClose} disabled={busy} aria-label={L('Kapat', 'Close')}
      >×</button
    >
  </header>
  <p>
    {L(
      'Sekme, alan ve koleksiyon senkronunu bu cihazda şifreler. Not kasası kapsam dışıdır. Parola unutulursa bulut kopyası okunamaz. Diğer cihazlardaki Surf de güncel olmalı.',
      'Encrypts tab, workspace, and collection sync on this device. Notes vault is excluded. If the passphrase is forgotten, the cloud copy cannot be read. Surf on other devices must also be up to date.'
    )}
  </p>
  {#if status === 'loading'}<p role="status">{L('Yükleniyor…', 'Loading…')}</p>
  {:else if status === 'error'}<p role="alert">{error}</p>
  {:else if status === 'on' && !resetting}
    <p class="on" role="status">{L('Bu cihazda açık.', 'Enabled on this device.')}</p>
    {#if error}<p role="alert">{error}</p>{/if}
    <footer>
      <button type="button" disabled={busy} onclick={() => void run('forget')}
        >{L('Anahtarı bu cihazdan sil', 'Remove key from this device')}</button
      >
      <button type="button" disabled={busy} onclick={onClose}>{L('Kapat', 'Close')}</button>
    </footer>
  {:else}
    <form
      onsubmit={(e) => {
        e.preventDefault()
        submit()
      }}
    >
      {#if resetting}<p>
          {L(
            'Bulut kopyası bu cihazdaki düzenle değiştirilecek.',
            'The cloud copy will be replaced with the layout on this device.'
          )}
        </p>{/if}
      <label
        >{L('Senkron parolası', 'Sync passphrase')}<input
          type={reveal ? 'text' : 'password'}
          autocomplete={creating ? 'new-password' : 'current-password'}
          spellcheck="false"
          maxlength="128"
          bind:value={passphrase}
          required
          disabled={busy}
        /></label
      >
      {#if creating}
        <label
          >{L('Parola tekrar', 'Confirm passphrase')}<input
            type={reveal ? 'text' : 'password'}
            autocomplete="new-password"
            spellcheck="false"
            maxlength="128"
            bind:value={repeat}
            required
            disabled={busy}
          /></label
        >
      {/if}
      <label class="reveal"
        ><input type="checkbox" bind:checked={reveal} />{L(
          'Parolayı göster',
          'Show passphrase'
        )}</label
      >
      {#if creating}<p class="hint">{L('En az 12 karakter.', 'At least 12 characters.')}</p>{/if}
      {#if error}<p role="alert">{error}</p>{/if}
      <footer>
        {#if status === 'locked' && !resetting}<button
            class="link"
            type="button"
            disabled={busy}
            onclick={() => (resetting = true)}>{L('Parolamı unuttum', 'Forgot passphrase')}</button
          >{/if}
        <button type="button" disabled={busy} onclick={onClose}>{L('Vazgeç', 'Cancel')}</button>
        <button class="primary" type="submit" disabled={busy || !passphrase}
          >{busy
            ? L('İşleniyor…', 'Processing…')
            : creating
              ? L('Şifrelemeyi aç', 'Enable encryption')
              : L('Kilidi aç', 'Unlock')}</button
        >
      </footer>
    </form>
  {/if}
</dialog>

<style>
  dialog {
    /* Core sets the --nt-* tokens (assets/nitorel-theme.css); the fallbacks cover its absence. */
    --ink: var(--nt-ink, light-dark(#1b1712, #efe4cf));
    --paper: var(--nt-paper, light-dark(#fbf6ec, #1c1915));
    --card: var(--nt-card, light-dark(#ffffff, #26221c));
    --edge: var(--nt-line, light-dark(#1b1712, #4a4236));
    --soft: var(--nt-ink-soft, light-dark(#5b544a, #b9ae9c));
    /* The app's global reset (`* { margin: 0 }`) removed the UA `margin: auto` that centres a
       modal dialog, so it sat in the window's top-left corner and its buttons could fall
       outside the window. */
    box-sizing: border-box;
    margin: auto;
    width: min(440px, calc(100vw - 32px));
    max-height: min(80vh, calc(100vh - 32px));
    overflow: auto;
    /* A focused field or the error line scrolls clear of the sticky button row;
       --footer-inset follows the row's real height. */
    scroll-padding-bottom: var(--footer-inset, 96px);
    padding: 24px;
    border: 1.5px solid var(--edge);
    border-radius: 16px;
    color: var(--ink);
    background: var(--paper);
    box-shadow: 4px 4px 0 var(--nt-shadow, light-dark(#1b1712, #000000));
  }
  dialog::backdrop {
    background: #0006;
  }
  header,
  footer {
    display: flex;
    gap: 8px;
    align-items: center;
    justify-content: space-between;
  }
  header button {
    padding: 0;
    width: 32px;
    height: 32px;
    border: 0;
    font-size: 1.2rem;
  }
  h2 {
    font-size: 1.15rem;
    font-weight: 700;
    margin: 0;
  }
  p {
    font-size: 0.85rem;
    line-height: 1.55;
    margin: 10px 0;
    color: var(--soft);
  }
  p[role='alert'] {
    color: light-dark(#b3261e, #f2b8b5);
    font-weight: 600;
  }
  p.on {
    color: var(--ink);
    font-weight: 600;
  }
  p.hint {
    margin: 0;
  }
  form,
  label {
    display: grid;
    gap: 6px;
  }
  form {
    gap: 12px;
  }
  label {
    font-size: 0.82rem;
    font-weight: 600;
  }
  label.reveal {
    display: flex;
    align-items: center;
    gap: 8px;
    font-weight: 500;
    cursor: pointer;
  }
  input,
  button {
    color: inherit;
    font: inherit;
  }
  input:not([type='checkbox']) {
    min-width: 0;
    min-height: 42px;
    padding: 8px 12px;
    border: 1.5px solid var(--edge);
    border-radius: 10px;
    background: var(--card);
  }
  input[type='checkbox'] {
    width: 16px;
    height: 16px;
    accent-color: #c9853e;
  }
  button {
    min-height: 38px;
    padding: 0 16px;
    border: 1.5px solid var(--edge);
    border-radius: 10px;
    background: transparent;
    font-size: 0.88rem;
    font-weight: 600;
    cursor: pointer;
  }
  button.primary {
    background: var(--nt-peach, #f2c48d);
    color: #1b1712;
  }
  button.link {
    margin-right: auto;
    padding: 0;
    border: 0;
    text-decoration: underline;
  }
  button:focus-visible,
  input:focus-visible {
    outline: 2px solid #c9853e;
    outline-offset: 2px;
  }
  button:disabled {
    opacity: 0.45;
    cursor: default;
  }
  footer {
    flex-wrap: wrap;
    margin-top: 8px;
    justify-content: flex-end;
    /* The save button stays visible when a short window makes the dialog scroll. */
    position: sticky;
    bottom: -24px;
    padding: 8px 0 24px;
    margin-bottom: -24px;
    background: var(--paper);
  }
  footer button {
    white-space: nowrap;
  }
</style>
