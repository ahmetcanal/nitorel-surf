<script lang="ts">
  import { onMount } from 'svelte'

  /*
   * New-tab greeting and shortcuts to the Nitorel apps.
   * Each app opens in the side panel with the shared .nitorel.com session;
   * a tab is used only as a fallback.
   */

  type Account = { signedIn: false } | { signedIn: true; email: string; name: string }

  const APPS = [
    {
      id: 'dump',
      name: 'Dump',
      hint: 'Aklındakini boşalt',
      url: 'https://dump.nitorel.com',
      tint: '#fdeee0'
    },
    {
      id: 'marks',
      name: 'Marks',
      hint: 'Okuma listesi, projeler',
      url: 'https://marks.nitorel.com/app',
      tint: '#fde8ea'
    },
    {
      id: 'day',
      name: 'Day',
      hint: 'Bugünün kaydı',
      url: 'https://day.nitorel.com/today',
      tint: '#e8eefb'
    }
  ] as const

  let account = $state<Account>({ signedIn: false })

  const greeting = () => {
    const h = new Date().getHours()
    return h < 5 ? 'İyi geceler' : h < 12 ? 'Günaydın' : h < 18 ? 'İyi günler' : 'İyi akşamlar'
  }

  const firstName = $derived(
    account.signedIn ? (account.name || account.email.split('@')[0] || '').split(' ')[0] : ''
  )

  onMount(async () => {
    try {
      const api = window.api as unknown as { nitorelAccount?: () => Promise<Account> }
      if (api.nitorelAccount) account = await api.nitorelAccount()
    } catch {}
  })

  const open = (id: string, url: string) => {
    const api = window.api as unknown as { nitorelOpenApp?: (app: string) => void }
    if (api.nitorelOpenApp) api.nitorelOpenApp(id)
    else window.api.openURL(url, true)
  }
</script>

<section class="nitorel-strip" aria-label="Nitorel kısayolları">
  <h1 class="hello">
    <svg class="logo" viewBox="0 0 64 64" aria-hidden="true">
      <rect
        x="6"
        y="9"
        width="52"
        height="52"
        rx="14"
        fill="#fbf6ec"
        stroke="#1b1712"
        stroke-width="3"
      />
      <path d="M42 9v15l3.6-2.9 3.6 2.9V9z" fill="#f2c48d" stroke="#1b1712" stroke-width="2" />
      <ellipse cx="22.5" cy="35" rx="4.4" ry="5" fill="#1b1712" />
      <ellipse cx="41.5" cy="35" rx="4.4" ry="5" fill="#1b1712" />
      <path
        d="M27 44.5c2.8 3.4 7.2 3.4 10 0"
        stroke="#1b1712"
        stroke-width="2.6"
        fill="none"
        stroke-linecap="round"
      />
    </svg>
    <span>{greeting()}{firstName ? ` ${firstName}` : ''}</span>
  </h1>
  <div class="apps">
    {#each APPS as app (app.id)}
      <button
        type="button"
        class="app"
        style="--tint: {app.tint}"
        onclick={() => open(app.id, app.url)}
      >
        <b>{app.name}</b>
        <span>{app.hint}</span>
      </button>
    {/each}
  </div>
</section>

<style lang="scss">
  .nitorel-strip {
    width: 100%;
    display: flex;
    flex-direction: column;
    gap: 0.65rem;
  }

  .hello {
    margin: 0;
    display: flex;
    align-items: center;
    gap: 0.55rem;
    font-family: 'Fraunces', 'Gambarino', Georgia, serif;
    font-weight: 700;
    font-size: 1.08rem;
    line-height: 1.25;
    color: var(--nt-ink, #1b1712);
  }

  .logo {
    width: 24px;
    height: 24px;
    flex-shrink: 0;
  }

  .apps {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 0.7rem;
  }

  .app {
    text-align: left;
    padding: 0.65rem 0.85rem;
    border-radius: 13px;
    border: 1.6px solid var(--nt-line, #1b1712);
    background: light-dark(var(--tint), var(--nt-card, #26221c));
    color: var(--nt-ink, #1b1712);
    cursor: pointer;
    font: inherit;
    transition:
      transform 120ms ease-out,
      box-shadow 120ms ease-out;

    b {
      display: block;
      font-size: 0.9rem;
      font-weight: 700;
      line-height: 1.3;
    }

    span {
      display: block;
      margin-top: 0.14rem;
      font-size: 0.78rem;
      color: var(--nt-ink-soft, #5b544a);
    }

    &:hover {
      transform: translate(-1px, -1px);
      box-shadow: 3px 3px 0 var(--nt-shadow, #1b1712);
    }

    &:focus-visible {
      outline: 2px solid var(--nt-ink, #1b1712);
      outline-offset: 2px;
    }
  }

  @media (max-width: 620px) {
    .apps {
      grid-template-columns: 1fr;
    }
  }
</style>
