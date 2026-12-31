<svelte:options runes={true} />

<script lang="ts">
  import { onDestroy, tick } from 'svelte'
  import { fromStore } from 'svelte/store'
  import { appLanguage, pickLang } from '@deta/utils/i18n'
  import { Icon } from '@deta/icons'
  import { useViewManager } from '@deta/services/views'

  const langState = fromStore(appLanguage)
  const L = (tr: string, en: string) => pickLang(tr, en, langState.current)

  type ActiveEntry = {
    id: string
    origin: string
    username: string
    title: string
    note: string
    source?: 'local' | 'bw' | 'op'
  }

  let {
    open = false,
    onClose
  }: {
    open: boolean
    onClose: () => void
  } = $props()

  const viewManager = useViewManager()

  let loading = $state(false)
  let origin = $state<string | null>(null)
  let hostname = $state<string | null>(null)
  let entries = $state<ActiveEntry[]>([])
  let hasContactProfile = $state(false)
  let encryptionAvailable = $state(true)
  let cliMessage = $state<string | null>(null)
  let statusMsg = $state('')
  let errorMsg = $state('')
  let viewsHidden = false
  let dialogEl: HTMLDivElement | undefined = $state()

  // Only the newest read may write: an older one, from an earlier open, must
  // not replace or clear the result of the newer one.
  let refreshSeq = 0
  let readFailed = $state(false)
  async function refresh() {
    const seq = ++refreshSeq
    loading = true
    readFailed = false
    statusMsg = ''
    errorMsg = ''
    try {
      const info = await window.api.passwordVaultForActivePage()
      if (seq !== refreshSeq) return
      origin = info.origin
      hostname = info.hostname
      entries = info.entries
      hasContactProfile = info.hasContactProfile
      encryptionAvailable = info.encryptionAvailable
      cliMessage = info.cliMessage ?? null
    } catch {
      if (seq !== refreshSeq) return
      // Clear what an earlier read left, so the error never sits next to a
      // previous page's entries or CLI warning.
      origin = null
      hostname = null
      entries = []
      cliMessage = null
      readFailed = true
      errorMsg = L('Şifre kasası bilgisi okunamadı.', 'Could not read password vault information.')
    } finally {
      if (seq === refreshSeq) loading = false
    }
  }

  $effect(() => {
    if (open) {
      if (!viewsHidden) {
        viewsHidden = true
        void viewManager.hideAll()
      }
      void refresh()
      void tick().then(() => dialogEl?.focus())
    } else if (viewsHidden) {
      viewsHidden = false
      void viewManager.showViews()
    }
  })

  onDestroy(() => {
    if (viewsHidden) {
      viewsHidden = false
      void viewManager.showViews()
    }
  })

  async function fillEntry(entry: ActiveEntry) {
    errorMsg = ''
    const res = await window.api.passwordVaultFillEntry(entry.id, entry.source ?? 'local')
    if (res.ok) {
      onClose()
    } else {
      errorMsg =
        res.error ?? L('Giriş bilgileri doldurulamadı.', 'Could not fill login credentials.')
    }
  }

  async function fillGeneratedPassword() {
    errorMsg = ''
    const res = await window.api.passwordVaultFillGenerated({ length: 20, symbols: true })
    if (res.ok) {
      statusMsg = L(
        'Güçlü şifre forma dolduruldu ve 30 sn için panoya kopyalandı.',
        'Strong password filled into the form and copied to clipboard for 30s.'
      )
      setTimeout(() => {
        if (open) onClose()
      }, 600)
    } else {
      errorMsg = res.error ?? L('Güçlü şifre doldurulamadı.', 'Could not fill generated password.')
    }
  }

  async function fillContactProfile() {
    errorMsg = ''
    const res = await window.api.contactProfileFillActive()
    if (res.ok) {
      onClose()
    } else {
      errorMsg =
        res.error ?? L('İletişim profili doldurulamadı.', 'Could not fill contact profile.')
    }
  }

  function openPasswordSettings() {
    onClose()
    window.api.openSettings('passwords')
  }

  function handleKeyDown(event: KeyboardEvent) {
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      onClose()
    }
  }
</script>

