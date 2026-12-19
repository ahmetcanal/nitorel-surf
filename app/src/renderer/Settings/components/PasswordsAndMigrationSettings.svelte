<script lang="ts">
  import { onMount } from 'svelte'
  import type { UserSettings } from '@deta/types'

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

  const MIGRATION_HINTS: Record<
    'chromium' | 'firefox' | 'bitwarden',
    { bookmarks: string; passwords: string }
  > = {
    chromium: {
      bookmarks:
        'Chrome / Brave / Edge → Yer İmleri Yöneticisi → ⋮ → Yer imlerini dışa aktar (.html)',
      passwords: 'Ayarlar → Şifre Yöneticisi → Ayarlar → Şifreleri dışa aktar (.csv)'
    },
    firefox: {
      bookmarks:
        'Firefox → Yer İmlerini Yönet → İçe Aktar ve Yedekle → HTML olarak dışa aktar (.html)',
      passwords:
        'Ayarlar → Gizlilik ve Güvenlik → Kayıtlı Hesaplar → ⋯ → Hesapları dışa aktar (.csv)'
    },
    bitwarden: {
      bookmarks: 'Yer imleri için tarayıcından aldığın HTML dosyasını kullanabilirsin.',
      passwords: 'Bitwarden → Araçlar → Kasayı Dışa Aktar → .csv biçimi'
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
          ? ` (${res.duplicatesSkipped} mevcut kayıt atlandı)`
          : ''
      migrationNote = `Yer imleri aktarıldı: ${res.foldersCreated ?? 0} klasör, ${res.linksAdded ?? 0} bağlantı${dupText}.`
    } catch {
      migrationError = 'Yer imi dosyası aktarılamadı.'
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
        if (s.updated > 0) extra.push(`${s.updated} güncellendi`)
        if (s.duplicatesSkipped > 0) extra.push(`${s.duplicatesSkipped} tekrar atlandı`)
        if (s.skippedInvalid > 0)
          extra.push(`${s.skippedInvalid} HTTPS olmayan/geçersiz satır atlandı`)
        migrationNote = `Şifreler aktarıldı: ${s.added} yeni kayıt${extra.length ? ` (${extra.join(', ')})` : ''}.`
      }
      await refreshVault()
    } catch {
      migrationError = 'CSV şifre dosyası aktarılamadı.'
    } finally {
      migrationBusy = false
    }
  }

  async function handleExportEncrypted() {
    if (backupBusy) return
    backupNote = ''
    backupError = ''
    if (backupPassphrase.length < 8) {
      backupError = 'Şifreli dışa aktarma için en az 8 karakterli bir parola gir.'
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
      backupNote = `${res.count ?? 0} şifre kaydı AES-256-GCM ile şifrelenerek dışa aktarıldı.`
      backupPassphrase = ''
    } catch {
      backupError = 'Şifreli dışa aktarma başarısız oldu.'
    } finally {
      backupBusy = false
    }
  }

  async function handleImportEncrypted() {
    if (backupBusy) return
    backupNote = ''
    backupError = ''
    if (!backupPassphrase) {
      backupError = 'Şifreli yedeği açmak için parolasını gir.'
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
        ? `Şifreli yedek içe aktarıldı: ${s.added} eklendi, ${s.updated} güncellendi.`
        : 'Şifreli yedek içe aktarıldı.'
      backupPassphrase = ''
      await refreshVault()
    } catch {
      backupError = 'Şifreli yedek içe aktarılamadı.'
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
      addError = 'Kayıt eklenemedi.'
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
      profileNote = 'Yerel iletişim profili kaydedildi.'
    } catch {
      profileNote = 'Profil kaydedilemedi.'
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
      profileNote = 'Yerel iletişim profili temizlendi.'
    } finally {
      profileBusy = false
    }
  }
</script>

