<script lang="ts">
  import { closeContextMenu, CONTEXT_MENU_KEY, openContextMenu, type CtxItem } from '@deta/ui'
  import type { NitorelSync } from './nitorelSync.svelte'

  let { sync }: { sync: NitorelSync } = $props()

  const MENU_KEY = '_nitorel-account'
  const PROFILE = 'https://nitorel.com/profil'

  let avatar = $state<HTMLButtonElement>()
  let busy = $state(false)
  let clipState = $state<'idle' | 'busy' | 'ok' | 'fail'>('idle')
  let clipNote = $state('')
  let clipReset: ReturnType<typeof setTimeout> | undefined

  type ClipOutcome = {
    ok: boolean
    title: string
    warning?: string
    results: { target: string; ok: boolean; text: string }[]
  }
  const clipApi = () =>
    window.api as unknown as {
      nitorelClip: () => Promise<ClipOutcome>
      openSettings: (tab?: string) => void
    }

  /** "Marks'a ekle": the main process clips the active tab with Defuddle and saves .md files. */
  const clip = async () => {
    if (clipState === 'busy') return
    clearTimeout(clipReset)
    clipState = 'busy'
    clipNote = 'Sayfa okunuyor…'
    try {
      const outcome = await clipApi().nitorelClip()
      clipState = outcome.ok ? 'ok' : 'fail'
      const lines = outcome.results.map((r) => `${r.ok ? '✓' : '✗'} ${r.text}`)
      clipNote = (outcome.warning ? [`⚠ ${outcome.warning}`, ...lines] : lines).join('\n')
    } catch (err) {
      clipState = 'fail'
      clipNote = String(err)
    }
    clipReset = setTimeout(() => (clipState = 'idle'), 2500)
  }
  let tick = $state(Date.now())

  $effect(() => {
    const t = setInterval(() => (tick = Date.now()), 30_000)
    return () => clearInterval(t)
  })

  const account = $derived(sync.account)
  const picture = $derived(account.signedIn ? account.picture : undefined)
  let failedPicture = $state<string | undefined>(undefined)
  const initials = $derived.by(() => {
    if (!account.signedIn) return ''
    const source = account.name?.trim() || account.email?.split('@')[0]?.trim() || ''
    const parts = source
      .trim()
      .split(/[\s._-]+/)
      .filter(Boolean)
    return ((parts[0]?.[0] ?? '') + (parts[1]?.[0] ?? '')).toLocaleUpperCase('tr')
  })

  const ago = (at: number | null) => {
    if (!at) return ''
    const min = Math.max(0, Math.round((tick - at) / 60_000))
    return min < 1 ? 'az önce' : min < 60 ? `${min} dk önce` : `${Math.round(min / 60)} sa önce`
  }

  const badge = $derived.by(() => {
    switch (sync.status) {
      case 'syncing':
        return { tone: 'busy', text: 'Senkronlanıyor', compact: true }
      case 'ok':
        return { tone: 'ok', text: `Senkron · ${ago(sync.lastSyncAt)}`, compact: true }
      case 'conflict':
        return { tone: 'warn', text: `${sync.conflicts} çakışma kopyası`, compact: false }
      case 'pro-required':
        return { tone: 'muted', text: 'Senkron kapalı', compact: false }
      case 'offline':
        return { tone: 'muted', text: 'Çevrimdışı', compact: false }
      case 'error':
        return { tone: 'warn', text: 'Senkron hatası', compact: false }
      default:
        return null
    }
  })

  const handleSignIn = async () => {
    if (busy) return
    busy = true
    try {
      await sync.signIn()
    } finally {
      busy = false
    }
  }

  const menuItems = (): CtxItem[] => {
    if (!account.signedIn) return []
    const items: CtxItem[] = [
      {
        type: 'action',
        text: account.email || account.name || 'Nitorel hesabı',
        icon: 'user',
        action: () => window.api.openURL(PROFILE, true)
      },
      { type: 'separator' },
      {
        type: 'action',
        text: "Sayfayı Marks'a ekle (.md)",
        icon: 'bookmark',
        disabled: clipState === 'busy',
        action: () => clip()
      },
      {
        type: 'action',
        text: 'Notları şimdi senkronla',
        icon: 'reload',
        disabled: sync.status === 'syncing',
        action: () => sync.sync()
      }
    ]
    items.push(
      {
        type: 'action',
        text: "Nitorel Profil'i aç",
        icon: 'arrow.up.right',
        action: () => window.api.openURL(PROFILE, true)
      },
      {
        type: 'action',
        text: 'Nitorel ayarları',
        icon: 'settings',
        action: () => clipApi().openSettings('nitorel')
      },
      { type: 'separator' },
      { type: 'action', kind: 'danger', text: 'Çıkış yap', action: () => sync.signOut() }
    )
    return items
  }

  const toggleMenu = () => {
    if ($CONTEXT_MENU_KEY === MENU_KEY) return closeContextMenu()
    if (!avatar) return
    const rect = avatar.getBoundingClientRect()
    openContextMenu({
      key: MENU_KEY,
      useOverlay: true,
      x: rect.right - 260,
      y: rect.bottom + 4,
      targetEl: avatar,
      items: menuItems()
    })
  }
