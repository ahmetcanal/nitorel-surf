<script lang="ts">
  import { onMount } from 'svelte'
  import { useConfig } from '@deta/services'
  import { resolveNewTabSubmitTarget, resolveNavigationInput } from '@deta/services/browser'
  import { useMessagePortClient } from '@deta/services/messagePort'
  import { ViewLocation } from '@deta/types'
  import {
    DEFAULT_SEARCH_ENGINE,
    SEARCH_ENGINES,
    parseStringIntoBrowserLocation
  } from '@deta/utils'

  /*
   * Araştırma Masası capture & search box:
   * - Enter / "Ara": navigates in the SAME tab (preserves tab ID; never opens a duplicate tab).
   * - Ctrl+Enter: smart save (link -> Marks, text -> Dump).
   * - Alt+1 / Alt+2 / Alt+3: straight to Dump / Marks / Day.
   */

  type Target = 'dump' | 'marks' | 'day'
  type Result =
    | { ok: true; status: 'saved' | 'duplicate' | 'queued' }
    | { ok: false; reason: 'signed-out' | 'failed'; detail?: string }

  let {
    viewLocation = null,
    onCaptured
  }: {
    viewLocation?: ViewLocation | null
    onCaptured?: (target: Target) => void
  } = $props()

  const DRAFT_KEY = 'nitorel-capture-draft'
  const PROFILE = 'https://nitorel.com/profil'

  const TARGETS: { id: Target; label: string; done: string; key: string; tint: string }[] = [
    { id: 'dump', label: "Dump'a at", done: "Dump'a eklendi", key: '1', tint: '#fdeee0' },
    { id: 'marks', label: "Marks'a kaydet", done: "Marks'a kaydedildi", key: '2', tint: '#fde8ea' },
    { id: 'day', label: "Day'e yaz", done: 'Bugünün kaydına eklendi', key: '3', tint: '#e8eefb' }
  ]

  const config = useConfig()
  const messagePort = useMessagePortClient()
  const api = () =>
    window.api as unknown as {
      openURL: (url: string, active: boolean) => void
      nitorelCapture?: (target: Target, text: string) => Promise<Result>
      nitorelOpenApp?: (app: Target) => void
    }

  let field = $state<HTMLTextAreaElement>()
  let text = $state(localStorage.getItem(DRAFT_KEY) ?? '')
  let busy = $state<Target | null>(null)
  let notice = $state<{
    tone: 'ok' | 'warn'
    text: string
    open?: Target
    signIn?: boolean
  } | null>(null)
  let noticeTimer: ReturnType<typeof setTimeout> | null = null

  const trimmed = $derived(text.trim())
  const hasLink = $derived(/https?:\/\/\S+/i.test(trimmed))
  const isOnlyLocation = $derived(
    trimmed.length > 0 && !/\s/.test(trimmed) && parseStringIntoBrowserLocation(trimmed) !== null
  )
  const smart = $derived<Target>(hasLink || isOnlyLocation ? 'marks' : 'dump')

  export function focusInput() {
    field?.focus()
  }

  $effect(() => {
    if (text) localStorage.setItem(DRAFT_KEY, text)
    else localStorage.removeItem(DRAFT_KEY)
  })

  onMount(() => {
    field?.focus()
    return () => {
      if (noticeTimer) clearTimeout(noticeTimer)
    }
  })

  const show = (next: NonNullable<typeof notice>) => {
    notice = next
    if (noticeTimer) clearTimeout(noticeTimer)
    noticeTimer = setTimeout(() => (notice = null), next.tone === 'ok' ? 5000 : 9000)
  }

  const getSearchUrl = (query: string) => {
    const engine =
      SEARCH_ENGINES.find((e) => e.key === config.settingsValue?.search_engine) ??
      SEARCH_ENGINES.find((e) => e.key === DEFAULT_SEARCH_ENGINE)
    return engine ? engine.getUrl(encodeURIComponent(query)) : ''
  }

  const go = (explicitNewTab = false) => {
    const url = resolveNavigationInput(trimmed, parseStringIntoBrowserLocation, getSearchUrl)
    if (!url) return
    const target = resolveNewTabSubmitTarget(
      viewLocation === ViewLocation.Sidebar ? 'sidebar' : 'tab',
      explicitNewTab
    )
    if (target === 'tab') {
      api().openURL(url, true)
    } else {
      void messagePort.navigateURL.send({ url, target: 'active_tab' })
    }
    text = ''
  }

  const save = async (target: Target) => {
    if (!trimmed || busy) return
    const capture = api().nitorelCapture
    if (!capture) return

    let payload = trimmed
    if (target === 'marks' && !hasLink && isOnlyLocation) {
      payload = parseStringIntoBrowserLocation(trimmed) ?? trimmed
    }
    if (target === 'marks' && !/https?:\/\/\S+/i.test(payload)) {
      show({ tone: 'warn', text: 'Marks için bir link yapıştır. Düz metin Dump ya da Day için.' })
      return
    }

    busy = target
    try {
      const result = await capture(target, payload)
      const meta = TARGETS.find((t) => t.id === target)!
      if (result.ok) {
        text = ''
        show({
          tone: 'ok',
          text:
            result.status === 'duplicate'
              ? 'Bu link Marks’ta zaten var'
              : result.status === 'queued'
                ? 'Çevrimdışı kuyruğa alındı; bağlantı gelince gönderilecek'
                : meta.done,
          open: result.status === 'queued' ? undefined : target
        })
        onCaptured?.(target)
        field?.focus()
      } else if (result.reason === 'signed-out') {
        show({ tone: 'warn', text: 'Nitorel oturumu yok. Metnin duruyor.', signIn: true })
      } else {
        show({
          tone: 'warn',
          text: `Kaydedilemedi${result.detail ? ` (${result.detail})` : ''}. Metnin duruyor.`
        })
      }
    } catch {
      show({ tone: 'warn', text: 'Kaydedilemedi. Metnin duruyor.' })
    } finally {
      busy = null
    }
  }

  const onKeydown = (e: KeyboardEvent) => {
    if (e.isComposing) return
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      if (e.ctrlKey || e.metaKey) save(smart)
      else go(false)
      return
    }
    if (e.altKey && !e.ctrlKey && !e.metaKey) {
      const target = TARGETS.find((t) => t.key === e.key || e.code === `Digit${t.key}`)
      if (target) {
        e.preventDefault()
        save(target.id)
      }
    }
  }

  const openApp = (app: Target) => api().nitorelOpenApp?.(app)