<section class="card" data-migration-card>
  <div class="card-head">
    <div>
      <h3>Başka tarayıcıdan aktar</h3>
      <p class="muted">
        Yer imlerini (HTML) ve şifrelerini (CSV) tek ekrandan aktararak 1 dakikada geç.
      </p>
    </div>
  </div>

  <div class="browser-pills" role="tablist" aria-label="Kaynak tarayıcı rehberi">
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
    <p><strong>Yer imleri:</strong> {MIGRATION_HINTS[guideBrowser].bookmarks}</p>
    <p><strong>Şifreler:</strong> {MIGRATION_HINTS[guideBrowser].passwords}</p>
  </div>

  <div class="action-row">
    <button
      type="button"
      class="btn primary"
      disabled={migrationBusy}
      on:click={handleImportBookmarks}
    >
      Yer İmlerini Aktar (.html)
    </button>
    <button
      type="button"
      class="btn primary"
      disabled={migrationBusy || (status !== null && !status.encryptionAvailable)}
      on:click={handleImportPasswordsCsv}
    >
      Şifreleri Aktar (.csv)
    </button>
  </div>

  {#if migrationNote}
    <p class="ok-note">{migrationNote}</p>
  {/if}
  {#if migrationError}
    <p class="error-note" role="alert">{migrationError}</p>
  {/if}

  <div class="divider-block">
    <strong>Şifreli kasa yedeği (AES-256-GCM)</strong>
    <small class="muted">
      Şifreler hiçbir zaman düz metin dışa aktarılmaz; aktarım dosyası verdiğin parolayla
      şifrelenir.
    </small>
    <div class="backup-row">
      <input
        type="password"
        class="input"
        placeholder="Yedek parolası (en az 8 karakter)"
        autocomplete="new-password"
        bind:value={backupPassphrase}
      />
      <button type="button" class="btn" disabled={backupBusy} on:click={handleExportEncrypted}>
        Şifreli Dışa Aktar
      </button>
      <button type="button" class="btn" disabled={backupBusy} on:click={handleImportEncrypted}>
        Yedekten Aktar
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
      <h3>Yerleşik Şifre Kasası</h3>
      <p class="muted">
        Birebir HTTPS origin eşleşmesi · Kısayol: <code>Ctrl+Shift+L</code> · R2 yedeğine dahil edilmez.
      </p>
    </div>
    {#if status}
      <span class="badge" class:ok={status.encryptionAvailable}>
        {status.encryptionAvailable ? `${status.backendLabel} · ${status.count}` : 'Anahtarlık yok'}
      </span>
    {/if}
  </div>

  {#if status && !status.encryptionAvailable}
    <p class="error-note" role="alert">
      Sistem anahtarlığı (libsecret / Windows DPAPI) kullanılamıyor. Şifreler şifresiz kaydedilmez.
    </p>
  {/if}

  {#if settings}
    <label class="row">
      <span class="row-text">
        <strong>Girişlerde şifre kaydetmeyi öner</strong>
        <small>
          HTTPS giriş formlarında yeni veya değişen şifreler için kaydetme önerisi gösterir.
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
        <strong>Harici CLI köprüsü (isteğe bağlı, salt-okunur)</strong>
        <small>
          Sistemde kurulu ve kilidi açık <code>bw</code> (Bitwarden) veya <code>op</code>
          (1Password) CLI varsa yalnızca okuma amaçlı hızlı doldurmaya dahil eder.
          {#if status}
            · Algılanan: bw ({status.clis.bw ? 'kurulu' : 'yok'}), op ({status.clis.op
              ? 'kurulu'
              : 'yok'})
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
        <option value="off">Kapalı (yalnız yerleşik kasa)</option>
        <option value="bw">Bitwarden CLI (bw)</option>
        <option value="op">1Password CLI (op)</option>
      </select>
    </label>
  {/if}

  <div class="vault-toolbar">
    <input
      type="search"
      class="input"
      placeholder="Site, kullanıcı adı veya başlık ara…"
      bind:value={query}
    />
    <button
      type="button"
      class="btn"
      disabled={status !== null && !status.encryptionAvailable}
      on:click={() => (showAddForm = !showAddForm)}
    >
      {showAddForm ? 'Vazgeç' : '+ Yeni kayıt'}
    </button>
  </div>

  {#if showAddForm}
    <form class="add-form" on:submit|preventDefault={handleAddEntry}>
      <input
        type="text"
        class="input"
        placeholder="https://ornek.com"
        bind:value={newOrigin}
        required
      />
      <input
        type="text"
        class="input"
        placeholder="Kullanıcı adı veya e-posta"
        bind:value={newUsername}
      />
      <div class="password-input-row">
        <input type="text" class="input" placeholder="Şifre" bind:value={newPassword} required />
        <button type="button" class="btn small" on:click={handleGenerateNewPassword}>
          Güçlü üret
        </button>
      </div>
      <div class="add-form-foot">
        <input
          type="text"
          class="input"
          placeholder="Başlık (isteğe bağlı)"
          bind:value={newTitle}
        />
        <button type="submit" class="btn primary" disabled={addBusy}>Kaydet</button>
      </div>
      {#if addError}
        <p class="error-note" role="alert">{addError}</p>
      {/if}
    </form>
  {/if}

  {#if loading}
    <p class="muted">Kasa yükleniyor…</p>
  {:else if filterEntries(entries, query).length === 0}
    <p class="muted">
      {entries.length === 0
        ? 'Henüz kayıtlı şifre yok. Yukarıdan CSV aktarabilir veya yeni kayıt ekleyebilirsin.'
        : 'Aramana uyan şifre kaydı bulunamadı.'}
    </p>
  {:else}
    <ul class="vault-list">
      {#each filterEntries(entries, query) as item (item.id)}
        <li>
          <div class="item-info">
            <strong>{item.title}</strong>
            <small>{item.origin} · {item.username || '(kullanıcı adı yok)'}</small>
            {#if revealedId === item.id}
              <code class="revealed-secret">{revealedSecret}</code>
            {/if}
          </div>
          <div class="item-actions">
            <button type="button" class="btn small" on:click={() => toggleReveal(item.id)}>
              {revealedId === item.id ? 'Gizle' : 'Göster'}
            </button>
            <button type="button" class="btn small" on:click={() => handleCopy(item.id)}>
              {copyNoticeId === item.id ? 'Kopyalandı' : 'Kopyala'}
            </button>
            <button type="button" class="btn small danger" on:click={() => handleDelete(item.id)}>
              Sil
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
      <h3>Yerel İletişim Profili</h3>
      <p class="muted">
        İsteğe bağlı hızlı form doldurma (<code>Ctrl+Shift+L</code> menüsünden tek tıkla uygulanır).
        Yalnız yerel cihazda saklanır; kredi kartı bilgisi kapsam dışıdır.
      </p>
    </div>
  </div>

  <form class="profile-grid" on:submit|preventDefault={handleSaveProfile}>
    <label class="field">
      <span>Ad Soyad</span>
      <input type="text" class="input" placeholder="Ahmet Yılmaz" bind:value={profile.fullName} />
    </label>
    <label class="field">
      <span>E-posta</span>
      <input type="email" class="input" placeholder="ad@ornek.com" bind:value={profile.email} />
    </label>
    <label class="field">
      <span>Telefon</span>
      <input type="tel" class="input" placeholder="+90 5xx xxx xx xx" bind:value={profile.phone} />
    </label>
    <label class="field full">
      <span>Adres</span>
      <input
        type="text"
        class="input"
        placeholder="Mahalle, sokak, bina ve daire"
        bind:value={profile.address}
      />
    </label>
    <label class="field">
      <span>Şehir</span>
      <input type="text" class="input" placeholder="İstanbul" bind:value={profile.city} />
    </label>
    <label class="field">
      <span>Posta Kodu</span>
      <input type="text" class="input" placeholder="34000" bind:value={profile.postalCode} />
    </label>
    <label class="field full">
      <span>Ülke</span>
      <input type="text" class="input" placeholder="Türkiye" bind:value={profile.country} />
    </label>

    <div class="action-row full">
      <button type="submit" class="btn primary" disabled={profileBusy}>Profili Kaydet</button>
      <button type="button" class="btn" disabled={profileBusy} on:click={handleClearProfile}>
        Temizle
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
