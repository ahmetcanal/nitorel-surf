<svelte:options runes={true} />

<script lang="ts">
  import { onMount, untrack } from 'svelte'
  import type {
    NitorelCaptureResult,
    NitorelDumpNote,
    NitorelDumpNotesResult
  } from '@deta/services/ipc'
  import { pinnedDumpTitle, type PinnedDump } from './researchDeskState'
  import { nextDumpPollDelay } from './pinnedDumpPoll'

  /*
   * One pinned Dump list in the desk panel: read it, tick notes off, add a line.
   * Every pinned list stays mounted, so a half-written line survives a change of tab; only the
   * `active` one asks Dump for changes on a timer.
   */
  let {
    list,
    active,
    onRename,
    onUnpin,
    onOpenCount
  }: {
    list: PinnedDump
    active: boolean
    onRename: (list: PinnedDump) => void
    onUnpin: () => void
    onOpenCount: (count: number | null) => void
  } = $props()

  const PROFILE = 'https://nitorel.com/profil'

  type Target = { list: string; shared?: string }

  const api = () =>
    window.api as unknown as {
      openURL: (url: string, active: boolean) => void
      nitorelDumpNotes: (input: Target & { known?: string }) => Promise<NitorelDumpNotesResult>
      nitorelDumpNoteDone: (
        input: Target & { id: string; done: boolean; revision: string }
      ) => Promise<'ok' | 'conflict' | 'signed-out' | 'failed'>
      nitorelDumpSharedAdd: (input: {
        shared: string
        id: string
        text: string
      }) => Promise<'ok' | 'signed-out' | 'failed'>
      nitorelCapture: (target: 'dump', text: string, list?: string) => Promise<NitorelCaptureResult>
      nitorelOpenApp: (app: 'dump', target?: 'sidebar' | 'tab') => void
    }

  const targetOf = (pin: PinnedDump): Target =>
    typeof pin === 'string' ? { list: pin } : { list: '', shared: pin.id }

  let status = $state<'loading' | 'ready' | 'signed-out' | 'gone' | 'failed'>('loading')
  let notes = $state<NitorelDumpNote[]>([])
  let count = $state(0)
  let revision = $state<string | null>(null)
  let busyId = $state<string | null>(null)
  let message = $state('')
  let draft = $state('')
  let adding = $state(false)

  let seq = 0
  /** Kept until its note is saved, so sending the same line again cannot add it twice. */
  let pendingAdd: { text: string; shared: string; id: string } | null = null

  const isShared = $derived(typeof list !== 'string')
  const title = $derived(pinnedDumpTitle(list))
  // Open notes first; the order inside each half is the one Dump gave.
  const sorted = $derived([...notes.filter((n) => !n.done), ...notes.filter((n) => n.done)])
  const openCount = $derived(notes.filter((n) => !n.done).length)
  // A list cut short by Dump has more open notes than we can count.
  const partial = $derived(count > notes.length)
  $effect(() => {
    const known = status === 'ready' && !partial ? openCount : null
    untrack(() => onOpenCount(known))
  })

  /** `quiet` keeps what is on screen; `poll` also lets Dump answer "nothing changed". */
  const load = async (pin: PinnedDump, mode: 'full' | 'quiet' | 'poll' = 'full') => {
    const mine = ++seq
    if (mode === 'full') {
      status = 'loading'
      notes = []
      revision = null
    }
    const known = mode === 'poll' && status === 'ready' ? (revision ?? undefined) : undefined
    const res = await api()
      .nitorelDumpNotes({ ...targetOf(pin), ...(known ? { known } : {}) })
      .catch((): NitorelDumpNotesResult => ({ ok: false, reason: 'failed' }))
    if (mine !== seq) return true
    if (res.ok) {
      if ('unchanged' in res) return true
      notes = res.notes
      count = res.count
      revision = res.revision
      status = 'ready'
      if (typeof pin !== 'string' && res.name && res.name !== pin.name) {
        onRename({ id: pin.id, name: res.name })
      }
      return true
    }
    // A failed background check leaves the notes readable; the next one tries again.
    if (mode === 'full' || res.reason !== 'failed') status = res.reason
    return res.reason !== 'failed'
  }

  // Coming back to the tab shows what is there and checks for changes right away.
  let wasActive = untrack(() => active)
  $effect(() => {
    const opened = active && !wasActive
    wasActive = active
    if (opened) untrack(() => status !== 'loading' && void load(list, 'quiet'))
  })

  onMount(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    let failures = 0
    let stopped = false

    const check = async (mode: 'quiet' | 'poll') => {
      clearTimeout(timer)
      if ((active || mode === 'quiet') && !document.hidden && busyId === null && !adding) {
        failures = (await load(list, mode)) ? 0 : failures + 1
      }
      if (stopped) return
      clearTimeout(timer)
      timer = setTimeout(() => void check('poll'), nextDumpPollDelay(failures))
    }
    // Coming back asks for the whole list: a snoozed note may be due without any change in Dump.
    const onReturn = () => {
      if (!document.hidden) void check('quiet')
    }

    void load(list)
    timer = setTimeout(() => void check('poll'), nextDumpPollDelay(0))
    document.addEventListener('visibilitychange', onReturn)
    window.addEventListener('focus', onReturn)
    return () => {
      stopped = true
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', onReturn)
      window.removeEventListener('focus', onReturn)
    }
  })

  const toggle = async (note: NitorelDumpNote) => {
    if (busyId !== null || revision === null) return
    const pin = list
    const done = !note.done
    busyId = note.id
    message = ''
    const send = () =>
      api()
        .nitorelDumpNoteDone({ ...targetOf(pin), id: note.id, done, revision: revision ?? '' })
        .catch(() => 'failed' as const)

    let res = await send()
    if (res === 'conflict') {
      // Something else in the list changed meanwhile. If this note did not, the tick still stands.
      await load(pin, 'quiet')
      if (notes.some((n) => n.id === note.id && n.done !== done)) {
        res = await send()
      }
    }
    if (res === 'conflict') message = 'Liste başka yerde değişti, yenilendi.'
    else if (res === 'signed-out') message = 'Nitorel oturumu yok, işaretlenemedi.'
    else if (res === 'failed') message = 'İşaretlenemedi.'
    // Every write moves the revision on, so the next tick needs the fresh one.
    if (res === 'ok' || res === 'conflict') await load(pin, 'quiet')
    busyId = null
  }

  const send = async (pin: PinnedDump, text: string) => {
    if (typeof pin === 'string') {
      const res = await api()
        .nitorelCapture('dump', text, pin || undefined)
        .catch((): NitorelCaptureResult => ({ ok: false, reason: 'failed' }))
      if (!res.ok) return res.reason === 'signed-out' ? 'signed-out' : 'failed'
      return res.status === 'queued' ? 'queued' : 'ok'
    }
    if (pendingAdd?.text !== text || pendingAdd.shared !== pin.id) {
      pendingAdd = { text, shared: pin.id, id: crypto.randomUUID() }
    }
    const res = await api()
      .nitorelDumpSharedAdd({ shared: pin.id, id: pendingAdd.id, text })
      .catch(() => 'failed' as const)
    if (res === 'ok') pendingAdd = null
    return res
  }

  const add = async (e: SubmitEvent) => {
    e.preventDefault()
    const text = draft.trim()
    if (!text || adding) return
    const pin = list
    adding = true
    message = ''
    const res = await send(pin, text)
    adding = false
    if (res === 'signed-out') message = 'Nitorel oturumu yok. Metnin duruyor.'
    else if (res === 'failed') message = 'Eklenemedi. Metnin duruyor.'
    else {
      draft = ''
      if (res === 'queued') message = 'Çevrimdışı kuyruğa alındı; bağlantı gelince gidecek.'
      else await load(pin, 'quiet')
    }
  }
