<svelte:options runes={true} />

<script lang="ts">
  import { onMount } from 'svelte'
  import type {
    NitorelCaptureResult,
    NitorelDumpNote,
    NitorelDumpNotesResult,
    NitorelDumpOptionsResult
  } from '@deta/services/ipc'

  /*
   * One Dump list pinned next to the bookmarks: read it, tick notes off, add a line.
   * `list` is null while nothing is pinned; an empty string is the Dump inbox.
   */
  let {
    list,
    onPin
  }: {
    list: string | null
    onPin: (list: string | null) => void
  } = $props()

  const PROFILE = 'https://nitorel.com/profil'

  const api = () =>
    window.api as unknown as {
      openURL: (url: string, active: boolean) => void
      nitorelDumpOptions: () => Promise<NitorelDumpOptionsResult>
      nitorelDumpNotes: (list: string) => Promise<NitorelDumpNotesResult>
      nitorelDumpNoteDone: (input: {
        list: string
        id: string
        done: boolean
        revision: string
      }) => Promise<'ok' | 'conflict' | 'signed-out' | 'failed'>
      nitorelCapture: (target: 'dump', text: string, list?: string) => Promise<NitorelCaptureResult>
      nitorelOpenApp: (app: 'dump', target?: 'sidebar' | 'tab') => void
    }

  let status = $state<'loading' | 'ready' | 'signed-out' | 'failed'>('loading')
  let notes = $state<NitorelDumpNote[]>([])
  let count = $state(0)
  let revision = $state<string | null>(null)
  let busyId = $state<string | null>(null)
  let message = $state('')
  let draft = $state('')
  let adding = $state(false)

  let picking = $state(false)
  let pickerStatus = $state<'loading' | 'ready' | 'signed-out' | 'failed'>('loading')
  let lists = $state<string[]>([])

  let seq = 0

  const title = $derived(list || 'Gelen kutusu')
  // Open notes first; the order inside each half is the one Dump gave.
  const sorted = $derived([...notes.filter((n) => !n.done), ...notes.filter((n) => n.done)])
  const openCount = $derived(notes.filter((n) => !n.done).length)

  const load = async (target: string, quiet = false) => {
    const mine = ++seq
    if (!quiet) {
      status = 'loading'
      notes = []
    }
    const res = await api()
      .nitorelDumpNotes(target)
      .catch((): NitorelDumpNotesResult => ({ ok: false, reason: 'failed' }))
    if (mine !== seq) return
    if (res.ok) {
      notes = res.notes
      count = res.count
      revision = res.revision
      status = 'ready'
    } else {
      status = res.reason
    }
  }

  $effect(() => {
    message = ''
    if (list !== null) void load(list)
  })

  onMount(() => {
    const onVisible = () => {
      if (!document.hidden && list !== null && busyId === null) void load(list, true)
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  })

  const openPicker = async () => {
    picking = true
    pickerStatus = 'loading'
    const res = await api()
      .nitorelDumpOptions()
      .catch((): NitorelDumpOptionsResult => ({ ok: false, reason: 'failed' }))
    if (res.ok) {
      lists = res.lists
      pickerStatus = 'ready'
    } else {
      pickerStatus = res.reason
    }
  }

  const pick = (next: string | null) => {
    picking = false
    onPin(next)
  }

  const toggle = async (note: NitorelDumpNote) => {
    if (list === null || busyId !== null || revision === null) return
    const target = list
    busyId = note.id
    message = ''
    const done = !note.done
    const res = await api()
      .nitorelDumpNoteDone({ list: target, id: note.id, done, revision })
      .catch(() => 'failed' as const)
    if (list === target) {
      if (res === 'conflict') message = 'Liste başka yerde değişti, yenilendi. Tekrar işaretle.'
      else if (res === 'signed-out') message = 'Nitorel oturumu yok, işaretlenemedi.'
      else if (res === 'failed') message = 'İşaretlenemedi.'
      // Every write moves the revision on, so the next tick needs the fresh one.
      if (res === 'ok' || res === 'conflict') await load(target, true)
    }
    busyId = null
  }

  const add = async (e: SubmitEvent) => {
    e.preventDefault()
    const text = draft.trim()
    if (list === null || !text || adding) return
    const target = list
    adding = true
    message = ''
    const res = await api()
      .nitorelCapture('dump', text, target || undefined)
      .catch((): NitorelCaptureResult => ({ ok: false, reason: 'failed' }))
    adding = false
    if (!res.ok) {
      message =
        res.reason === 'signed-out'
          ? 'Nitorel oturumu yok. Metnin duruyor.'
          : 'Eklenemedi. Metnin duruyor.'
      return
    }
    draft = ''
    if (res.status === 'queued') message = 'Çevrimdışı kuyruğa alındı; bağlantı gelince gidecek.'
    else if (list === target) await load(target, true)
  }
</script>

{#snippet picker()}
  <div class="picker" data-pinned-dump-picker>
    {#if pickerStatus === 'loading'}
      <p class="muted" role="status">Listelerin getiriliyor…</p>
    {:else if pickerStatus === 'signed-out'}
      <p class="muted">Listelerini görmek için Nitorel’e giriş yap.</p>
      <button type="button" class="link" onclick={() => api().openURL(PROFILE, true)}>
        Giriş yap
      </button>
    {:else if pickerStatus === 'failed'}
      <p class="muted">Dump’a ulaşılamadı.</p>
      <button type="button" class="link" onclick={openPicker}>Tekrar dene</button>
    {:else}
      <div class="chips" role="group" aria-label="Sabitlenecek Dump listesi">
        <button type="button" class="chip" aria-pressed={list === ''} onclick={() => pick('')}>
          Gelen kutusu
        </button>
        {#each lists as name (name)}
          <button
            type="button"
            class="chip"
            aria-pressed={list === name}
            onclick={() => pick(name)}
          >
            {name}
          </button>
        {/each}
      </div>
    {/if}
    <button type="button" class="link" onclick={() => (picking = false)}>Vazgeç</button>
  </div>
{/snippet}

{#if list === null}
  {#if picking}
    <section class="card" aria-label="Dump listesi seç">
      <span class="kicker">DUMP LİSTESİ SABİTLE</span>
      {@render picker()}
    </section>
  {:else}
    <button type="button" class="pin-cta" data-pin-dump-list onclick={openPicker}>
      + Dump listesi sabitle
    </button>
  {/if}
{:else}
  <section class="card" aria-label={`Sabit Dump listesi: ${title}`} data-pinned-dump-list>
    <header>
      <span class="kicker">SABİT DUMP LİSTESİ</span>
      <div class="actions">
        <button type="button" class="link" onclick={() => api().nitorelOpenApp('dump')}>
          Dump’ta aç ↗
        </button>
        <button
          type="button"
          class="link"
          onclick={() => (picking ? (picking = false) : void openPicker())}
        >
          Değiştir
        </button>
        <button type="button" class="link" onclick={() => pick(null)}>Kaldır</button>
      </div>
    </header>

    <div class="title-row">
      <h3>{title}</h3>
      {#if status === 'ready' && notes.length > 0}
        <span class="muted">
          {count > notes.length ? `${count} nottan ilk ${notes.length}` : `${openCount} açık`}
        </span>
      {/if}
    </div>

    {#if picking}{@render picker()}{/if}

    {#if status === 'loading'}
      <p class="muted" role="status">Notlar getiriliyor…</p>
    {:else if status === 'signed-out'}
      <p class="muted">Bu listeyi görmek için Nitorel’e giriş yap.</p>
      <button type="button" class="link" onclick={() => api().openURL(PROFILE, true)}>
        Giriş yap
      </button>
    {:else if status === 'failed'}
      <p class="muted">Liste alınamadı.</p>
      <button type="button" class="link" onclick={() => list !== null && load(list)}>
        Tekrar dene
      </button>
    {:else}
      {#if sorted.length > 0}
        <ul>
          {#each sorted as note (note.id)}
            <li>
              <label class:done={note.done}>
                <input
                  type="checkbox"
                  checked={note.done}
                  disabled={busyId !== null || revision === null}
                  onclick={(e) => {
                    // The box follows the saved state, never an unconfirmed click.
                    e.preventDefault()
                    void toggle(note)
                  }}
                />
                <span>{note.text}</span>
              </label>
            </li>
          {/each}
        </ul>
      {:else}
        <p class="muted">Bu listede not yok.</p>
      {/if}

      <form onsubmit={add}>
        <input
          type="text"
          bind:value={draft}
          maxlength="1800"
          placeholder="Bir satır ekle…"
          aria-label={`${title} listesine ekle`}
        />
        <button type="submit" class="add" disabled={adding || !draft.trim()}>
          {adding ? '…' : 'Ekle'}
        </button>
      </form>
    {/if}

    {#if message}<p class="message" role="status">{message}</p>{/if}
  </section>
{/if}

<style lang="scss">
  .card {
    margin-top: 1rem;
    padding: 1.1rem 1.25rem 1.15rem;
    border-radius: 16px;
    border: 1.5px solid light-dark(rgba(27, 23, 18, 0.22), rgba(239, 228, 207, 0.22));
    background: light-dark(#fdeee0, #2b251d);
    box-shadow: 0 2px 0 light-dark(rgba(27, 23, 18, 0.06), rgba(0, 0, 0, 0.3));
    display: flex;
    flex-direction: column;
    align-items: stretch;
    gap: 0.7rem;
  }

  header,
  .title-row,
  .actions {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.65rem;
    flex-wrap: wrap;
  }

  .title-row {
    align-items: baseline;
  }

  .kicker {
    font-size: 0.72rem;
    font-weight: 700;
    letter-spacing: 0.08em;
    color: light-dark(#6c5234, #c9b597);
  }

  h3 {
    margin: 0;
    font-family: 'Fraunces', 'Gambarino', Georgia, serif;
    font-size: 1.3rem;
    font-weight: 700;
    line-height: 1.15;
    color: var(--nt-ink, #1b1712);
    word-break: break-word;
  }

  .muted {
    margin: 0;
    font-size: 0.8rem;
    color: var(--nt-ink-soft, #5b544a);
  }

  .message {
    margin: 0;
    font-size: 0.78rem;
    font-weight: 600;
    color: light-dark(#7d3e14, #f2c48d);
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

  ul {
    list-style: none;
    margin: 0;
    padding: 0;
    max-height: 260px;
    overflow-y: auto;
    display: flex;
    flex-direction: column;
  }

  li + li {
    border-top: 1px solid light-dark(rgba(27, 23, 18, 0.09), rgba(239, 228, 207, 0.1));
  }

  label {
    display: flex;
    align-items: flex-start;
    gap: 0.6rem;
    padding: 0.45rem 0.1rem;
    font-size: 0.86rem;
    line-height: 1.4;
    color: var(--nt-ink, #1b1712);
    cursor: pointer;

    span {
      min-width: 0;
      overflow: hidden;
      display: -webkit-box;
      line-clamp: 3;
      -webkit-line-clamp: 3;
      -webkit-box-orient: vertical;
      white-space: pre-line;
      word-break: break-word;
    }

    input {
      flex-shrink: 0;
      width: 15px;
      height: 15px;
      margin: 0.13rem 0 0;
      accent-color: light-dark(#1b1712, #f2c48d);
      cursor: pointer;
    }

    &.done span {
      text-decoration: line-through;
      opacity: 0.55;
    }
  }

  form {
    display: flex;
    gap: 0.45rem;

    input {
      flex: 1;
      min-width: 0;
      padding: 0.42rem 0.65rem;
      border-radius: 9px;
      border: 1px solid light-dark(rgba(27, 23, 18, 0.22), rgba(239, 228, 207, 0.22));
      background: light-dark(#fffdf8, #1e1a15);
      color: var(--nt-ink, #1b1712);
      font: inherit;
      font-size: 0.83rem;
      outline: none;

      &:focus {
        border-color: var(--nt-ink, #1b1712);
      }
    }
  }

  .add {
    padding: 0.38rem 0.8rem;
    border-radius: 9px;
    border: 1px solid var(--nt-ink, #1b1712);
    background: var(--nt-ink, #1b1712);
    color: light-dark(#fbf6ec, #1b1712);
    font: inherit;
    font-size: 0.8rem;
    font-weight: 600;
    cursor: pointer;

    &:disabled {
      opacity: 0.45;
      cursor: default;
    }
  }

  .picker {
    display: flex;
    flex-direction: column;
    gap: 0.6rem;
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

    &:hover,
    &[aria-pressed='true'] {
      border-color: var(--nt-ink, #1b1712);
    }

    &[aria-pressed='true'] {
      background: light-dark(#f2c48d, rgba(242, 196, 141, 0.28));
    }
  }

  .pin-cta {
    width: 100%;
    margin-top: 1rem;
    padding: 0.8rem;
    border-radius: 14px;
    border: 1.5px dashed light-dark(rgba(27, 23, 18, 0.24), rgba(239, 228, 207, 0.24));
    background: transparent;
    color: var(--nt-ink-soft, #5b544a);
    font: inherit;
    font-size: 0.83rem;
    font-weight: 600;
    cursor: pointer;

    &:hover {
      border-color: var(--nt-ink, #1b1712);
      color: var(--nt-ink, #1b1712);
    }
  }

  button:focus-visible {
    outline: 2px solid var(--nt-ink, #1b1712);
    outline-offset: 2px;
  }
</style>
