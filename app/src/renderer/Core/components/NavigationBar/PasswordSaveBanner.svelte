<svelte:options runes={true} />

<script lang="ts">
  import Overlay from '../Overlays/Overlay.svelte'

  export type PasswordSavePrompt = {
    promptId: string
    origin: string
    hostname: string
    username: string
    isUpdate: boolean
  }

  let {
    prompt,
    onDone
  }: {
    prompt: PasswordSavePrompt
    onDone: (message?: string) => void
  } = $props()

  let username = $state('')
  let busy = $state(false)
  let error = $state('')

  $effect(() => {
    username = prompt.username
    error = ''
    busy = false
  })

  const bounds = $derived({
    x: Math.max(12, (typeof window !== 'undefined' ? window.innerWidth : 1200) - 384),
    y: 52,
    width: 368,
    height: 214
  })

  async function save() {
    if (busy) return
    busy = true
    error = ''
    try {
      const res = await window.api.passwordVaultConfirmPrompt(prompt.promptId, username)
      if (res.ok) {
        onDone(
          prompt.isUpdate
            ? `${prompt.hostname} şifresi güncellendi.`
            : `${prompt.hostname} şifresi kasaya kaydedildi.`
        )
      } else {
        error = res.error ?? 'Şifre kaydedilemedi.'
      }
    } catch {
      error = 'Şifre kaydedilemedi.'
    } finally {
      busy = false
    }
  }

  async function dismiss() {
    if (busy) return
    await window.api.passwordVaultDismissPrompt(prompt.promptId)
    onDone()
  }
</script>

<Overlay {bounds} autofocus={false}>
  <div class="save-card" role="dialog" aria-label="Şifre kaydetme önerisi">
    <header class="save-head">
      <strong>{prompt.isUpdate ? 'Şifreyi güncelle?' : 'Şifreyi kasaya kaydet?'}</strong>
      <span class="origin">{prompt.hostname}</span>
    </header>

    <label class="field">
      <span>Kullanıcı adı / E-posta</span>
      <input type="text" bind:value={username} placeholder="kullanici@ornek.com" disabled={busy} />
    </label>

    {#if error}
      <p class="error" role="alert">{error}</p>
    {/if}

    <footer class="actions">
      <button type="button" class="btn" disabled={busy} onclick={() => void dismiss()}>
        Şimdi değil
      </button>
      <button type="button" class="btn primary" disabled={busy} onclick={() => void save()}>
        {busy ? 'Kaydediliyor…' : prompt.isUpdate ? 'Güncelle' : 'Kaydet'}
      </button>
    </footer>
  </div>
</Overlay>

<style lang="scss">
  .save-card {
    display: grid;
    gap: 10px;
    padding: 14px 16px;
    border-radius: 12px;
    border: 1.5px solid light-dark(#1b1712, #524a41);
    background: light-dark(#fbf6ec, #211e1a);
    color: light-dark(#1b1712, #f4eee4);
    box-shadow: 0 10px 26px rgba(0, 0, 0, 0.22);
    font-family: var(--default, Inter, system-ui, sans-serif);
    font-size: 13px;
  }

  .save-head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 8px;

    strong {
      font-size: 0.9rem;
      font-weight: 700;
    }
  }

  .origin {
    font-size: 0.75rem;
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    color: light-dark(#6b5c49, #bfb3a3);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .field {
    display: grid;
    gap: 4px;

    span {
      font-size: 0.75rem;
      color: light-dark(#5f5242, #c7bba9);
    }

    input {
      width: 100%;
      padding: 7px 10px;
      border-radius: 8px;
      border: 1px solid light-dark(rgba(27, 23, 18, 0.2), rgba(255, 255, 255, 0.2));
      background: light-dark(#fff, #2b2722);
      color: inherit;
      font: inherit;
    }
  }

  .error {
    margin: 0;
    font-size: 0.76rem;
    color: #dc2626;
  }

  .actions {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
    margin-top: 2px;
  }

  .btn {
    padding: 6px 12px;
    border-radius: 8px;
    border: 1px solid light-dark(rgba(27, 23, 18, 0.2), rgba(255, 255, 255, 0.2));
    background: transparent;
    color: inherit;
    font: inherit;
    font-size: 0.8rem;
    font-weight: 600;
    cursor: pointer;

    &.primary {
      background: #f2c48d;
      color: #1b1712;
      border-color: #1b1712;
    }
  }
</style>