</script>

<div class="nitorel-account">
  <button
    class="clip"
    data-state={clipState}
    disabled={clipState === 'busy'}
    title={clipState === 'idle'
      ? "Sayfayı Marks'a ekle: ana içerik Markdown (.md) olarak kaydedilir (Ctrl+Shift+M)"
      : clipNote}
    aria-label="Sayfayı Marks'a ekle"
    onclick={clip}
  >
    <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true">
      {#if clipState === 'ok'}
        <path
          d="M3 8.5l3 3 7-7"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          stroke-linecap="round"
          stroke-linejoin="round"
        />
      {:else}
        <path
          d="M4 2.5h8v11l-4-2.8-4 2.8z"
          fill="none"
          stroke="currentColor"
          stroke-width="1.6"
          stroke-linejoin="round"
        />
      {/if}
    </svg>
    <span>
      {clipState === 'busy'
        ? 'Kırpılıyor…'
        : clipState === 'ok'
          ? 'Eklendi'
          : clipState === 'fail'
            ? 'Eklenemedi'
            : "Marks'a ekle"}
    </span>
  </button>
  {#if account.signedIn}
    {#if badge}
      <button
        class="sync-badge"
        data-tone={badge.tone}
        class:compact={badge.compact}
        title={sync.lastError ?? `${badge.text}. Şimdi senkronlamak için tıkla.`}
        aria-label={badge.text}
        onclick={() => sync.sync()}
      >
        <span class="dot"></span>{#if !badge.compact}<span class="label">{badge.text}</span>{/if}
      </button>
    {/if}
    <button
      bind:this={avatar}
      class="avatar ignore-click-outside"
      class:open={$CONTEXT_MENU_KEY === MENU_KEY}
      title={account.name || account.email || 'Nitorel hesabı'}
      aria-label="Nitorel hesabı"
      onclick={toggleMenu}
    >
      {#if picture && picture !== failedPicture}
        <img
          src={picture}
          alt=""
          referrerpolicy="no-referrer"
          onerror={() => (failedPicture = picture)}
        />
      {:else if initials}
        {initials}
      {:else}
        <svg
          viewBox="0 0 24 24"
          width="15"
          height="15"
          fill="none"
          stroke="currentColor"
          stroke-width="1.8"
          aria-hidden="true"
        >
          <circle cx="12" cy="8" r="3.5" />
          <path d="M5 20v-2a7 7 0 0 1 14 0v2" />
        </svg>
      {/if}
    </button>
  {:else}
    <button
      class="sign-in"
      data-error={sync.lastError ? 'true' : undefined}
      disabled={busy}
      title={sync.lastError ? `Giriş yapılamadı: ${sync.lastError}` : 'Nitorel hesabınla giriş yap'}
      onclick={handleSignIn}
    >
      {#if busy}Giriş bekleniyor…{:else}<span class="long"
          >{sync.lastError ? 'Tekrar giriş dene' : 'Nitorel ile giriş'}</span
        ><span class="short">Giriş</span>{/if}
    </button>
  {/if}
</div>

<style lang="scss">
  /* The navigation bar is a size container (NavigationBar.svelte): when it gets narrow, e.g.
     with the side panel open, labels give way to icons instead of overlapping each other. */
  .short {
    display: none;
  }
  @container navbar (max-width: 860px) {
    .clip {
      padding: 4px 7px;
      span {
        display: none;
      }
    }
    .sync-badge {
      padding: 6px;
      .label {
        display: none;
      }
    }
    .sign-in {
      .long {
        display: none;
      }
      .short {
        display: inline;
      }
    }
  }

  .nitorel-account {
    display: flex;
    align-items: center;
    gap: 6px;
    app-region: no-drag;
    flex-shrink: 0;
  }

  button {
    font: inherit;
    cursor: pointer;
  }

  .avatar {
    width: 26px;
    height: 26px;
    border-radius: 50%;
    display: grid;
    place-items: center;
    font-size: 10.5px;
    font-weight: 700;
    letter-spacing: 0.02em;
    color: var(--nt-ink, #1b1712);
    background: var(--nt-pink, #f0a9b0);
    border: 1.5px solid var(--nt-ink, #1b1712);
    transition: transform 120ms ease-out;
    overflow: hidden;
    padding: 0;

    img {
      display: block;
      width: 100%;
      height: 100%;
      object-fit: cover;
      border-radius: 50%;
    }

    &:hover,
    &.open {
      transform: translateY(-1px);
      box-shadow: 0 2px 0 var(--nt-ink, #1b1712);
    }
  }

  .clip {
    display: flex;
    align-items: center;
    gap: 5px;
    padding: 3px 10px 3px 8px;
    border-radius: 999px;
    font-size: 11.5px;
    font-weight: 650;
    white-space: nowrap;
    color: var(--nt-ink, #1b1712);
    background: var(--nt-paper, #fbf6ec);
    border: 1.5px solid var(--nt-ink, #1b1712);
    transition:
      transform 120ms ease-out,
      background-color 120ms ease-out;

    &:hover:not(:disabled) {
      transform: translateY(-1px);
      color: #1b1712;
      background: var(--nt-peach, #f2c48d);
      box-shadow: 0 2px 0 var(--nt-ink, #1b1712);
    }
    &:disabled {
      cursor: progress;
      opacity: 0.75;
    }
    &[data-state='busy'] svg {
      animation: nitorel-pulse 1s ease-in-out infinite;
    }
    &[data-state='ok'] {
      color: #534f48;
      background: light-dark(#e5eeed, rgba(130, 126, 118, 0.18));
      border-color: #534f48;
    }
    &[data-state='fail'] {
      color: light-dark(#4a4640, #e7bb87);
      background: light-dark(#f9eedc, rgba(231, 187, 135, 0.14));
      border-color: currentColor;
    }
  }

  .sign-in {
    padding: 4px 10px;
    border-radius: 999px;
    font-size: 12px;
    font-weight: 600;
    /* Peach stays light in both themes, so its text stays dark. */
    color: #1b1712;
    background: var(--nt-peach, #f2c48d);
    border: 1.5px solid var(--nt-ink, #1b1712);
    white-space: nowrap;

    &[data-error='true'] {
      background: #f5d4cf;
      border-color: #8c2d1f;
      color: #5c1910;
    }

    &:disabled {
      opacity: 0.6;
      cursor: default;
    }
  }

  .sync-badge {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 3px 9px;
    border-radius: 999px;
    font-size: 11.5px;
    font-weight: 600;
    white-space: nowrap;
    border: 1px solid transparent;

    /* Nothing to act on: a dot is enough, the time is in the tooltip. */
    &.compact {
      padding: 6px;
      &[data-tone='ok'] {
        color: light-dark(#4f7a52, #9ad19c);
        background: transparent;
        border-color: transparent;
        &:hover {
          background: light-dark(rgba(27, 23, 18, 0.07), rgba(255, 255, 255, 0.1));
        }
      }
    }

    .dot {
      width: 7px;
      height: 7px;
      border-radius: 50%;
      background: currentColor;
    }

    &[data-tone='ok'] {
      color: #534f48;
      background: light-dark(#e5eeed, rgba(130, 126, 118, 0.18));
      border-color: light-dark(#8dccee, rgba(130, 126, 118, 0.45));
    }
    &[data-tone='busy'] {
      color: light-dark(#57534d, #f4cfa2);
      background: light-dark(#fbf1df, rgba(242, 196, 141, 0.14));
      border-color: light-dark(#f4cea0, rgba(242, 196, 141, 0.35));
      .dot {
        animation: nitorel-pulse 1s ease-in-out infinite;
      }
    }
    &[data-tone='warn'] {
      color: light-dark(#4a4640, #e7bb87);
      background: light-dark(#f9eedc, rgba(231, 187, 135, 0.14));
      border-color: light-dark(#eec18b, rgba(231, 187, 135, 0.4));
    }
    &[data-tone='muted'] {
      color: light-dark(#6e6a63, #b6b1a8);
      background: light-dark(#f9eddb, rgba(182, 177, 168, 0.12));
      border-color: light-dark(#d7d2c9, rgba(182, 177, 168, 0.3));
    }
  }

  @keyframes nitorel-pulse {
    50% {
      opacity: 0.3;
    }
  }
</style>
