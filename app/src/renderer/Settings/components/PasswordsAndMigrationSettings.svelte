<script lang="ts">
  import { onMount, onDestroy } from 'svelte'
  import { appLanguage, pickLang, type AppLanguage } from '@deta/utils/i18n'
  import type { UserSettings } from '@deta/types'

  let currentLang: AppLanguage = appLanguage.get()
  let L: (tr: string, en: string) => string = (tr, en) => pickLang(tr, en, currentLang)
  onDestroy(
    appLanguage.subscribe((lang) => {
      currentLang = lang
      L = (tr, en) => pickLang(tr, en, lang)
    })
  )

  export let settings: UserSettings | undefined
  export let onUpdateSettings: (patch: Partial<UserSettings>) => void

  type PublicEntry = {
    id: string
    origin: string
    username: string
    title: string
    note: string
    createdAt: string
    updatedAt: string
    lastUsedAt?: string
  }

  type VaultStatus = {
    encryptionAvailable: boolean
    backendLabel: string
    count: number
    clis: { bw: boolean; op: boolean }
    cliMessage?: string | null
  }

  type ContactProfile = {
    fullName: string
    email: string
    phone: string
    address: string
    city: string
    postalCode: string
    country: string
  }

  let status: VaultStatus | null = null
  let entries: PublicEntry[] = []
  let loading = true
  let query = ''

  // Migration state
  let guideBrowser: 'chromium' | 'firefox' | 'bitwarden' = 'chromium'
  let migrationBusy = false
  let migrationNote = ''
  let migrationError = ''

  // Encrypted backup state
  let backupPassphrase = ''
  let backupBusy = false
  let backupNote = ''
  let backupError = ''

  // Add entry form state
  let showAddForm = false
  let newOrigin = ''
  let newUsername = ''
  let newPassword = ''
  let newTitle = ''
  let addError = ''
  let addBusy = false

  // Reveal / copy state
  let revealedId: string | null = null
  let revealedSecret = ''
  let copyNoticeId: string | null = null

  // Contact profile state
  let profile: ContactProfile = {
    fullName: '',
    email: '',
    phone: '',
    address: '',
    city: '',
    postalCode: '',
    country: ''
  }
  let profileBusy = false
  let profileNote = ''

  function getMigrationHints(
    browser: 'chromium' | 'firefox' | 'bitwarden',
    lang: AppLanguage
  ): { bookmarks: string; passwords: string } {
    if (browser === 'firefox') {
      return {
        bookmarks: pickLang(
          'Firefox → Yer İmlerini Yönet → İçe Aktar ve Yedekle → HTML olarak dışa aktar (.html)',
          'Firefox → Manage Bookmarks → Import and Backup → Export Bookmarks to HTML (.html)',
          lang
        ),
        passwords: pickLang(
          'Ayarlar → Gizlilik ve Güvenlik → Kayıtlı Hesaplar → ⋯ → Hesapları dışa aktar (.csv)',
          'Settings → Privacy & Security → Saved Logins → ⋯ → Export Logins (.csv)',
          lang
        )
      }
    }
    if (browser === 'bitwarden') {
      return {
        bookmarks: pickLang(
          'Yer imleri için tarayıcından aldığın HTML dosyasını kullanabilirsin.',
          'For bookmarks, you can use the HTML file exported from your browser.',
          lang
        ),
        passwords: pickLang(
          'Bitwarden → Araçlar → Kasayı Dışa Aktar → .csv biçimi',
          'Bitwarden → Tools → Export Vault → .csv format',
          lang
        )
      }
    }
    return {
      bookmarks: pickLang(
        'Chrome / Brave / Edge → Yer İmleri Yöneticisi → ⋮ → Yer imlerini dışa aktar (.html)',
        'Chrome / Brave / Edge → Bookmark Manager → ⋮ → Export bookmarks (.html)',
        lang
      ),
      passwords: pickLang(
        'Ayarlar → Şifre Yöneticisi → Ayarlar → Şifreleri dışa aktar (.csv)',
        'Settings → Password Manager → Settings → Export passwords (.csv)',
        lang
      )
    }
  }

  // Only the newest refresh may write: an older one (slower CLI probe) must not
  // overwrite the state for the CLI picked since.
  let refreshSeq = 0
  async function refreshVault() {
    const seq = ++refreshSeq
    try {
      const [s, list] = await Promise.all([
        window.api.passwordVaultStatus(),
        window.api.passwordVaultList()
      ])
      if (seq !== refreshSeq) return
      status = s
      entries = list ?? []
    } catch {
      if (seq === refreshSeq) entries = []
    } finally {
      // An older refresh must not end the loading state of a newer one.
      if (seq === refreshSeq) loading = false
    }
  }

  async function loadProfile() {
    try {
      const saved = await window.api.contactProfileGet()
      if (saved) profile = saved
    } catch {
      // ignore
    }
  }

  onMount(() => {
    void refreshVault()
    void loadProfile()
  })

  function filterEntries(list: PublicEntry[], qRaw: string): PublicEntry[] {
    const q = qRaw.trim().toLowerCase()
    if (!q) return list
    return list.filter(
      (item) =>
        item.origin.toLowerCase().includes(q) ||
        item.username.toLowerCase().includes(q) ||
        item.title.toLowerCase().includes(q)
    )
  }

  async function handleImportBookmarks() {
    if (migrationBusy) return
    migrationBusy = true
    migrationNote = ''
    migrationError = ''
    try {
      const res = await window.api.browserMigrationImportBookmarksHtml()
      if (res.canceled) return
      if (res.error) {
        migrationError = res.error
        return
      }
      const dupText =
        res.duplicatesSkipped && res.duplicatesSkipped > 0
          ? L(
              ` (${res.duplicatesSkipped} mevcut kayıt atlandı)`,
              ` (${res.duplicatesSkipped} existing entries skipped)`
            )
          : ''
      migrationNote = L(
        `Yer imleri aktarıldı: ${res.foldersCreated ?? 0} klasör, ${res.linksAdded ?? 0} bağlantı${dupText}.`,
        `Bookmarks imported: ${res.foldersCreated ?? 0} folders, ${res.linksAdded ?? 0} links${dupText}.`
      )
    } catch {
      migrationError = L('Yer imi dosyası aktarılamadı.', 'Failed to import bookmarks file.')
    } finally {
      migrationBusy = false
    }
  }

  async function handleImportPasswordsCsv() {
    if (migrationBusy) return
    migrationBusy = true
    migrationNote = ''
    migrationError = ''
    try {
      const res = await window.api.passwordVaultImportCsv()
      if (res.canceled) return
      if (res.error) {
        migrationError = res.error
        return
      }
      const s = res.summary
      if (s) {
        const extra: string[] = []
        if (s.updated > 0) extra.push(L(`${s.updated} güncellendi`, `${s.updated} updated`))
        if (s.duplicatesSkipped > 0)
          extra.push(
            L(`${s.duplicatesSkipped} tekrar atlandı`, `${s.duplicatesSkipped} duplicates skipped`)
          )
        if (s.skippedInvalid > 0)
          extra.push(
            L(
              `${s.skippedInvalid} HTTPS olmayan/geçersiz satır atlandı`,
              `${s.skippedInvalid} non-HTTPS/invalid rows skipped`
            )
          )
        migrationNote = L(
          `Şifreler aktarıldı: ${s.added} yeni kayıt${extra.length ? ` (${extra.join(', ')})` : ''}.`,
          `Passwords imported: ${s.added} new entries${extra.length ? ` (${extra.join(', ')})` : ''}.`
        )
      }
      await refreshVault()
    } catch {
      migrationError = L('CSV şifre dosyası aktarılamadı.', 'Failed to import CSV password file.')
    } finally {
      migrationBusy = false
    }
  }

  async function handleExportEncrypted() {
    if (backupBusy) return
    backupNote = ''
    backupError = ''
    if (backupPassphrase.length < 8) {
      backupError = L(
        'Şifreli dışa aktarma için en az 8 karakterli bir parola gir.',
        'Enter a passphrase of at least 8 characters for encrypted export.'
      )
      return
    }
    backupBusy = true
    try {
      const res = await window.api.passwordVaultExportEncrypted(backupPassphrase)
      if (res.canceled) return
      if (res.error) {
        backupError = res.error
        return
      }
      backupNote = L(
        `${res.count ?? 0} şifre kaydı AES-256-GCM ile şifrelenerek dışa aktarıldı.`,
        `${res.count ?? 0} password entries exported encrypted with AES-256-GCM.`
      )
      backupPassphrase = ''
    } catch {
      backupError = L('Şifreli dışa aktarma başarısız oldu.', 'Encrypted export failed.')
    } finally {
      backupBusy = false
    }
  }

  async function handleImportEncrypted() {
    if (backupBusy) return
    backupNote = ''
    backupError = ''
    if (!backupPassphrase) {
      backupError = L(
        'Şifreli yedeği açmak için parolasını gir.',
        'Enter the passphrase to unlock the encrypted backup.'
      )
      return
    }
    backupBusy = true
    try {
      const res = await window.api.passwordVaultImportEncrypted(backupPassphrase)
      if (res.canceled) return
      if (res.error) {
        backupError = res.error
        return
      }
      const s = res.summary
      backupNote = s
        ? L(
            `Şifreli yedek içe aktarıldı: ${s.added} eklendi, ${s.updated} güncellendi.`,
            `Encrypted backup imported: ${s.added} added, ${s.updated} updated.`
          )
        : L('Şifreli yedek içe aktarıldı.', 'Encrypted backup imported.')
      backupPassphrase = ''
      await refreshVault()
    } catch {
      backupError = L('Şifreli yedek içe aktarılamadı.', 'Failed to import encrypted backup.')
    } finally {
      backupBusy = false
    }
  }

  async function handleGenerateNewPassword() {
    const generated = await window.api.passwordVaultGenerate({ length: 20, symbols: true })
    if (generated) newPassword = generated
  }

  async function handleAddEntry() {
    if (addBusy) return
    addError = ''
    const rawOrigin = newOrigin.trim()
    const normalized = /^https:\/\//i.test(rawOrigin) ? rawOrigin : `https://${rawOrigin}`
    addBusy = true
    try {
      const res = await window.api.passwordVaultSave({
        origin: normalized,
        username: newUsername.trim(),
        password: newPassword,
        title: newTitle.trim() || undefined
      })
      if (!res.ok) {
        addError = res.error
        return
      }
      newOrigin = ''
      newUsername = ''
      newPassword = ''
      newTitle = ''
      showAddForm = false
      await refreshVault()
    } catch {
      addError = L('Kayıt eklenemedi.', 'Failed to add entry.')
    } finally {
      addBusy = false
    }
  }

  async function toggleReveal(id: string) {
    if (revealedId === id) {
      revealedId = null
      revealedSecret = ''
      return
    }
    const secret = await window.api.passwordVaultReveal(id)
    if (secret !== null) {
      revealedId = id
      revealedSecret = secret
    }
  }

  async function handleCopy(id: string) {
    const ok = await window.api.passwordVaultCopy(id)
    if (ok) {
      copyNoticeId = id
      setTimeout(() => {
        if (copyNoticeId === id) copyNoticeId = null
      }, 2000)
    }
  }

  async function handleDelete(id: string) {
    if (revealedId === id) {
      revealedId = null
      revealedSecret = ''
    }
    await window.api.passwordVaultDelete(id)
    await refreshVault()
  }

  async function handleSaveProfile() {
    if (profileBusy) return
    profileBusy = true
    profileNote = ''
    try {
      const saved = await window.api.contactProfileSave(profile)
      if (saved) profile = saved
      profileNote = L('Yerel iletişim profili kaydedildi.', 'Local contact profile saved.')
    } catch {
      profileNote = L('Profil kaydedilemedi.', 'Failed to save profile.')
    } finally {
      profileBusy = false
    }
  }

  async function handleClearProfile() {
    if (profileBusy) return
    profileBusy = true
    profileNote = ''
    try {
      const cleared = await window.api.contactProfileClear()
      if (cleared) profile = cleared
      profileNote = L('Yerel iletişim profili temizlendi.', 'Local contact profile cleared.')
    } finally {
      profileBusy = false
    }
  }
