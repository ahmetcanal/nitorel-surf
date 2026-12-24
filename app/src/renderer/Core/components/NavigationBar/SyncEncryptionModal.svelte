<script lang="ts">
  import { onMount } from 'svelte'
  import { useViewManager, ViewManagerEmitterNames } from '@deta/services/views'
  let { captureState, onClose }: { captureState: () => unknown; onClose: () => void } = $props()
  const viewManager = useViewManager()
  let status = $state<'loading' | 'new' | 'locked' | 'on' | 'error'>('loading')
  let passphrase = $state('')
  let repeat = $state('')
  let resetting = $state(false)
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
      error = 'İşlem tamamlanamadı.'
      if (status === 'loading') status = 'error'
    } finally {
      busy = false
    }
  }

  function submit() {
    if (busy) return
    if (creating && (passphrase.length < 12 || passphrase !== repeat)) {
      error = 'En az 12 karakter girin; parolalar aynı olmalı.'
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
    <h2 id="sync-encryption-title">Senkron şifrelemesi</h2>
    <button type="button" onclick={onClose} disabled={busy} aria-label="Kapat">×</button>
  </header>
  <p>
    Sekme, alan ve koleksiyon senkronunu bu cihazda şifreler. Not kasası kapsam dışıdır. Parola
    unutulursa bulut kopyası okunamaz. Diğer cihazlardaki Surf de güncel olmalı.
  </p>
  {#if status === 'loading'}<p role="status">Yükleniyor…</p>
  {:else if status === 'error'}<p role="alert">{error}</p>
  {:else if status === 'on' && !resetting}
    <p role="status">Bu cihazda açık.</p>
    {#if error}<p role="alert">{error}</p>{/if}
    <footer>
      <button type="button" disabled={busy} onclick={() => void run('forget')}
        >Anahtarı bu cihazdan sil</button
      >
      <button type="button" disabled={busy} onclick={onClose}>Kapat</button>
    </footer>
  {:else}
    <form
      onsubmit={(e) => {
        e.preventDefault()
        submit()
      }}
    >
      {#if resetting}<p>Bulut kopyası bu cihazdaki düzenle değiştirilecek.</p>{/if}
      <label
        >Senkron parolası<input
          type="password"
          autocomplete={creating ? 'new-password' : 'current-password'}
          maxlength="128"
          bind:value={passphrase}
          required
          disabled={busy}
        /></label
      >
      {#if creating}
        <label
          >Parola tekrar<input
            type="password"
            autocomplete="new-password"
            maxlength="128"
            bind:value={repeat}
            required
            disabled={busy}
          /></label
        >
      {/if}
      {#if error}<p role="alert">{error}</p>{/if}
      <footer>
        {#if status === 'locked' && !resetting}<button
            type="button"
            disabled={busy}
            onclick={() => (resetting = true)}>Parolamı unuttum</button
          >{/if}
        <button type="button" disabled={busy} onclick={onClose}>Vazgeç</button>
        <button type="submit" disabled={busy || !passphrase}
          >{busy ? 'İşleniyor…' : creating ? 'Şifrelemeyi aç' : 'Kilidi aç'}</button
        >
      </footer>
    </form>
  {/if}
</dialog>

<style>
  dialog {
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
    padding: 20px;
    border: 1px solid light-dark(#d5cbbb, #544c43);
    border-radius: 12px;
    color: light-dark(#201b16, #f4eee3);
    background: light-dark(#fbf6ec, #211e1b);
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
  h2 {
    font-size: 1rem;
    margin: 0;
  }
  p {
    font-size: 0.85rem;
    line-height: 1.5;
  }
  form,
  label {
    display: grid;
    gap: 8px;
  }
  label {
    font-size: 0.85rem;
  }
  input,
  button {
    color: inherit;
    background: transparent;
    border: 1px solid light-dark(#d5cbbb, #544c43);
    padding: 8px;
    border-radius: 6px;
  }
  input {
    min-width: 0;
  }
  button {
    cursor: pointer;
  }
  button:disabled {
    opacity: 0.5;
    cursor: default;
  }
  footer {
    flex-wrap: wrap;
    margin-top: 8px;
    justify-content: flex-end;
    /* The save button stays visible when a short window makes the dialog scroll. */
    position: sticky;
    bottom: -20px;
    padding: 8px 0 20px;
    margin-bottom: -20px;
    background: light-dark(#fbf6ec, #211e1b);
  }
  footer button {
    white-space: nowrap;
  }
</style>