{#if open}
  <div
    bind:this={dialogEl}
    class="modal-backdrop"
    role="dialog"
    aria-modal="true"
    aria-label={L('Şifre Kasası ve Otomatik Doldurma', 'Password Vault and Autofill')}
    tabindex="-1"
    onclick={(e) => {
      if (e.target === e.currentTarget) onClose()
    }}
    onkeydown={handleKeyDown}
  >
    <div class="modal-card">
      <header class="modal-head">
        <div>
          <h2>{L('Şifre Kasası ve Otomatik Doldurma', 'Password Vault and Autofill')}</h2>
          {#if origin}
            <p class="origin-pill">{origin}</p>
          {/if}
        </div>
        <button
          type="button"
          class="close-btn"
          aria-label={L('Kapat', 'Close')}
          title={L('Kapat (Esc)', 'Close (Esc)')}
          onclick={onClose}
        >
          <Icon name="close" size="16" />
        </button>
      </header>

      <div class="modal-body">
        {#if !encryptionAvailable}
          <p class="warn-box">
            {L(
              'Sistem anahtarlığı (libsecret / Windows DPAPI) kullanılamıyor. Yerel şifre kasası şifresiz saklanmadığı için devre dışı.',
              'System keychain (libsecret / Windows DPAPI) is unavailable. Local password vault is disabled because passwords are never stored unencrypted.'
            )}
          </p>
        {/if}

        {#if loading}
          <p class="muted">
            {L('Eşleşen kayıtlar kontrol ediliyor…', 'Checking matching entries…')}
          </p>
        {:else if readFailed}
          <!-- The read error below says what happened; the HTTPS note would mislead. -->
        {:else if !origin}
          <p class="muted">
            {L(
              'Otomatik doldurma güvenlik gereği yalnızca',
              'For security, autofill only works on'
            )}
            <strong>HTTPS</strong>
            {L(
              'sayfalarda birebir origin eşleşmesiyle çalışır.',
              'pages with an exact origin match.'
            )}
          </p>
        {:else}
          {#if entries.length > 0}
            <section class="section">
              <h3>{L(`${hostname} için kayıtlı girişler`, `Saved logins for ${hostname}`)}</h3>
              <ul class="entry-list">
                {#each entries as entry (entry.id)}
                  <li>
                    <button type="button" class="entry-btn" onclick={() => void fillEntry(entry)}>
                      <span class="entry-main">
                        <strong
                          >{entry.username || L('(Kullanıcı adı yok)', '(No username)')}</strong
                        >
                        <small>{entry.title}</small>
                      </span>
                      <span class="entry-meta">
                        {#if entry.source === 'bw'}
                          <span class="source-badge">Bitwarden CLI</span>
                        {:else if entry.source === 'op'}
                          <span class="source-badge">1Password CLI</span>
                        {/if}
                        <span class="fill-label">{L('Doldur', 'Fill')}</span>
                      </span>
                    </button>
                  </li>
                {/each}
              </ul>
            </section>
          {:else}
            <p class="muted">
              {#if langState.current === 'en'}
                No saved passwords for <strong>{hostname}</strong>. You'll be prompted to save when
                you sign in, or you can generate a strong password below.
              {:else}
                <strong>{hostname}</strong> için kayıtlı şifre yok. Giriş yaptığında kaydetme önerisi
                gösterilir veya aşağıdan güçlü şifre üretebilirsin.
              {/if}
            </p>
          {/if}
          {#if cliMessage}
            <p class="muted cli-warning" role="status">{cliMessage}</p>
          {/if}

          <section class="quick-actions">
            <button type="button" class="action-btn" onclick={() => void fillGeneratedPassword()}>
              <Icon name="sparkles" size="15" />
              <span>{L('Güçlü şifre üret ve doldur', 'Generate and fill strong password')}</span>
            </button>
            <button
              type="button"
              class="action-btn"
              disabled={!hasContactProfile}
              title={hasContactProfile
                ? L(
                    'Ad, e-posta ve adres alanlarını doldur',
                    'Fill name, email, and address fields'
                  )
                : L(
                    'Önce Ayarlar → Şifreler bölümünden iletişim profilini kaydet',
                    'Save your contact profile in Settings → Passwords first'
                  )}
              onclick={() => void fillContactProfile()}
            >
              <Icon name="user" size="15" />
              <span>
                {hasContactProfile
                  ? L('İletişim profilini doldur', 'Fill contact profile')
                  : L('İletişim profili ayarlanmadı', 'Contact profile not set')}
              </span>
            </button>
          </section>
        {/if}

        {#if statusMsg}
          <p class="status-msg">{statusMsg}</p>
        {/if}
        {#if errorMsg}
          <p class="error-msg" role="alert">{errorMsg}</p>
        {/if}
      </div>

      <footer class="modal-foot">
        <button type="button" class="link-btn" onclick={openPasswordSettings}>
          {L(
            'Şifre kasasını ve göç ayarlarını yönet…',
            'Manage password vault and import settings…'
          )}
        </button>
        <span class="hint">{L('Ctrl+Shift+L · Esc ile kapat', 'Ctrl+Shift+L · Esc to close')}</span>
      </footer>
    </div>
  </div>
{/if}

<style lang="scss">
  .modal-backdrop {
    position: fixed;
    inset: 0;
    z-index: 9999;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 20px;
    background: rgba(15, 13, 10, 0.45);
    backdrop-filter: blur(4px);
    app-region: no-drag;
  }

  .modal-card {
    width: min(460px, 100%);
    max-height: 82vh;
    display: flex;
    flex-direction: column;
    overflow: hidden;
    border-radius: 14px;
    border: 1.5px solid light-dark(#1b1712, #4b433a);
    background: light-dark(#fbf6ec, #1f1c18);
    color: light-dark(#1b1712, #f5efe6);
    box-shadow: 0 18px 40px rgba(0, 0, 0, 0.25);
  }

  .modal-head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 12px;
    padding: 16px 18px 12px;
    border-bottom: 1px solid light-dark(rgba(27, 23, 18, 0.12), rgba(255, 255, 255, 0.12));

    h2 {
      margin: 0;
      font-size: 1rem;
      font-weight: 700;
    }
  }

  .origin-pill {
    margin: 4px 0 0;
    font-size: 0.78rem;
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    color: light-dark(#6b5c49, #c4b7a5);
  }

  .close-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 30px;
    height: 30px;
    border-radius: 8px;
    border: 1px solid light-dark(rgba(27, 23, 18, 0.15), rgba(255, 255, 255, 0.15));
    background: transparent;
    color: inherit;
    cursor: pointer;

    &:hover {
      background: light-dark(rgba(27, 23, 18, 0.06), rgba(255, 255, 255, 0.08));
    }
  }

  .modal-body {
    display: grid;
    gap: 14px;
    padding: 16px 18px;
    overflow-y: auto;
  }

  .section h3 {
    margin: 0 0 8px;
    font-size: 0.82rem;
    font-weight: 650;
    color: light-dark(#5f5242, #c9bca9);
  }

  .entry-list {
    margin: 0;
    padding: 0;
    list-style: none;
    display: grid;
    gap: 6px;
  }

  .entry-btn {
    width: 100%;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 10px 12px;
    border-radius: 10px;
    border: 1px solid light-dark(rgba(27, 23, 18, 0.14), rgba(255, 255, 255, 0.14));
    background: light-dark(#fff, #292520);
    color: inherit;
    text-align: left;
    cursor: pointer;

    &:hover {
      border-color: #c9853e;
      background: light-dark(#fff9ef, #312c26);
    }
  }

  .entry-main {
    display: grid;
    gap: 2px;
    min-width: 0;

    strong {
      font-size: 0.88rem;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    small {
      font-size: 0.76rem;
      color: light-dark(#6b5c49, #bfb3a3);
    }
  }

  .entry-meta {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-shrink: 0;
  }

  .source-badge {
    font-size: 0.7rem;
    font-weight: 650;
    padding: 2px 7px;
    border-radius: 999px;
    background: rgba(73, 130, 165, 0.16);
    color: light-dark(#2c5e7c, #8cc3e3);
  }

  .fill-label {
    font-size: 0.78rem;
    font-weight: 650;
    padding: 4px 10px;
    border-radius: 8px;
    background: #f2c48d;
    color: #1b1712;
  }

  .quick-actions {
    display: grid;
    gap: 8px;
    padding-top: 4px;
  }

  .action-btn {
    display: flex;
    align-items: center;
    gap: 8px;
    width: 100%;
    padding: 9px 12px;
    border-radius: 10px;
    border: 1px solid light-dark(rgba(27, 23, 18, 0.16), rgba(255, 255, 255, 0.16));
    background: transparent;
    color: inherit;
    font: inherit;
    font-size: 0.85rem;
    font-weight: 600;
    cursor: pointer;

    &:hover:not(:disabled) {
      background: light-dark(rgba(27, 23, 18, 0.05), rgba(255, 255, 255, 0.07));
    }

    &:disabled {
      opacity: 0.5;
      cursor: not-allowed;
    }
  }

  .cli-warning {
    color: light-dark(#9a4b00, #f0b46a);
  }

  .muted {
    margin: 0;
    font-size: 0.84rem;
    line-height: 1.5;
    color: light-dark(#5f5242, #c9bca9);
  }

  .warn-box {
    margin: 0;
    padding: 10px 12px;
    border-radius: 10px;
    background: rgba(217, 119, 6, 0.14);
    font-size: 0.82rem;
    line-height: 1.45;
  }

  .status-msg {
    margin: 0;
    font-size: 0.82rem;
    color: light-dark(#15803d, #86efac);
  }

  .error-msg {
    margin: 0;
    font-size: 0.82rem;
    color: #dc2626;
  }

  .modal-foot {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 12px 18px;
    border-top: 1px solid light-dark(rgba(27, 23, 18, 0.12), rgba(255, 255, 255, 0.12));
  }

  .link-btn {
    border: none;
    background: none;
    padding: 0;
    color: #c9853e;
    font: inherit;
    font-size: 0.82rem;
    font-weight: 650;
    cursor: pointer;

    &:hover {
      text-decoration: underline;
    }
  }

  .hint {
    font-size: 0.74rem;
    color: light-dark(#6b5c49, #afa394);
  }
</style>