</script>

<section class="card" data-migration-card>
  <div class="card-head">
    <div>
      <h3>{L('Başka tarayıcıdan aktar', 'Import from another browser')}</h3>
      <p class="muted">
        {L(
          'Yer imlerini (HTML) ve şifrelerini (CSV) tek ekrandan aktararak 1 dakikada geç.',
          'Switch in a minute by importing your bookmarks (HTML) and passwords (CSV) from one screen.'
        )}
      </p>
    </div>
  </div>

  <div
    class="browser-pills"
    role="tablist"
    aria-label={L('Kaynak tarayıcı rehberi', 'Source browser guide')}
  >
    <button
      type="button"
      class="pill-btn"
      class:active={guideBrowser === 'chromium'}
      on:click={() => (guideBrowser = 'chromium')}
    >
      Chrome / Brave / Edge
    </button>
    <button
      type="button"
      class="pill-btn"
      class:active={guideBrowser === 'firefox'}
      on:click={() => (guideBrowser = 'firefox')}
    >
      Firefox
    </button>
    <button
      type="button"
      class="pill-btn"
      class:active={guideBrowser === 'bitwarden'}
      on:click={() => (guideBrowser = 'bitwarden')}
    >
      Bitwarden
    </button>
  </div>

  <div class="hint-box">
    <p>
      <strong>{L('Yer imleri:', 'Bookmarks:')}</strong>
      {getMigrationHints(guideBrowser, currentLang).bookmarks}
    </p>
    <p>
      <strong>{L('Şifreler:', 'Passwords:')}</strong>
      {getMigrationHints(guideBrowser, currentLang).passwords}
    </p>
  </div>

  <div class="action-row">
    <button
      type="button"
      class="btn primary"
      disabled={migrationBusy}
      on:click={handleImportBookmarks}
    >
      {L('Yer İmlerini Aktar (.html)', 'Import Bookmarks (.html)')}
    </button>
    <button
      type="button"
      class="btn primary"
      disabled={migrationBusy || (status !== null && !status.encryptionAvailable)}
      on:click={handleImportPasswordsCsv}
    >
      {L('Şifreleri Aktar (.csv)', 'Import Passwords (.csv)')}
    </button>
  </div>

  {#if migrationNote}
    <p class="ok-note">{migrationNote}</p>
  {/if}
  {#if migrationError}
    <p class="error-note" role="alert">{migrationError}</p>
  {/if}

  <div class="divider-block">
    <strong>{L('Şifreli kasa yedeği (AES-256-GCM)', 'Encrypted vault backup (AES-256-GCM)')}</strong
    >
    <small class="muted">
      {L(
        'Şifreler hiçbir zaman düz metin dışa aktarılmaz; aktarım dosyası verdiğin parolayla şifrelenir.',
        'Passwords are never exported in plain text; the export file is encrypted with your passphrase.'
      )}
    </small>
    <div class="backup-row">
      <input
        type="password"
        class="input"
        placeholder={L('Yedek parolası (en az 8 karakter)', 'Backup passphrase (min 8 characters)')}
        autocomplete="new-password"
        bind:value={backupPassphrase}
      />
      <button type="button" class="btn" disabled={backupBusy} on:click={handleExportEncrypted}>
        {L('Şifreli Dışa Aktar', 'Encrypted Export')}
      </button>
      <button type="button" class="btn" disabled={backupBusy} on:click={handleImportEncrypted}>
        {L('Yedekten Aktar', 'Import Backup')}
      </button>
    </div>
    {#if backupNote}
      <p class="ok-note">{backupNote}</p>
    {/if}
    {#if backupError}
      <p class="error-note" role="alert">{backupError}</p>
    {/if}
  </div>
</section>

<section class="card" data-password-vault-card>
  <div class="card-head">
    <div>
      <h3>{L('Yerleşik Şifre Kasası', 'Built-in Password Vault')}</h3>
      <p class="muted">
        {#if currentLang === 'en'}
          Exact HTTPS origin matching · Shortcut: <code>Ctrl+Shift+L</code> · Excluded from R2 backups.
        {:else}
          Birebir HTTPS origin eşleşmesi · Kısayol: <code>Ctrl+Shift+L</code> · R2 yedeğine dahil edilmez.
        {/if}
      </p>
    </div>
    {#if status}
      <span class="badge" class:ok={status.encryptionAvailable}>
        {status.encryptionAvailable
          ? `${status.backendLabel} · ${status.count}`
          : L('Anahtarlık yok', 'No keyring')}
      </span>
    {/if}
  </div>

  {#if status && !status.encryptionAvailable}
    <p class="error-note" role="alert">
      {L(
        'Sistem anahtarlığı (libsecret / Windows DPAPI) kullanılamıyor. Şifreler şifresiz kaydedilmez.',
        'System keyring (libsecret / Windows DPAPI) is unavailable. Passwords are not saved unencrypted.'
      )}
    </p>
  {/if}

  {#if settings}
    <label class="row">
      <span class="row-text">
        <strong
          >{L('Girişlerde şifre kaydetmeyi öner', 'Offer to save passwords on sign-in')}</strong
        >
        <small>
          {L(
            'HTTPS giriş formlarında yeni veya değişen şifreler için kaydetme önerisi gösterir.',
            'Shows a save prompt for new or updated passwords on HTTPS sign-in forms.'
          )}
        </small>
      </span>
      <input
        type="checkbox"
        class="switch"
        checked={settings.password_autofill_enabled !== false}
        on:change={(e) => onUpdateSettings({ password_autofill_enabled: e.currentTarget.checked })}
      />
    </label>

    <label class="row">
      <span class="row-text">
        <strong>
          {L(
            'Harici CLI köprüsü (isteğe bağlı, salt-okunur)',
            'External CLI bridge (optional, read-only)'
          )}
        </strong>
        <small>
          {#if currentLang === 'en'}
            If an unlocked <code>bw</code> (Bitwarden) or <code>op</code> (1Password) CLI is installed
            on your system, includes it in quick autofill as read-only.
          {:else}
            Sistemde kurulu ve kilidi açık <code>bw</code> (Bitwarden) veya <code>op</code>
            (1Password) CLI varsa yalnızca okuma amaçlı hızlı doldurmaya dahil eder.
          {/if}
          {#if status}
            · {L('Algılanan:', 'Detected:')} bw ({status.clis.bw
              ? L('kurulu', 'installed')
              : L('yok', 'not found')}), op ({status.clis.op
              ? L('kurulu', 'installed')
              : L('yok', 'not found')})
            {#if status.cliMessage}
              <br /><span class="cli-warning" role="status">{status.cliMessage}</span>
            {/if}
          {/if}
        </small>
      </span>
      <select
        class="select"
        value={settings.external_password_cli ?? 'off'}
        on:change={(e) => {
          onUpdateSettings({
            external_password_cli: e.currentTarget.value as 'off' | 'bw' | 'op'
          })
          // Re-read the selected CLI's state (locked, signed out…) once the choice is saved.
          setTimeout(() => void refreshVault(), 300)
        }}
      >
        <option value="off"
          >{L('Kapalı (yalnız yerleşik kasa)', 'Off (built-in vault only)')}</option
        >
        <option value="bw">Bitwarden CLI (bw)</option>
        <option value="op">1Password CLI (op)</option>
      </select>
    </label>
  {/if}

  <div class="vault-toolbar">
    <input
      type="search"
      class="input"
      placeholder={L('Site, kullanıcı adı veya başlık ara…', 'Search site, username, or title…')}
      bind:value={query}
    />
    <button
      type="button"
      class="btn"
      disabled={status !== null && !status.encryptionAvailable}
      on:click={() => (showAddForm = !showAddForm)}
    >
      {showAddForm ? L('Vazgeç', 'Cancel') : L('+ Yeni kayıt', '+ New entry')}
    </button>
  </div>

  {#if showAddForm}
    <form class="add-form" on:submit|preventDefault={handleAddEntry}>
      <input
        type="text"
        class="input"
        placeholder={L('https://ornek.com', 'https://example.com')}
        bind:value={newOrigin}
        required
      />
      <input
        type="text"
        class="input"
        placeholder={L('Kullanıcı adı veya e-posta', 'Username or email')}
        bind:value={newUsername}
      />
      <div class="password-input-row">
        <input
          type="text"
          class="input"
          placeholder={L('Şifre', 'Password')}
          bind:value={newPassword}
          required
        />
        <button type="button" class="btn small" on:click={handleGenerateNewPassword}>
          {L('Güçlü üret', 'Generate strong')}
        </button>
      </div>
      <div class="add-form-foot">
        <input
          type="text"
          class="input"
          placeholder={L('Başlık (isteğe bağlı)', 'Title (optional)')}
          bind:value={newTitle}
        />
        <button type="submit" class="btn primary" disabled={addBusy}>{L('Kaydet', 'Save')}</button>
      </div>
      {#if addError}
        <p class="error-note" role="alert">{addError}</p>
      {/if}
    </form>
  {/if}

  {#if loading}
    <p class="muted">{L('Kasa yükleniyor…', 'Loading vault…')}</p>
  {:else if filterEntries(entries, query).length === 0}
    <p class="muted">
      {entries.length === 0
        ? L(
            'Henüz kayıtlı şifre yok. Yukarıdan CSV aktarabilir veya yeni kayıt ekleyebilirsin.',
            'No saved passwords yet. You can import a CSV above or add a new entry.'
          )
        : L('Aramana uyan şifre kaydı bulunamadı.', 'No password entries match your search.')}
    </p>
  {:else}
    <ul class="vault-list">
      {#each filterEntries(entries, query) as item (item.id)}
        <li>
          <div class="item-info">
            <strong>{item.title}</strong>
            <small
              >{item.origin} · {item.username || L('(kullanıcı adı yok)', '(no username)')}</small
            >
            {#if revealedId === item.id}
              <code class="revealed-secret">{revealedSecret}</code>
            {/if}
          </div>
          <div class="item-actions">
            <button type="button" class="btn small" on:click={() => toggleReveal(item.id)}>
              {revealedId === item.id ? L('Gizle', 'Hide') : L('Göster', 'Show')}
            </button>
            <button type="button" class="btn small" on:click={() => handleCopy(item.id)}>
              {copyNoticeId === item.id ? L('Kopyalandı', 'Copied') : L('Kopyala', 'Copy')}
            </button>
            <button type="button" class="btn small danger" on:click={() => handleDelete(item.id)}>
              {L('Sil', 'Delete')}
            </button>
          </div>
        </li>
      {/each}
    </ul>
  {/if}
</section>

<section class="card" data-contact-profile-card>
  <div class="card-head">
    <div>
      <h3>{L('Yerel İletişim Profili', 'Local Contact Profile')}</h3>
      <p class="muted">
        {#if currentLang === 'en'}
          Optional quick form autofill (applied in one click from the <code>Ctrl+Shift+L</code> menu).
          Stored only on this device; credit card information is out of scope.
        {:else}
          İsteğe bağlı hızlı form doldurma (<code>Ctrl+Shift+L</code> menüsünden tek tıkla uygulanır).
          Yalnız yerel cihazda saklanır; kredi kartı bilgisi kapsam dışıdır.
        {/if}
      </p>
    </div>
  </div>

  <form class="profile-grid" on:submit|preventDefault={handleSaveProfile}>
    <label class="field">
      <span>{L('Ad Soyad', 'Full Name')}</span>
      <input
        type="text"
        class="input"
        placeholder={L('Ahmet Yılmaz', 'Jane Doe')}
        bind:value={profile.fullName}
      />
    </label>
    <label class="field">
      <span>{L('E-posta', 'Email')}</span>
      <input
        type="email"
        class="input"
        placeholder={L('ad@ornek.com', 'name@example.com')}
        bind:value={profile.email}
      />
    </label>
    <label class="field">
      <span>{L('Telefon', 'Phone')}</span>
      <input
        type="tel"
        class="input"
        placeholder={L('+90 5xx xxx xx xx', '+1 555 010 0199')}
        bind:value={profile.phone}
      />
    </label>
    <label class="field full">
      <span>{L('Adres', 'Address')}</span>
      <input
        type="text"
        class="input"
        placeholder={L('Mahalle, sokak, bina ve daire', 'Street address, apartment, suite')}
        bind:value={profile.address}
      />
    </label>
    <label class="field">
      <span>{L('Şehir', 'City')}</span>
      <input
        type="text"
        class="input"
        placeholder={L('İstanbul', 'New York')}
        bind:value={profile.city}
      />
    </label>
    <label class="field">
      <span>{L('Posta Kodu', 'Postal Code')}</span>
      <input
        type="text"
        class="input"
        placeholder={L('34000', '10001')}
        bind:value={profile.postalCode}
      />
    </label>
    <label class="field full">
      <span>{L('Ülke', 'Country')}</span>
      <input
        type="text"
        class="input"
        placeholder={L('Türkiye', 'United States')}
        bind:value={profile.country}
      />
    </label>

    <div class="action-row full">
      <button type="submit" class="btn primary" disabled={profileBusy}>
        {L('Profili Kaydet', 'Save Profile')}
      </button>
      <button type="button" class="btn" disabled={profileBusy} on:click={handleClearProfile}>
        {L('Temizle', 'Clear')}
      </button>
      {#if profileNote}
        <span class="ok-note">{profileNote}</span>
      {/if}
    </div>
  </form>
</section>

<style lang="scss">
  .card {
    display: grid;
    gap: 14px;
    padding: 16px;
    border: 1px solid var(--line);
    border-radius: 14px;
    background: var(--nt-card, #fff);

    h3 {
      margin: 0;
      font-size: 1rem;
      font-weight: 650;
    }
  }

  .card-head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 12px;
  }

  .muted {
    margin: 4px 0 0;
    color: var(--sub);
    font-size: 0.82rem;
    line-height: 1.45;
  }

  code {
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    font-size: 0.78rem;
    padding: 1px 5px;
    border-radius: 5px;
    background: color-mix(in srgb, currentColor 8%, transparent);
  }

  .badge {
    flex-shrink: 0;
    font-size: 0.74rem;
    font-weight: 650;
    padding: 3px 9px;
    border-radius: 999px;
    background: rgba(220, 38, 38, 0.14);
    color: #b91c1c;

    &.ok {
      background: rgba(22, 163, 74, 0.14);
      color: #15803d;
    }
  }

  .browser-pills {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }

  .pill-btn {
    padding: 5px 11px;
    border-radius: 999px;
    border: 1px solid var(--line);
    background: transparent;
    color: var(--sub);
    font: inherit;
    font-size: 0.78rem;
    font-weight: 600;
    cursor: pointer;

    &.active {
      background: var(--nt-peach, #f2c48d);
      color: #1b1712;
      border-color: var(--nt-line, #1b1712);
    }
  }

  .hint-box {
    display: grid;
    gap: 4px;
    padding: 10px 12px;
    border-radius: 10px;
    background: color-mix(in srgb, currentColor 4%, transparent);
    font-size: 0.8rem;
    line-height: 1.45;

    p {
      margin: 0;
    }
  }

  .action-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
  }

  .divider-block {
    display: grid;
    gap: 8px;
    padding-top: 12px;
    border-top: 1px solid var(--line);

    strong {
      font-size: 0.88rem;
    }
  }

  .backup-row,
  .vault-toolbar,
  .password-input-row,
  .add-form-foot {
    display: flex;
    gap: 8px;
    align-items: center;
  }

  .input {
    width: 100%;
    min-width: 0;
    min-height: 36px;
    padding: 6px 11px;
    border-radius: 10px;
    border: 1px solid var(--line);
    background: transparent;
    color: inherit;
    font: inherit;
    font-size: 0.84rem;
  }

  .select {
    flex: none;
    min-width: 190px;
    min-height: 36px;
    padding: 6px 10px;
    border-radius: 10px;
    border: 1px solid var(--line);
    background: transparent;
    color: inherit;
    font: inherit;
    font-size: 0.84rem;
  }

  .row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 14px;
    padding-top: 12px;
    border-top: 1px solid var(--line);
    cursor: pointer;
  }

  .cli-warning {
    color: light-dark(#9a4b00, #f0b46a);
  }

  .row-text {
    display: grid;
    gap: 3px;
    min-width: 0;

    strong {
      font-size: 0.9rem;
      font-weight: 600;
    }

    small {
      color: var(--sub);
      font-size: 0.78rem;
      line-height: 1.45;
    }
  }

  .switch {
    appearance: none;
    flex: none;
    position: relative;
    width: 38px;
    height: 22px;
    margin: 0;
    border-radius: 999px;
    border: 1.5px solid var(--nt-line, #1b1712);
    background: color-mix(in srgb, currentColor 12%, transparent);
    cursor: pointer;

    &::after {
      content: '';
      position: absolute;
      top: 2px;
      left: 2px;
      width: 15px;
      height: 15px;
      border-radius: 50%;
      background: var(--nt-card, #fff);
      border: 1.5px solid var(--nt-line, #1b1712);
      transition: transform 140ms ease-out;
    }

    &:checked {
      background: var(--nt-peach, #f2c48d);
    }

    &:checked::after {
      transform: translateX(16px);
    }
  }

  .btn {
    flex-shrink: 0;
    min-height: 36px;
    padding: 0 13px;
    border-radius: 10px;
    border: 1px solid var(--line);
    background: transparent;
    color: inherit;
    font: inherit;
    font-size: 0.83rem;
    font-weight: 600;
    cursor: pointer;

    &:hover:not(:disabled) {
      background: color-mix(in srgb, currentColor 6%, transparent);
    }

    &:disabled {
      opacity: 0.5;
      cursor: not-allowed;
    }

    &.primary {
      background: var(--nt-peach, #f2c48d);
      color: #1b1712;
      border-color: var(--nt-line, #1b1712);
    }

    &.small {
      min-height: 28px;
      padding: 0 9px;
      font-size: 0.76rem;
    }

    &.danger {
      color: #dc2626;
    }
  }

  .add-form {
    display: grid;
    gap: 8px;
    padding: 12px;
    border-radius: 10px;
    border: 1px dashed var(--line);
  }

  .vault-list {
    margin: 0;
    padding: 0;
    list-style: none;
    border: 1px solid var(--line);
    border-radius: 10px;
    max-height: 320px;
    overflow-y: auto;

    li {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      padding: 9px 12px;
    }

    li + li {
      border-top: 1px solid var(--line);
    }
  }

  .item-info {
    display: grid;
    gap: 2px;
    min-width: 0;

    strong {
      font-size: 0.86rem;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    small {
      font-size: 0.76rem;
      color: var(--sub);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
  }

  .revealed-secret {
    margin-top: 4px;
    user-select: text;
    word-break: break-all;
  }

  .item-actions {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-shrink: 0;
  }

  .profile-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 10px;
  }

  .field {
    display: grid;
    gap: 4px;

    span {
      font-size: 0.78rem;
      font-weight: 600;
      color: var(--sub);
    }
  }

  .full {
    grid-column: 1 / -1;
  }

  .ok-note {
    margin: 0;
    font-size: 0.8rem;
    color: #15803d;
  }

  .error-note {
    margin: 0;
    font-size: 0.8rem;
    color: #dc2626;
  }
</style>