</script>

<section class="capture" class:has-text={trimmed.length > 0}>
  <textarea
    bind:this={field}
    bind:value={text}
    onkeydown={onKeydown}
    rows="2"
    spellcheck="false"
    placeholder="Aklından geçeni yaz, link yapıştır ya da ara…"
    aria-label="Yaz, kaydet ya da ara"
  ></textarea>

  <div class="bar">
    <div class="targets">
      {#each TARGETS as t (t.id)}
        <button
          type="button"
          class="target"
          class:smart={trimmed.length > 0 && smart === t.id}
          style="--tint: {t.tint}"
          disabled={!trimmed || busy !== null}
          title={`${t.label} (Alt+${t.key})`}
          onclick={() => save(t.id)}
        >
          <span>{busy === t.id ? 'Kaydediliyor…' : t.label}</span>
          <kbd>Alt {t.key}</kbd>
        </button>
      {/each}
    </div>

    <button
      type="button"
      class="search"
      disabled={!trimmed}
      onclick={(e) => go(e.ctrlKey || e.metaKey)}
      title="Aynı sekmede aç ya da web’de ara (Ctrl+Tık: yeni sekme)"
    >
      <span>{isOnlyLocation ? 'Aç' : 'Ara'}</span>
      <kbd>↵</kbd>
    </button>
  </div>

  <div class="foot">
    {#if notice}
      <p class="notice" data-tone={notice.tone} role="status">
        <span>{notice.tone === 'ok' ? '✓' : '!'}</span>
        <span>{notice.text}</span>
        {#if notice.open}
          <button type="button" class="link" onclick={() => openApp(notice!.open!)}>Aç</button>
        {/if}
        {#if notice.signIn}
          <button type="button" class="link" onclick={() => api().openURL(PROFILE, true)}>
            nitorel.com'da giriş yap
          </button>
        {/if}
      </p>
    {:else if trimmed}
      <p class="hint">
        <kbd>Ctrl ↵</kbd>
        {smart === 'marks' ? "Marks'a kaydeder" : "Dump'a atar"} · <kbd>⇧ ↵</kbd> yeni satır
      </p>
    {:else}
      <p class="hint">Yaz ve bırak: Dump, Marks ya da Day. Enter ile ara.</p>
    {/if}
  </div>
</section>

<style lang="scss">
  .capture {
    width: 100%;
    display: flex;
    flex-direction: column;
    gap: 0.6rem;
    padding: 0.9rem 1rem 0.65rem;
    border-radius: 16px;
    border: 1.75px solid var(--nt-line, #1b1712);
    background: light-dark(#fefcf9, var(--nt-card, #26221c));
    box-shadow: 4px 4px 0 var(--nt-shadow, #1b1712);
    transition:
      box-shadow 140ms ease-out,
      transform 140ms ease-out;

    &:focus-within {
      transform: translate(-1px, -1px);
      box-shadow: 5px 5px 0 var(--nt-shadow, #1b1712);
    }
  }

  textarea {
    width: 100%;
    resize: none;
    border: none;
    outline: none;
    background: transparent;
    font: inherit;
    font-size: 1rem;
    line-height: 1.45;
    color: var(--nt-ink, #1b1712);
    field-sizing: content;
    min-height: 2.9em;
    max-height: 12em;

    &::placeholder {
      color: var(--nt-ink-soft, #848078);
    }
  }

  .bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
    flex-wrap: wrap;
  }

  .targets {
    display: flex;
    gap: 0.45rem;
    flex-wrap: wrap;
  }

  button {
    font: inherit;
    cursor: pointer;
  }

  .target,
  .search {
    display: inline-flex;
    align-items: center;
    gap: 0.4rem;
    padding: 0.34rem 0.68rem;
    border-radius: 10px;
    font-size: 0.82rem;
    font-weight: 600;
    color: var(--nt-ink, #1b1712);
    border: 1.5px solid var(--nt-line, #1b1712);
    transition:
      transform 110ms ease-out,
      box-shadow 110ms ease-out,
      opacity 110ms;

    &:not(:disabled):hover {
      transform: translate(-1px, -1px);
      box-shadow: 2px 2px 0 var(--nt-shadow, #1b1712);
    }

    &:focus-visible {
      outline: 2px solid var(--nt-ink, #1b1712);
      outline-offset: 2px;
    }

    &:disabled {
      cursor: default;
      opacity: 0.46;
    }
  }

  .target {
    background: light-dark(var(--tint), transparent);

    &.smart {
      box-shadow: 2px 2px 0 var(--nt-shadow, #1b1712);
      outline: 2px solid var(--nt-ink, #1b1712);
      outline-offset: 1px;
    }
  }

  .search {
    background: var(--nt-ink, #1b1712);
    color: light-dark(#fbf6ec, #1b1712);
    border-color: var(--nt-ink, #1b1712);

    kbd {
      color: inherit;
      opacity: 0.72;
      border-color: currentColor;
    }
  }

  kbd {
    font-family: inherit;
    font-size: 0.67rem;
    font-weight: 600;
    padding: 0 0.32rem;
    border-radius: 5px;
    border: 1px solid var(--nt-ink-soft, #848078);
    color: var(--nt-ink-soft, #5b544a);
    line-height: 1.45;
  }

  .foot {
    min-height: 1.3rem;
    display: flex;
    align-items: center;
  }

  .hint,
  .notice {
    margin: 0;
    font-size: 0.76rem;
    color: var(--nt-ink-soft, #5b544a);
    display: flex;
    align-items: center;
    gap: 0.35rem;
    flex-wrap: wrap;
  }

  .notice[data-tone='ok'] {
    color: light-dark(#3b5c3d, #9ad19c);
    font-weight: 600;
  }

  .notice[data-tone='warn'] {
    color: light-dark(#8a4b1f, #e5ba86);
    font-weight: 600;
  }

  .link {
    border: none;
    background: none;
    padding: 0;
    font-size: inherit;
    font-weight: 700;
    color: var(--nt-ink, #1b1712);
    text-decoration: underline;
    text-underline-offset: 2px;
  }
</style>