</script>

<section
  class="list"
  hidden={!active}
  role="tabpanel"
  aria-label={`Sabit Dump listesi: ${title}`}
  data-pinned-dump-list={title}
>
  <header>
    <span class="muted">
      {isShared ? '👥 Paylaşılan liste' : 'Dump listesi'}
      {#if status === 'ready' && notes.length > 0}
        · {partial ? `${count} nottan ilk ${notes.length}` : `${openCount} açık`}
      {/if}
    </span>
    <div class="actions">
      <button type="button" class="link" onclick={() => api().nitorelOpenApp('dump')}>
        Dump’ta aç ↗
      </button>
      <button type="button" class="link" data-unpin-dump-list onclick={onUnpin}>Kaldır</button>
    </div>
  </header>

  {#if status === 'loading'}
    <p class="muted" role="status">Notlar getiriliyor…</p>
  {:else if status === 'signed-out'}
    <p class="muted">Bu listeyi görmek için Nitorel’e giriş yap.</p>
    <button type="button" class="link" onclick={() => api().openURL(PROFILE, true)}>
      Giriş yap
    </button>
  {:else if status === 'gone'}
    <p class="muted">Bu paylaşılan liste artık yok ya da erişimin kaldırıldı.</p>
  {:else if status === 'failed'}
    <p class="muted">Liste alınamadı.</p>
    <button type="button" class="link" onclick={() => load(list)}>Tekrar dene</button>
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

<style lang="scss">
  .list {
    display: flex;
    flex-direction: column;
    gap: 0.7rem;

    &[hidden] {
      display: none;
    }
  }

  header,
  .actions {
    display: flex;
    align-items: baseline;
    gap: 0.35rem 0.85rem;
    flex-wrap: wrap;
  }

  header {
    justify-content: space-between;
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
    max-height: min(52vh, 460px);
    overflow-y: auto;
  }

  li {
    border-bottom: 1px solid light-dark(rgba(27, 23, 18, 0.09), rgba(239, 228, 207, 0.1));
  }

  label {
    display: flex;
    align-items: flex-start;
    gap: 0.6rem;
    padding: 0.55rem 0.1rem;
    font-size: 0.9rem;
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

  button:focus-visible {
    outline: 2px solid var(--nt-ink, #1b1712);
    outline-offset: 2px;
  }
</style>
