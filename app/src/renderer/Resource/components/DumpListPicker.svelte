<svelte:options runes={true} />

<script lang="ts">
  import { onMount } from 'svelte'
  import type {
    NitorelDumpOptionsResult,
    NitorelDumpSharedList,
    NitorelDumpSharedListsResult
  } from '@deta/services/ipc'
  import { MAX_PINNED_DUMPS, pinnedDumpKey, type PinnedDump } from './researchDeskState'

  /* Pins and unpins Dump lists for the desk panel. */
  let {
    pins,
    onPin,
    onUnpin,
    onClose
  }: {
    pins: PinnedDump[]
    onPin: (pin: PinnedDump) => void
    onUnpin: (key: string) => void
    onClose: () => void
  } = $props()

  const api = () =>
    window.api as unknown as {
      openURL: (url: string, active: boolean) => void
      nitorelDumpOptions: () => Promise<NitorelDumpOptionsResult>
      nitorelDumpSharedLists: () => Promise<NitorelDumpSharedListsResult>
    }

  let status = $state<'loading' | 'ready' | 'signed-out' | 'failed'>('loading')
  let lists = $state<string[]>([])
  let sharedLists = $state<NitorelDumpSharedList[]>([])

  const pinnedKeys = $derived(pins.map(pinnedDumpKey))
  const full = $derived(pins.length >= MAX_PINNED_DUMPS)

  const load = async () => {
    status = 'loading'
    const [own, shared] = await Promise.all([
      api()
        .nitorelDumpOptions()
        .catch((): NitorelDumpOptionsResult => ({ ok: false, reason: 'failed' })),
      api()
        .nitorelDumpSharedLists()
        .catch((): NitorelDumpSharedListsResult => ({ ok: false, reason: 'failed' }))
    ])
    sharedLists = shared.ok ? shared.lists : []
    lists = own.ok ? own.lists : []
    status = own.ok ? 'ready' : own.reason
  }

  onMount(() => void load())
</script>

{#snippet chip(pin: PinnedDump, label: string)}
  {@const key = pinnedDumpKey(pin)}
  {@const pinned = pinnedKeys.includes(key)}
  <button
    type="button"
    class="chip"
    aria-pressed={pinned}
    disabled={full && !pinned}
    onclick={() => (pinned ? onUnpin(key) : onPin(pin))}
  >
    {label}{#if pinned}<span aria-hidden="true">&nbsp;×</span>{/if}
  </button>
{/snippet}

<section class="picker" aria-label="Dump listesi seç" data-pinned-dump-picker>
  <header>
    <span class="muted">
      {full
        ? `En fazla ${MAX_PINNED_DUMPS} liste sabitlenir. Yenisi için birini kaldır.`
        : `Sekme olarak sabitle · ${pins.length}/${MAX_PINNED_DUMPS}`}
    </span>
    <button type="button" class="link" onclick={onClose}>Kapat</button>
  </header>

  {#if status === 'loading'}
    <p class="muted" role="status">Listelerin getiriliyor…</p>
  {:else if status === 'signed-out'}
    <p class="muted">Listelerini görmek için Nitorel’e giriş yap.</p>
    <button
      type="button"
      class="link"
      onclick={() => api().openURL('https://nitorel.com/profil', true)}
    >
      Giriş yap
    </button>
  {:else if status === 'failed'}
    <p class="muted">Dump’a ulaşılamadı.</p>
    <button type="button" class="link" onclick={load}>Tekrar dene</button>
  {:else}
    <div class="chips" role="group" aria-label="Dump listelerin">
      {@render chip('', 'Gelen kutusu')}
      {#each lists as name (name)}{@render chip(name, name)}{/each}
    </div>
    {#if sharedLists.length > 0}
      <span class="muted">Paylaşılan</span>
      <div class="chips" role="group" aria-label="Paylaşılan listeler">
        {#each sharedLists as shared (shared.id)}{@render chip(shared, `👥 ${shared.name}`)}{/each}
      </div>
    {/if}
  {/if}
</section>

<style lang="scss">
  .picker {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
  }

  header {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 0.85rem;
  }

  .muted {
    margin: 0;
    font-size: 0.8rem;
    color: var(--nt-ink-soft, #5b544a);
  }

  .link {
    align-self: flex-start;
    border: none;
    background: none;
    padding: 0;
    font: inherit;
    font-size: 0.78rem;
    font-weight: 600;
    color: var(--nt-ink-soft, #5b544a);
    cursor: pointer;

    &:hover {
      color: var(--nt-ink, #1b1712);
      text-decoration: underline;
      text-underline-offset: 2px;
    }
  }

  .chips {
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem;
  }

  .chip {
    padding: 0.28rem 0.7rem;
    border-radius: 999px;
    border: 1px solid light-dark(rgba(27, 23, 18, 0.2), rgba(239, 228, 207, 0.22));
    background: light-dark(#fffdf8, rgba(255, 255, 255, 0.05));
    color: var(--nt-ink, #1b1712);
    font: inherit;
    font-size: 0.78rem;
    font-weight: 600;
    cursor: pointer;

    &:hover:not(:disabled),
    &[aria-pressed='true'] {
      border-color: var(--nt-ink, #1b1712);
    }

    &:disabled {
      opacity: 0.45;
      cursor: default;
    }

    &[aria-pressed='true'] {
      background: light-dark(#f2c48d, rgba(242, 196, 141, 0.28));
    }
  }

  button:focus-visible {
    outline: 2px solid var(--nt-ink, #1b1712);
    outline-offset: 2px;
  }
</style>
