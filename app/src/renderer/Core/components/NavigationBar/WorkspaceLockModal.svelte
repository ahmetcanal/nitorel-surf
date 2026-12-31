<script lang="ts">
  import { onMount, tick } from 'svelte'
  import { fromStore } from 'svelte/store'
  import { appLanguage, pickLang } from '@deta/utils/i18n'
  import { useViewManager, ViewManagerEmitterNames } from '@deta/services/views'
  import type { WorkspaceLockRequest } from './workspaceLockRequest'

  const langState = fromStore(appLanguage)
  const L = (tr: string, en: string) => pickLang(tr, en, langState.current)
  let { request, onClose }: { request: WorkspaceLockRequest; onClose: () => void } = $props()
  const viewManager = useViewManager()
  let status = $state<'locked' | 'unlocked' | 'error' | 'loading'>('loading')
  let password = $state('')
  let newPassword = $state('')
  let repeat = $state('')
  let busy = $state(false)
  let error = $state('')
  let panel: HTMLDialogElement
  let footerEl = $state<HTMLElement>()
  let errorEl = $state<HTMLParagraphElement>()
  // Scroll the focused field, then the error line, clear of the sticky button
  // row. The error goes last so it stays in view when both cannot fit.
  function keepClearOfFooter() {
    const focused = document.activeElement
    if (focused instanceof HTMLElement && focused !== panel && panel.contains(focused)) {
      focused.scrollIntoView({ block: 'nearest' })
    }
    errorEl?.scrollIntoView({ block: 'nearest' })
  }
  // The sticky button row can wrap to a second line; keep the scroll inset as
  // tall as the row, and when the row grows, scroll what it would cover again.
  $effect(() => {
    const footer = footerEl
    if (!footer) return undefined
    const sync = () => {
      panel.style.setProperty('--footer-inset', `${footer.offsetHeight + 8}px`)
      keepClearOfFooter()
    }
    sync()
    const observer = new ResizeObserver(sync)
    observer.observe(footer)
    return () => observer.disconnect()
  })
  // A new error scrolls into view above the button row.
  $effect(() => {
    if (error && errorEl) keepClearOfFooter()
  })
  onMount(() => {
    let alive = true
    void viewManager.hideAll()
    // Opened from the command palette, the palette's own close shows the page again
    // (showViews re-activates the tab after an async round trip) and lands after this
    // hideAll, which left the dialog behind the page. While the dialog is open, hide any
    // view that gets activated.
    const stopHidingActivated = viewManager.on(ViewManagerEmitterNames.ACTIVATED, () => {
      if (alive) void viewManager.hideAll()
    })
    panel.showModal()
    void window.api
      .workspaceLockStatus({ id: request.id, name: request.name })
      .then((s) => {
        if (alive) {
          status = s
          void tick().then(() => panel.querySelector('input')?.focus())
        }
      })
      .catch(() => {
        if (alive) status = 'error'
      })
    return () => {
      alive = false
      stopHidingActivated()
      password = ''
      newPassword = ''
      repeat = ''
      void viewManager.showViews()
    }
  })
  async function submit(action: 'open' | 'reset' | 'set' | 'remove') {
    if (busy || status === 'loading' || status === 'error') return
    if (action === 'set' && (newPassword.length < 8 || newPassword !== repeat)) {
      error = L(
        'En az 8 karakter girin; parolalar aynı olmalı.',
        'Enter at least 8 characters; passwords must match.'
      )
      return
    }
    busy = true
    error = ''
    try {
      const ok = await window.api.workspaceLockAction({
        id: request.id,
        name: request.name,
        url: request.url,
        action,
        password,
        newPassword: action === 'set' ? newPassword : undefined
      })
      if (ok) onClose()
      else
        error = L(
          'İşlem tamamlanamadı. Parolayı kontrol edin, birkaç saniye bekleyin. Kilit değişikliği için izole pencere kapalı olmalı.',
          'Operation could not be completed. Check your password and wait a few seconds. The isolated window must be closed to change lock settings.'
        )
    } catch {
      error = L('İşlem tamamlanamadı.', 'Operation could not be completed.')
    } finally {
      busy = false
      password = ''
      newPassword = ''
      repeat = ''
    }
  }
</script>

<dialog
  bind:this={panel}
  oncancel={(e) => {
    e.preventDefault()
    if (!busy) onClose()
  }}
  aria-labelledby="workspace-lock-title"
>
  <header>
    <h2 id="workspace-lock-title">{request.name} · {L('Oturum kilidi', 'Session lock')}</h2>
    <button type="button" onclick={onClose} disabled={busy} aria-label={L('Kapat', 'Close')}
      >×</button
    >
  </header>
  <p>
    {L(
      'Yalnız bağımsız profil penceresini korur. Disk şifrelemesi değildir. Unutulan parola için kurtarma mekanizması yoktur.',
      'Only protects the isolated profile window. This is not disk encryption. There is no recovery mechanism for a forgotten password.'
    )}
  </p>
  {#if status === 'loading'}<p role="status">{L('Yükleniyor…', 'Loading…')}</p>
  {:else if status === 'error'}<p role="alert">
      {L('Kilit verisi okunamadı; erişim durduruldu.', 'Could not read lock data; access blocked.')}
    </p>
  {:else}
    <form
      onsubmit={(e) => {
        e.preventDefault()
        void submit(request.mode === 'manage' ? 'set' : request.mode)
      }}
    >
      {#if status === 'locked'}
        <label
          >{L('Mevcut parola', 'Current password')}<input
            type="password"
            autocomplete="current-password"
            maxlength="128"
            bind:value={password}
            required
            disabled={busy}
          /></label
        >
      {/if}
      {#if request.mode === 'manage'}
        <label
          >{L('Yeni parola', 'New password')}<input
            type="password"
            autocomplete="new-password"
            minlength="8"
            maxlength="128"
            bind:value={newPassword}
            disabled={busy}
          /></label
        >
        <label
          >{L('Yeni parola tekrar', 'Confirm new password')}<input
            type="password"
            autocomplete="new-password"
            minlength="8"
            maxlength="128"
            bind:value={repeat}
            disabled={busy}
          /></label
        >
      {/if}
      {#if error}<p bind:this={errorEl} role="alert">{error}</p>{/if}
      <footer bind:this={footerEl}>
        {#if request.mode === 'manage' && status === 'locked'}<button
            type="button"
            disabled={busy || !password}
            onclick={() => void submit('remove')}>{L('Kilidi kaldır', 'Remove lock')}</button
          >{/if}
        <button type="button" disabled={busy} onclick={onClose}>{L('Vazgeç', 'Cancel')}</button>
        <button type="submit" disabled={busy || (status === 'locked' && !password)}
          >{busy
            ? L('İşleniyor…', 'Processing…')
            : request.mode === 'manage'
              ? L('Parolayı kaydet', 'Save password')
              : request.mode === 'reset'
                ? L('Devam et', 'Continue')
                : L('Oturumu aç', 'Open session')}</button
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
