<script lang="ts">
  import { onMount } from 'svelte'
  import { fromStore } from 'svelte/store'
  import { appLanguage, pickLang } from '@deta/utils/i18n'

  const langState = fromStore(appLanguage)
  const L = (tr: string, en: string) => pickLang(tr, en, langState.current)

  /*
   * Ayarlar → Nitorel: same layout as nitorel.com/profil → Hesap (pkm-acc cards: a heading, a
   * grey sub line, checkboxes with a bold line and a small one). Clipper settings live in the main
   * process (`userData/nitorel-clipper.json`, see main/nitorelClipper.ts).
   */

  type Settings = {
    marks: boolean
    vault: boolean
    local: boolean
    localFolder: string
    frontmatter: boolean
    tags: string
  }
  type Account = { signedIn: false } | { signedIn: true; email: string; name: string }

  const api = () =>
    window.api as unknown as {
      nitorelAccount: () => Promise<Account>
      nitorelSignIn: () => Promise<Account | { error: string }>
      nitorelSignOut: () => Promise<Account>
      nitorelClipperSettings: () => Promise<Settings>
      nitorelClipperSettingsUpdate: (patch: Partial<Settings>) => Promise<Settings>
      nitorelClipPickFolder: () => Promise<Settings>
      nitorelClipOpenFolder: () => Promise<void>
      openURL: (url: string, active: boolean) => void
    }

  let settings = $state<Settings | null>(null)
  let account = $state<Account>({ signedIn: false })
  let busy = $state(false)
  let message = $state('')
  let tagsDraft = $state('')

  const initials = $derived.by(() => {
    if (!account.signedIn) return '?'
    const source = account.name || account.email.split('@')[0] || '?'
    const parts = source
      .trim()
      .split(/[\s._-]+/)
      .filter(Boolean)
    return ((parts[0]?.[0] ?? '?') + (parts[1]?.[0] ?? '')).toLocaleUpperCase(langState.current)
  })

  const preview = $derived.by(() => {
    if (!settings) return ''
    const tags = tagsDraft
      .split(',')
      .map((t) => t.trim().replace(/^#/, '').replace(/\s+/g, '-'))
      .filter(Boolean)
    const sampleTitle = L('Sayfanın başlığı', 'Page title')
    const lines = settings.frontmatter
      ? [
          '---',
          `title: "${sampleTitle}"`,
          `source: "${L('https://ornek.com/yazi', 'https://example.com/article')}"`,
          `author: "${L('Yazar', 'Author')}"`,
          'published: "2026-12-01"',
          'created: "2026-12-12"',
          `description: "${L('Sayfanın özeti', 'Page summary')}"`,
          ...(tags.length ? ['tags:', ...tags.map((t) => `  - "${t}"`)] : []),
          '---',
          ''
        ]
      : []
    return [
      ...lines,
      `# ${sampleTitle}`,
      '',
      L('Ana içerik Markdown olarak…', 'Main content in Markdown…')
    ].join('\n')
  })

  async function load() {
    const [s, a] = await Promise.all([api().nitorelClipperSettings(), api().nitorelAccount()])
    settings = s
    tagsDraft = s.tags
    account = a
  }

  async function update(patch: Partial<Settings>) {
    settings = await api().nitorelClipperSettingsUpdate(patch)
    message = L('Kaydedildi.', 'Saved.')
    setTimeout(() => (message = ''), 1500)
  }

  async function signIn() {
    if (busy) return
    busy = true
    try {
      const result = await api().nitorelSignIn()
      if ('error' in result)
        message = L(`Giriş yapılamadı: ${result.error}`, `Sign-in failed: ${result.error}`)
      else account = result
    } finally {
      busy = false
    }
  }

  async function signOut() {
    account = await api().nitorelSignOut()
  }

  onMount(() => {
    load()
    const onFocus = () =>
      api()
        .nitorelAccount()
        .then((a) => (account = a))
    window.addEventListener('focus', onFocus)
    return () => window.removeEventListener('focus', onFocus)
  })
</script>

<div class="nt-acc">
  <section class="nt-card nt-head">
    <div class="nt-avatar" aria-hidden="true">{initials}</div>
    <div>
      {#if account.signedIn}
        <strong>{account.name || L('Nitorel hesabı', 'Nitorel account')}</strong>
        <span>{account.email}</span>
      {:else}
        <strong>{L('Nitorel hesabı bağlı değil', 'Nitorel account not connected')}</strong>
        <span>
          {L(
            'Kasaya .md yazmak ve not senkronu için giriş yap.',
            'Sign in to write .md files to your vault and sync notes.'
          )}
        </span>
      {/if}
    </div>
    {#if account.signedIn}
      <button class="nt-btn" onclick={signOut}>{L('Çıkış yap', 'Sign out')}</button>
    {:else}
      <button class="nt-btn nt-btn--accent" disabled={busy} onclick={signIn}>
        {busy
          ? L('Giriş bekleniyor…', 'Waiting for sign-in…')
          : L('Nitorel ile giriş', 'Sign in with Nitorel')}
      </button>
    {/if}
  </section>

  {#if settings}
    <section class="nt-card" aria-labelledby="nt-clip">
      <h3 id="nt-clip">{L("Marks'a ekle", 'Add to Marks')}</h3>
      <p class="nt-sub">
        {#if langState.current === 'en'}
          Extracts the page’s main content with Defuddle, strips ads and menus, and saves it as
          Markdown (.md). Use the top bar <b>Add to Marks</b> button, avatar menu, right-click, or
          <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>M</kbd>.
        {:else}
          Sayfanın ana içeriğini Defuddle ile bulur, reklam ve menüleri atar, Markdown (.md) olarak
          kaydeder. Üst çubuktaki <b>Marks'a ekle</b> düğmesi, avatar menüsü, sağ tık ya da
          <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>M</kbd>.
        {/if}
      </p>

      <label class="nt-toggle">
        <input
          type="checkbox"
          checked={settings.vault}
          onchange={(e) => update({ vault: e.currentTarget.checked })}
        />
        <span>
          <strong>{L('Nitorel kasasına .md', '.md to Nitorel vault')}</strong>
          <small>
            {#if langState.current === 'en'}
              <code>Marks/&lt;title&gt;.md</code> · Appears in Nitorel web and Linux apps. A free Nitorel
              sign-in in Surf is enough.
            {:else}
              <code>Marks/&lt;başlık&gt;.md</code> · Nitorel web ve Linux uygulamasında görünür. Surf'te
              ücretsiz Nitorel girişi yeter.
            {/if}
          </small>
        </span>
      </label>

      <label class="nt-toggle">
        <input
          type="checkbox"
          checked={settings.local}
          onchange={(e) => update({ local: e.currentTarget.checked })}
        />
        <span>
          <strong>{L('Bilgisayara .md', '.md to computer')}</strong>
          <small>
            {L(
              'Aşağıdaki klasöre; aynı adlı dosya varsa "(2)" eklenir, hiçbir şey ezilmez.',
              'Saved to the folder below; if a file with the same name exists, "(2)" is appended so nothing is overwritten.'
            )}
          </small>
        </span>
      </label>

      <label class="nt-toggle">
        <input
          type="checkbox"
          checked={settings.marks}
          onchange={(e) => update({ marks: e.currentTarget.checked })}
        />
        <span>
          <strong>{L('Marks gelen kutusuna yer imi', 'Bookmark to Marks inbox')}</strong>
          <small>
            {L(
              'Bağlantı + kısa özet + .md dosyasının adı. Aynı URL ikinci kez eklenmez.',
              'Link + short summary + .md filename. Duplicate URLs are not added twice.'
            )}
          </small>
        </span>
      </label>

      <div class="nt-field">
        <span>{L('Yerel klasör', 'Local folder')}</span>
        <div class="nt-line">
          <input value={settings.localFolder} readonly title={settings.localFolder} />
          <button
            class="nt-btn"
            onclick={async () => (settings = await api().nitorelClipPickFolder())}
          >
            {L('Değiştir', 'Change')}
          </button>
          <button class="nt-btn" onclick={() => api().nitorelClipOpenFolder()}>
            {L('Aç', 'Open')}
          </button>
        </div>
      </div>
    </section>

    <section class="nt-card" aria-labelledby="nt-format">
      <h3 id="nt-format">{L('Markdown biçimi', 'Markdown format')}</h3>
      <p class="nt-sub">
        {L('Obsidian ve Nitorel kasasıyla uyumlu.', 'Compatible with Obsidian and Nitorel vaults.')}
      </p>

      <label class="nt-toggle">
        <input
          type="checkbox"
          checked={settings.frontmatter}
          onchange={(e) => update({ frontmatter: e.currentTarget.checked })}
        />
        <span>
          <strong>{L('Özellikler (frontmatter)', 'Properties (frontmatter)')}</strong>
          <small>
            {L(
              'Başlık, kaynak, yazar, yayın ve kırpma tarihi, özet, etiketler',
              'Title, source, author, published and clipped dates, description, tags'
            )}
          </small>
        </span>
      </label>

      <label class="nt-field">
        <span>
          {L('Etiketler', 'Tags')} <small>{L('(virgülle ayır)', '(comma-separated)')}</small>
        </span>
        <input
          bind:value={tagsDraft}
          placeholder={L('clippings, okunacak', 'clippings, read-later')}
          onchange={() => update({ tags: tagsDraft })}
        />
      </label>

      <pre class="nt-preview" aria-label={L('Önizleme', 'Preview')}>{preview}</pre>
    </section>
  {/if}

  <section class="nt-card" aria-labelledby="nt-keys">
    <h3 id="nt-keys">{L('Kısayollar', 'Shortcuts')}</h3>
    <ul class="nt-keys">
      <li>
        <span><kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>M</kbd></span>
        {L("Sayfayı Marks'a ekle (.md)", 'Add page to Marks (.md)')}
      </li>
      <li>
        <span><kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>D</kbd></span>
        {L("Seçimi Dump'a gönder", 'Send selection to Dump')}
      </li>
      <li>
        <span><kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>N</kbd></span>
        {L("Nitorel Profil'i aç", 'Open Nitorel Profile')}
      </li>
    </ul>
    <div class="nt-apps">
      <button onclick={() => api().openURL('https://marks.nitorel.com/app', true)}>Marks</button>
      <button onclick={() => api().openURL('https://nitorel.com/profil', true)}>
        {L('Profil', 'Profile')}
      </button>
    </div>
  </section>

  {#if message}
    <p class="nt-msg" role="status">{message}</p>
  {/if}
</div>

<style lang="scss">
  /* Mirrors nitorel.com's `.pkm-acc` panel: every colour derives from the text colour. */
  .nt-acc {
    --acc-sub: color-mix(in srgb, currentColor 68%, transparent);
    --acc-line: color-mix(in srgb, currentColor 18%, transparent);
    --acc-wash: color-mix(in srgb, currentColor 5%, transparent);
    display: grid;
    gap: 14px;
    width: 100%;
    max-width: 620px;
    color: var(--nt-ink, #1b1712);
    font-size: 15px;
    user-select: text;
  }

  .nt-card {
    display: grid;
    gap: 12px;
    padding: 16px;
    border: 1px solid var(--acc-line);
    border-radius: 14px;
    background: var(--nt-card, #fff);

    h3 {
      margin: 0;
      font-size: 1rem;
      font-weight: 650;
    }
  }

  .nt-sub {
    margin: 0;
    color: var(--acc-sub);
    font-size: 0.85rem;
    line-height: 1.55;
  }

  .nt-head {
    grid-template-columns: auto minmax(0, 1fr) auto;
    align-items: center;

    div {
      display: grid;
      gap: 2px;
      min-width: 0;
    }
    strong {
      font-size: 1.05rem;
      font-weight: 650;
    }
    span {
      color: var(--acc-sub);
      font-size: 0.88rem;
      overflow-wrap: anywhere;
    }
  }

  .nt-avatar {
    display: grid;
    place-items: center;
    width: 52px;
    height: 52px;
    border-radius: 50%;
    font-weight: 700;
    background: var(--nt-pink, #f0a9b0);
    color: #1b1712;
    border: 1.5px solid var(--nt-ink, #1b1712);
  }

  .nt-toggle {
    display: flex;
    align-items: flex-start;
    gap: 10px;
    cursor: pointer;

    input {
      appearance: none;
      position: relative;
      order: 1;
      flex: none;
      width: 40px;
      height: 24px;
      margin: 0 0 0 auto;
      border: 1.5px solid var(--nt-ink, #1b1712);
      border-radius: 999px;
      background: var(--acc-wash);
      cursor: pointer;

      &::after {
        content: '';
        position: absolute;
        top: 3px;
        left: 3px;
        width: 15px;
        height: 15px;
        border-radius: 50%;
        background: var(--nt-ink, #1b1712);
        transition: transform 120ms ease;
      }
      &:checked {
        background: var(--nt-peach, #f2c48d);
      }
      &:checked::after {
        background: #1b1712;
        transform: translateX(16px);
      }
      &:focus-visible {
        outline: 2px solid #c9853e;
        outline-offset: 2px;
      }
    }
    span {
      display: grid;
      gap: 2px;
    }
    strong {
      font-size: 0.9rem;
      font-weight: 600;
    }
    small {
      color: var(--acc-sub);
      font-size: 0.8rem;
      line-height: 1.45;
    }
  }

  .nt-field {
    display: grid;
    gap: 6px;
    min-width: 0;

    > span {
      color: var(--acc-sub);
      font-size: 0.82rem;
      font-weight: 600;
    }
  }

  .nt-line {
    display: flex;
    gap: 8px;
    min-width: 0;

    input {
      flex: 1 1 auto;
      min-width: 0;
    }
  }

  input:not([type='checkbox']) {
    width: 100%;
    min-height: 40px;
    padding: 8px 12px;
    border-radius: 10px;
    font: inherit;
    font-size: 0.9rem;
    border: 1px solid var(--acc-line);
    background: transparent;
    color: inherit;

    &:focus-visible {
      outline: 2px solid #c9853e;
      outline-offset: 1px;
    }
    &[readonly] {
      color: var(--acc-sub);
      text-overflow: ellipsis;
    }
  }

  .nt-btn {
    flex: none;
    min-height: 40px;
    padding: 0 16px;
    border-radius: 10px;
    border: 1px solid var(--acc-line);
    background: transparent;
    color: inherit;
    font: inherit;
    font-size: 0.88rem;
    font-weight: 600;
    cursor: pointer;

    &:hover:not(:disabled) {
      background: var(--acc-wash);
      border-color: currentColor;
    }
    &:disabled {
      opacity: 0.5;
      cursor: default;
    }
  }

  .nt-btn--accent {
    background: var(--nt-peach, #f2c48d);
    color: #1b1712;
    border: 1.5px solid var(--nt-ink, #1b1712);

    &:hover:not(:disabled) {
      background: var(--nt-peach, #f2c48d);
      box-shadow: 0 2px 0 var(--nt-ink, #1b1712);
    }
  }

  .nt-preview {
    margin: 0;
    padding: 12px;
    border-radius: 10px;
    background: var(--acc-wash);
    border: 1px dashed var(--acc-line);
    font:
      0.78rem/1.55 ui-monospace,
      'JetBrains Mono',
      monospace;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }

  code,
  kbd {
    font:
      0.78rem ui-monospace,
      monospace;
    padding: 1px 5px;
    border-radius: 5px;
    background: var(--acc-wash);
    border: 1px solid var(--acc-line);
  }

  .nt-keys {
    display: grid;
    gap: 8px;
    margin: 0;
    padding: 0;
    list-style: none;
    font-size: 0.88rem;

    li {
      display: flex;
      gap: 10px;
      align-items: center;
    }
    li > span {
      min-width: 150px;
    }
  }

  .nt-apps {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;

    button {
      padding: 5px 12px;
      border: 1px solid var(--acc-line);
      border-radius: 999px;
      background: transparent;
      color: inherit;
      font: inherit;
      font-size: 0.85rem;
      cursor: pointer;

      &:hover {
        background: var(--acc-wash);
      }
    }
  }

  .nt-msg {
    margin: 0;
    font-size: 0.85rem;
    font-weight: 600;
    color: var(--acc-sub);
  }
</style>
