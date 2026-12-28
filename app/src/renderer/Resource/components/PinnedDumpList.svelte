<svelte:options runes={true} />

<script lang="ts">
  import { onMount, untrack } from 'svelte'
  import type {
    NitorelCaptureResult,
    NitorelDumpNote,
    NitorelDumpNotesResult,
    NitorelDumpOptionsResult,
    NitorelDumpSharedList,
    NitorelDumpSharedListsResult
  } from '@deta/services/ipc'
  import type { PinnedDump } from './researchDeskState'
  import { nextDumpPollDelay } from './pinnedDumpPoll'

  /*
   * One Dump list taped to the desk: read it, tick notes off, add a line.
   * It hangs in the empty margin on wide windows and lies above the bookmarks on narrow ones, so
   * an open folder never pushes it down. `list` is null while nothing is pinned.
   */
  let {
    list,
    onPin
  }: {
    list: PinnedDump | null
    onPin: (list: PinnedDump | null) => void
  } = $props()

  const PROFILE = 'https://nitorel.com/profil'
  /** Gaps on both sides of the note in the margin, and the width it needs and may take there. */
  const MARGIN_GAPS = 52
  const NOTE_MIN = 240
  const NOTE_MAX = 330
  const SHORT_LIST = 3

  type Target = { list: string; shared?: string }

  const api = () =>
    window.api as unknown as {
      openURL: (url: string, active: boolean) => void
      nitorelDumpOptions: () => Promise<NitorelDumpOptionsResult>
      nitorelDumpSharedLists: () => Promise<NitorelDumpSharedListsResult>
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
  const keyOf = (pin: PinnedDump | null) =>
    pin === null ? null : typeof pin === 'string' ? `list:${pin}` : `shared:${pin.id}`

  let holder: HTMLElement | undefined = $state()
  let margin = $state(0)
  const noteWidth = $derived(Math.min(NOTE_MAX, margin - MARGIN_GAPS))
  const inMargin = $derived(noteWidth >= NOTE_MIN)

  // Measured, not derived from the window: the bookmarks tree takes a share of it when open.
  onMount(() => {
    const desk = holder?.closest('main')
    const page = desk?.parentElement
    if (!desk || !page) return
    const measure = () => {
      const edge = page.getBoundingClientRect().left + page.clientWidth
      margin = Math.min(edge, window.innerWidth) - desk.getBoundingClientRect().right
    }
    const observer = new ResizeObserver(measure)
    observer.observe(page)
    observer.observe(desk)
    return () => observer.disconnect()
  })

  let status = $state<'loading' | 'ready' | 'signed-out' | 'gone' | 'failed'>('loading')
  let notes = $state<NitorelDumpNote[]>([])
  let count = $state(0)
  let revision = $state<string | null>(null)
  let busyId = $state<string | null>(null)
  let message = $state('')
  let draft = $state('')
  let adding = $state(false)
  let showAll = $state(false)

  let picking = $state(false)
  let pickerStatus = $state<'loading' | 'ready' | 'signed-out' | 'failed'>('loading')
  let lists = $state<string[]>([])
  let sharedLists = $state<NitorelDumpSharedList[]>([])

  let seq = 0
  /** Kept until its note is saved, so sending the same line again cannot add it twice. */
  let pendingAdd: { text: string; shared: string; id: string } | null = null

  const key = $derived(keyOf(list))
  const isShared = $derived(list !== null && typeof list !== 'string')
  const title = $derived(
    list === null ? '' : typeof list === 'string' ? list || 'Gelen kutusu' : list.name
  )
  // Open notes first; the order inside each half is the one Dump gave.
  const sorted = $derived([...notes.filter((n) => !n.done), ...notes.filter((n) => n.done)])
  const openCount = $derived(notes.filter((n) => !n.done).length)
  const visible = $derived(inMargin || showAll ? sorted : sorted.slice(0, SHORT_LIST))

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
        onPin({ id: pin.id, name: res.name })
      }
      return true
    }
    // A failed background check leaves the notes readable; the next one tries again.
    if (mode === 'full' || res.reason !== 'failed') status = res.reason
    return res.reason !== 'failed'
  }

  // Follows the pinned list itself: a renamed shared list is still the same one.
  $effect(() => {
    if (key === null) return
    message = ''
    showAll = false
    untrack(() => list !== null && void load(list))
  })

  onMount(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    let failures = 0
    let stopped = false

    const check = async (mode: 'quiet' | 'poll') => {
      clearTimeout(timer)
      if (list !== null && !document.hidden && busyId === null && !adding) {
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

  const openPicker = async () => {
    picking = true
    pickerStatus = 'loading'
    const [own, shared] = await Promise.all([
      api()
        .nitorelDumpOptions()
        .catch((): NitorelDumpOptionsResult => ({ ok: false, reason: 'failed' })),
      api()
        .nitorelDumpSharedLists()
        .catch((): NitorelDumpSharedListsResult => ({ ok: false, reason: 'failed' }))
    ])
    sharedLists = shared.ok ? shared.lists : []
    if (own.ok) {
      lists = own.lists
      pickerStatus = 'ready'
    } else {
      pickerStatus = own.reason
    }
  }

  const pick = (next: PinnedDump | null) => {
    picking = false
    onPin(next)
  }

  const toggle = async (note: NitorelDumpNote) => {
    if (list === null || busyId !== null || revision === null) return
    const pin = list
    const pinKey = key
    const done = !note.done
    busyId = note.id
    message = ''
    const send = () =>
      api()
        .nitorelDumpNoteDone({ ...targetOf(pin), id: note.id, done, revision: revision ?? '' })
        .catch(() => 'failed' as const)

    let res = await send()
    if (res === 'conflict' && key === pinKey) {
      // Something else in the list changed meanwhile. If this note did not, the tick still stands.
      await load(pin, 'quiet')
      if (key === pinKey && notes.some((n) => n.id === note.id && n.done !== done)) {
        res = await send()
      }
    }
    if (key === pinKey) {
      if (res === 'conflict') message = 'Liste başka yerde değişti, yenilendi.'
      else if (res === 'signed-out') message = 'Nitorel oturumu yok, işaretlenemedi.'
      else if (res === 'failed') message = 'İşaretlenemedi.'
      // Every write moves the revision on, so the next tick needs the fresh one.
      if (res === 'ok' || res === 'conflict') await load(pin, 'quiet')
    }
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
    if (list === null || !text || adding) return
    const pin = list
    const pinKey = key
    adding = true
    message = ''
    const res = await send(pin, text)
    adding = false
    if (res === 'signed-out') message = 'Nitorel oturumu yok. Metnin duruyor.'
    else if (res === 'failed') message = 'Eklenemedi. Metnin duruyor.'
    else {
      draft = ''
      if (res === 'queued') message = 'Çevrimdışı kuyruğa alındı; bağlantı gelince gidecek.'
      else if (key === pinKey) await load(pin, 'quiet')
    }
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
      {#if sharedLists.length > 0}
        <span class="kicker">PAYLAŞILAN</span>
        <div class="chips" role="group" aria-label="Sabitlenecek paylaşılan liste">
          {#each sharedLists as shared (shared.id)}
            <button
              type="button"
              class="chip"
              aria-pressed={key === `shared:${shared.id}`}
              onclick={() => pick(shared)}
            >
              👥 {shared.name}
            </button>
          {/each}
        </div>
      {/if}
    {/if}
    <button type="button" class="link" onclick={() => (picking = false)}>Vazgeç</button>
  </div>
{/snippet}

<div
  class="holder"
  class:in-margin={inMargin}
  style:width={inMargin ? `${noteWidth}px` : undefined}
  bind:this={holder}
>
  {#if list === null}
    {#if picking}
      <section class="note" aria-label="Dump listesi seç">
        <span class="kicker">DUMP LİSTESİ SABİTLE</span>
        {@render picker()}
      </section>
    {:else}
      <button type="button" class="pin-cta" data-pin-dump-list onclick={openPicker}>
        + Dump listesi sabitle
      </button>
    {/if}
  {:else}
    <section class="note" aria-label={`Sabit Dump listesi: ${title}`} data-pinned-dump-list>
      <header>
        <div class="heading">
          <h3>{title}</h3>
          {#if isShared}<span class="badge">👥 Paylaşılan</span>{/if}
          {#if status === 'ready' && notes.length > 0}
            <span class="muted">
              {count > notes.length ? `${count} nottan ilk ${notes.length}` : `${openCount} açık`}
            </span>
          {/if}
        </div>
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

      {#if picking}{@render picker()}{/if}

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
        <button type="button" class="link" onclick={() => list !== null && load(list)}>
          Tekrar dene
        </button>
      {:else}
        {#if visible.length > 0}
          <ul>
            {#each visible as note (note.id)}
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
          {#if !inMargin && sorted.length > SHORT_LIST}
            <button
              type="button"
              class="link more"
              aria-expanded={showAll}
              onclick={() => (showAll = !showAll)}
            >
              {showAll ? 'Daralt' : `Tümü (${sorted.length})`}
            </button>
          {/if}
        </form>
      {/if}

      {#if message}<p class="message" role="status">{message}</p>{/if}
    </section>
  {/if}
</div>

<style lang="scss">
  .holder {
    width: 100%;
    margin-bottom: 1.6rem;

    /* The empty margin beside the desk. The holder spans the page so the note can stay in view. */
    &.in-margin {
      position: absolute;
      top: 0;
      bottom: 0;
      left: calc(100% + 1.75rem);
      margin: 0;
    }
  }

  /* A sheet of paper taped to the desk. */
  .note {
    position: relative;
    padding: 1.05rem 1.15rem 1rem;
    border-radius: 4px 14px 14px 14px;
    border: 1.5px solid var(--nt-ink, #1b1712);
    background: light-dark(#fdeee0, #2b251d);
    box-shadow: 4px 4px 0 var(--nt-shadow, #1b1712);
    display: flex;
    flex-direction: column;
    align-items: stretch;
    gap: 0.6rem;

    &::before {
      content: '';
      position: absolute;
      top: -11px;
      left: 26px;
      width: 74px;
      height: 20px;
      background: light-dark(rgba(242, 196, 141, 0.85), rgba(201, 181, 151, 0.55));
      border-inline: 1px dashed light-dark(rgba(27, 23, 18, 0.25), rgba(239, 228, 207, 0.3));
      transform: rotate(-3deg);
      pointer-events: none;
    }
  }

  .in-margin .note {
    position: sticky;
    top: 1.5rem;
    max-height: calc(100vh - 6rem);
  }

  header,
  .heading,
  .actions {
    display: flex;
    align-items: baseline;
    gap: 0.35rem 0.65rem;
    flex-wrap: wrap;
  }

  header {
    justify-content: space-between;
  }

  .badge {
    font-size: 0.7rem;
    font-weight: 600;
    padding: 0.08rem 0.45rem;
    border-radius: 999px;
    border: 1px solid light-dark(rgba(27, 23, 18, 0.25), rgba(239, 228, 207, 0.3));
    color: var(--nt-ink-soft, #5b544a);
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
    font-size: 1.2rem;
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
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(230px, 1fr));
    column-gap: 1.25rem;
  }

  .in-margin ul {
    grid-template-columns: minmax(0, 1fr);
    min-height: 3rem;
    max-height: none;
  }

  li {
    border-bottom: 1px solid light-dark(rgba(27, 23, 18, 0.09), rgba(239, 228, 207, 0.1));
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

  .more {
    align-self: center;
    white-space: nowrap;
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
    padding: 0.6rem;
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
