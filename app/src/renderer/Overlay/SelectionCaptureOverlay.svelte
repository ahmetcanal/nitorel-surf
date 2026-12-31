<svelte:options runes={true} />

<script lang="ts">
  import { onMount, tick } from 'svelte'
  import { fromStore } from 'svelte/store'
  import { Icon } from '@deta/icons'
  import { appLanguage, pickLang } from '@deta/utils/i18n'
  import type {
    NitorelCaptureResult,
    NitorelMarksCollection,
    NitorelMarksLibraryResult,
    NitorelSelectionLocation,
    NitorelSelectionSaveMarksResult,
    SelectionOverlayActionPayload,
    SelectionOverlayPayload
  } from '@deta/services/ipc'

  const langState = fromStore(appLanguage)
  const L = (tr: string, en: string) => pickLang(tr, en, langState.current)

  type OverlayApi = {
    nitorelMarksLibrary?: (opts?: {
      collection?: string
      q?: string
      offset?: number
    }) => Promise<NitorelMarksLibraryResult>
    nitorelSelectionSaveDump?: (input: {
      quote: string
      title: string
      url: string
      operationId: string
    }) => Promise<NitorelCaptureResult>
    nitorelSelectionSaveMarks?: (input: {
      quote: string
      title: string
      url: string
      comment?: string
      collectionId?: string | null
      location?: NitorelSelectionLocation | null
      operationId: string
    }) => Promise<NitorelSelectionSaveMarksResult>
    selectionOverlayCopy?: (viewId: string) => Promise<boolean>
    sendSelectionOverlayAction?: (payload: SelectionOverlayActionPayload) => void
  }

  type OverlayEvents = {
    onSelectionOverlayUpdate?: (cb: (payload: SelectionOverlayPayload) => void) => () => void
  }

  const api = () => window.api as unknown as OverlayApi
  const events = () => window.preloadEvents as unknown as OverlayEvents

  let state = $state<Extract<SelectionOverlayPayload, { visible: true }> | null>(null)
  let comment = $state('')
  let selectedCollectionId = $state<string>('')
  let collections = $state<NitorelMarksCollection[]>([])
  let collectionsStatus = $state<'idle' | 'loading' | 'ready' | 'signed-out' | 'unavailable'>(
    'idle'
  )

  let busy = $state<'dump' | 'marks' | null>(null)
  let feedback = $state<{
    tone: 'ok' | 'warn'
    text: string
    retryTarget?: 'dump' | 'marks'
    signedOut?: boolean
  } | null>(null)

  let dumpOpId = $state('')
  let marksOpId = $state('')
  let closeTimer: ReturnType<typeof setTimeout> | null = null
  let commentInputEl = $state<HTMLInputElement>()

  const clearCloseTimer = () => {
    if (closeTimer) {
      clearTimeout(closeTimer)
      closeTimer = null
    }
  }

  const hostLabel = $derived.by(() => {
    if (!state?.url) return ''
    try {
      return new URL(state.url).hostname.replace(/^www\./, '')
    } catch {
      return state.url
    }
  })

  const loadAuthorizedCollections = async (preferredId?: string | null) => {
    const fetchLib = api().nitorelMarksLibrary
    if (!fetchLib) {
      collectionsStatus = 'unavailable'
      collections = []
      selectedCollectionId = ''
      return
    }
    collectionsStatus = 'loading'
    try {
      const res = await fetchLib({ collection: '*', offset: 0 })
      if (res.ok) {
        collections = res.collections
        collectionsStatus = 'ready'
        if (preferredId && res.collections.some((c) => c.id === preferredId)) {
          selectedCollectionId = preferredId
        } else {
          selectedCollectionId = ''
        }
      } else if (res.reason === 'signed-out') {
        collections = []
        collectionsStatus = 'signed-out'
        selectedCollectionId = ''
      } else {
        collections = []
        collectionsStatus = 'unavailable'
        selectedCollectionId = ''
      }
    } catch (err) {
      console.error('[selection-capture] failed to load collections', err)
      collections = []
      collectionsStatus = 'unavailable'
      selectedCollectionId = ''
    }
  }

  const applyPayload = (payload: SelectionOverlayPayload) => {
    clearCloseTimer()
    if (!payload.visible) {
      state = null
      busy = null
      feedback = null
      comment = ''
      collectionsStatus = 'idle'
      return
    }

    const isSameToken = state?.token === payload.token
    const enteringPreview = payload.mode === 'preview' && state?.mode !== 'preview'
    state = payload

    if (!isSameToken) {
      comment = ''
      feedback = null
      busy = null
      dumpOpId = `${payload.token}-dump`
      marksOpId = `${payload.token}-marks`
      collectionsStatus = 'idle'
      collections = []
      selectedCollectionId = ''
    }

    if (enteringPreview) {
      feedback = null
      // Network read happens ONLY after the user explicitly clicks "Marks'a kaydet →".
      void loadAuthorizedCollections(payload.preferredCollectionId)
      void tick().then(() => commentInputEl?.focus())
    }
  }

  onMount(() => {
    const unsub = events().onSelectionOverlayUpdate?.((payload) => {
      applyPayload(payload)
    })
    api().sendSelectionOverlayAction?.({ type: 'ready', token: '' })
    return () => {
      clearCloseTimer()
      unsub?.()
    }
  })

  const closeOverlay = (restoreFocus = true) => {
    if (!state) return
    clearCloseTimer()
    api().sendSelectionOverlayAction?.({
      type: 'close',
      token: state.token,
      restoreFocus
    })
  }

  const openPreview = () => {
    if (!state || busy) return
    api().sendSelectionOverlayAction?.({
      type: 'open-preview',
      token: state.token
    })
  }

  const openProfile = () => {
    if (!state) return
    api().sendSelectionOverlayAction?.({
      type: 'open-profile',
      token: state.token
    })
  }

  const copySelection = async () => {
    if (!state || busy) return
    const current = state
    const copied = (await api().selectionOverlayCopy?.(current.viewId)) === true
    if (state?.token !== current.token) return
    feedback = copied
      ? { tone: 'ok', text: L('Kopyalandı', 'Copied') }
      : { tone: 'warn', text: L('Kopyalanamadı', 'Could not copy') }
    clearCloseTimer()
    closeTimer = setTimeout(() => closeOverlay(true), copied ? 700 : 1600)
  }

  const submitDump = async () => {
    if (!state || busy) return
    const saveDump = api().nitorelSelectionSaveDump
    if (!saveDump) return
    const current = state
    busy = 'dump'
    feedback = null
    try {
      const res = await saveDump({
        quote: current.quote,
        title: current.title,
        url: current.url,
        operationId: dumpOpId
      })
      if (state?.token !== current.token) return
      if (res.ok) {
        feedback = {
          tone: 'ok',
          text:
            res.status === 'queued'
              ? L(
                  'Çevrimdışı kuyruğa alındı; bağlantı gelince gönderilecek',
                  'Queued offline; will be sent when back online'
                )
              : L("Dump'a gönderildi", 'Sent to Dump')
        }
        closeTimer = setTimeout(() => closeOverlay(true), 1200)
      } else if (res.reason === 'signed-out') {
        feedback = {
          tone: 'warn',
          text: L('Nitorel oturumu yok', 'Not signed in to Nitorel'),
          retryTarget: 'dump',
          signedOut: true
        }
      } else {
        feedback = {
          tone: 'warn',
          text: L('Gönderilemedi', 'Could not send'),
          retryTarget: 'dump'
        }
      }
    } catch {
      if (state?.token !== current.token) return
      feedback = { tone: 'warn', text: L('Gönderilemedi', 'Could not send'), retryTarget: 'dump' }
    } finally {
      busy = null
    }
  }

  const submitMarks = async () => {
    if (!state || busy) return
    const saveMarks = api().nitorelSelectionSaveMarks
    if (!saveMarks) return
    const current = state
    const targetCollectionId =
      collectionsStatus === 'ready' &&
      selectedCollectionId &&
      collections.some((c) => c.id === selectedCollectionId)
        ? selectedCollectionId
        : null

    busy = 'marks'
    feedback = null
    try {
      const plainLocation = current.location
        ? {
            exact: String(current.location.exact ?? ''),
            prefix: String(current.location.prefix ?? ''),
            suffix: String(current.location.suffix ?? ''),
            unambiguous: Boolean(current.location.unambiguous)
          }
        : null
      const res = await saveMarks({
        quote: current.quote,
        title: current.title,
        url: current.url,
        comment: comment.trim(),
        collectionId: targetCollectionId,
        location: plainLocation,
        operationId: marksOpId
      })
      if (state?.token !== current.token) return
      if (res.ok) {
        if (res.status !== 'queued') {
          api().sendSelectionOverlayAction?.({
            type: 'saved-marks',
            token: current.token,
            collectionId: res.collectionId,
            bookmarkId: res.bookmarkId
          })
        }
        const targetLabel =
          res.status === 'queued'
            ? L(
                'Çevrimdışı kuyruğa alındı; bağlantı gelince gönderilecek',
                'Queued offline; will be sent when back online'
              )
            : res.targetKind === 'collection' && res.collectionName
              ? L(
                  `Marks · ${res.collectionName} defterine kaydedildi`,
                  `Saved to Marks · ${res.collectionName}`
                )
              : res.warning === 'collection_assign_failed'
                ? L(
                    'Deftere atanamadı; Marks Gelen Kutusu’na kaydedildi',
                    'Could not assign notebook; saved to Marks Inbox'
                  )
                : L('Marks Gelen Kutusu’na kaydedildi', 'Saved to Marks Inbox')
        feedback = { tone: 'ok', text: targetLabel }
        closeTimer = setTimeout(() => closeOverlay(true), 1400)
      } else if (res.reason === 'signed-out') {
        feedback = {
          tone: 'warn',
          text: L(
            'Nitorel oturumu yok. Alıntın duruyor.',
            'Not signed in to Nitorel. Your quote is still here.'
          ),
          retryTarget: 'marks',
          signedOut: true
        }
      } else {
        feedback = {
          tone: 'warn',
          text: L(
            'Marks’a kaydedilemedi. Alıntın duruyor.',
            'Could not save to Marks. Your quote is still here.'
          ),
          retryTarget: 'marks'
        }
      }
    } catch {
      if (state?.token !== current.token) return
      feedback = {
        tone: 'warn',
        text: L(
          'Marks’a kaydedilemedi. Alıntın duruyor.',
          'Could not save to Marks. Your quote is still here.'
        ),
        retryTarget: 'marks'
      }
    } finally {
      busy = null
    }
  }

  const onWindowKeydown = (e: KeyboardEvent) => {
    if (!state) return
    if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      closeOverlay(true)
    }
  }
</script>

<svelte:window onkeydown={onWindowKeydown} />

{#if state}
  {#if state.mode === 'toolbar'}
    <div
      class="sel-toolbar"
      role="toolbar"
      aria-label={L('Seçili metni kaydet', 'Save selected text')}
    >
      {#if feedback}
        <div class="toolbar-status" data-tone={feedback.tone} role="status">
          <span>{feedback.tone === 'ok' ? '✓' : '!'} {feedback.text}</span>
          {#if feedback.signedOut}
            <button type="button" class="tb-inline-btn" onclick={openProfile}>
              {L('Giriş yap', 'Sign in')}
            </button>
          {/if}
          {#if feedback.retryTarget === 'dump'}
            <button type="button" class="tb-inline-btn" onclick={submitDump}>
              {L('Tekrar dene', 'Try again')}
            </button>
          {/if}
        </div>
      {:else}
        <button
          type="button"
          class="tb-copy"
          title={L('Kopyala', 'Copy')}
          aria-label={L('Seçimi kopyala', 'Copy selection')}
          disabled={busy !== null}
          onclick={copySelection}
        >
          <Icon name="copy" size="16px" />
        </button>
        <button type="button" class="tb-dump" disabled={busy !== null} onclick={submitDump}>
          {busy === 'dump' ? L('Gönderiliyor…', 'Sending…') : L('Dump’a gönder', 'Send to Dump')}
        </button>
        <button type="button" class="tb-marks" disabled={busy !== null} onclick={openPreview}>
          {L('Marks’a kaydet →', 'Save to Marks →')}
        </button>
      {/if}
    </div>
  {:else}
    <section
      class="marks-preview"
      role="dialog"
      aria-modal="false"
      aria-label={L('Marks kayıt önizlemesi', 'Marks save preview')}
    >
      <header class="preview-head">
        <span class="preview-kicker">{L('MARKS / KAYIT ÖNİZLEMESİ', 'MARKS / SAVE PREVIEW')}</span>
        <button
          type="button"
          class="preview-close"
          aria-label={L('Kapat', 'Close')}
          onclick={() => closeOverlay(true)}
        >
          ×
        </button>
      </header>

      <h2 class="preview-title">{L('Kaynaklı alıntı', 'Sourced quote')}</h2>

      <blockquote class="preview-quote">
        “{state.quote}”
      </blockquote>

      <p class="preview-source" title={state.url}>
        <span class="source-name">{state.title} ↗</span>
        {#if hostLabel}
          <span class="source-host">{hostLabel}</span>
        {/if}
      </p>

      <div class="preview-field">
        <label class="sr-only" for="marks-target-select"
          >{L('Kayıt hedefi', 'Save destination')}</label
        >
        {#if collectionsStatus === 'ready' && collections.length > 0}
          <select
            id="marks-target-select"
            bind:value={selectedCollectionId}
            disabled={busy !== null}
          >
            <option value="">{L('Hedef: Marks Gelen Kutusu', 'Destination: Marks Inbox')}</option>
            {#each collections as col (col.id)}
              <option value={col.id}
                >{L(`Hedef: Marks · ${col.name}`, `Destination: Marks · ${col.name}`)}</option
              >
            {/each}
          </select>
        {:else}
          <div class="target-readonly">
            {#if collectionsStatus === 'loading'}
              {L(
                'Hedef: Marks defterleri kontrol ediliyor…',
                'Destination: Checking Marks notebooks…'
              )}
            {:else if collectionsStatus === 'signed-out'}
              {L(
                'Hedef: Marks Gelen Kutusu (oturum gerekli)',
                'Destination: Marks Inbox (sign-in required)'
              )}
            {:else}
              {L('Hedef: Marks Gelen Kutusu', 'Destination: Marks Inbox')}
            {/if}
          </div>
        {/if}
      </div>

      <div class="preview-field">
        <label class="sr-only" for="marks-comment-input"
          >{L('İsteğe bağlı yorum', 'Optional comment')}</label
        >
        <input
          id="marks-comment-input"
          bind:this={commentInputEl}
          type="text"
          bind:value={comment}
          disabled={busy !== null}
          placeholder={L(
            'Bir satır yorum ekle… (isteğe bağlı)',
            'Add a one-line comment… (optional)'
          )}
          maxlength="400"
          onkeydown={(e) => {
            if (e.key === 'Enter' && !e.isComposing) {
              e.preventDefault()
              void submitMarks()
            } else if (e.key === 'Escape') {
              e.preventDefault()
              closeOverlay(true)
            }
          }}
        />
      </div>

      {#if feedback}
        <div class="preview-feedback" data-tone={feedback.tone} role="status">
          <span>{feedback.tone === 'ok' ? '✓' : '!'} {feedback.text}</span>
          <div class="feedback-actions">
            {#if feedback.signedOut}
              <button type="button" class="fb-btn" onclick={openProfile}>
                {L('Giriş yap', 'Sign in')}
              </button>
            {/if}
            {#if feedback.retryTarget === 'marks'}
              <button type="button" class="fb-btn" onclick={submitMarks}>
                {L('Tekrar dene', 'Try again')}
              </button>
            {/if}
          </div>
        </div>
      {/if}

      <footer class="preview-foot">
        <button type="button" class="esc-hint" onclick={() => closeOverlay(true)}>
          {L('Esc Kapat', 'Esc Close')}
        </button>
        <button type="button" class="save-btn" disabled={busy !== null} onclick={submitMarks}>
          {busy === 'marks' ? L('Kaydediliyor…', 'Saving…') : L('Marks’a kaydet', 'Save to Marks')}
        </button>
      </footer>
    </section>
  {/if}
{/if}

<style lang="scss">
  .sel-toolbar {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 5px 6px;
    border-radius: 11px;
    background: #2b241d;
    color: #fbf6ec;
    border: 1px solid rgba(251, 246, 236, 0.16);
    box-shadow: 0 8px 20px rgba(27, 23, 18, 0.28);
    font-family: 'Inter', system-ui, sans-serif;
    user-select: none;
  }

  .tb-copy,
  .tb-dump,
  .tb-marks {
    border: none;
    border-radius: 8px;
    padding: 6px 12px;
    font: inherit;
    font-size: 13px;
    font-weight: 600;
    cursor: pointer;
    white-space: nowrap;
    transition:
      background-color 110ms ease,
      transform 110ms ease;

    &:disabled {
      opacity: 0.6;
      cursor: default;
    }

    &:focus-visible {
      outline: 2px solid #f2c48d;
      outline-offset: 1px;
    }
  }

  .tb-copy {
    display: inline-grid;
    place-items: center;
    width: 30px;
    height: 30px;
    padding: 0;
    background: transparent;
    color: #fbf6ec;

    &:not(:disabled):hover {
      background: rgba(251, 246, 236, 0.12);
    }
  }

  .tb-dump {
    background: transparent;
    color: #fbf6ec;

    &:not(:disabled):hover {
      background: rgba(251, 246, 236, 0.12);
    }
  }

  .tb-marks {
    background: #f2e4ce;
    color: #1b1712;

    &:not(:disabled):hover {
      background: #f8edd9;
    }
  }

  .toolbar-status {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 5px 10px;
    font-size: 12.5px;
    font-weight: 600;
    white-space: nowrap;

    &[data-tone='ok'] {
      color: #b7e4b9;
    }

    &[data-tone='warn'] {
      color: #f2c48d;
    }
  }

  .tb-inline-btn {
    border: 1px solid rgba(251, 246, 236, 0.35);
    background: rgba(251, 246, 236, 0.1);
    color: #fbf6ec;
    border-radius: 6px;
    padding: 2px 8px;
    font: inherit;
    font-size: 12px;
    font-weight: 600;
    cursor: pointer;
  }

  /* Marks preview dialog */
  .marks-preview {
    width: 100%;
    padding: 16px 18px 14px;
    border-radius: 14px;
    background: #fbf6ec;
    color: #1b1712;
    border: 1.5px solid #2b241d;
    box-shadow: 0 12px 30px rgba(27, 23, 18, 0.22);
    display: flex;
    flex-direction: column;
    gap: 10px;
    font-family: 'Inter', system-ui, sans-serif;
    box-sizing: border-box;
  }

  .preview-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }

  .preview-kicker {
    font-size: 11px;
    font-weight: 700;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: #7c5c36;
  }

  .preview-close {
    width: 24px;
    height: 24px;
    border: none;
    border-radius: 6px;
    background: transparent;
    color: #484138;
    font-size: 18px;
    line-height: 1;
    cursor: pointer;

    &:hover {
      background: rgba(27, 23, 18, 0.08);
      color: #1b1712;
    }
  }

  .preview-title {
    margin: -4px 0 0;
    font-family: 'Fraunces', 'Gambarino', Georgia, serif;
    font-size: 21px;
    font-weight: 700;
    line-height: 1.15;
    color: #1b1712;
  }

  .preview-quote {
    margin: 0;
    padding: 10px 12px;
    border-radius: 10px;
    border: 1px solid rgba(27, 23, 18, 0.14);
    border-left: 3px solid #b07d44;
    background: #fffdf8;
    font-size: 13.5px;
    line-height: 1.45;
    color: #1b1712;
    max-height: 82px;
    overflow-y: auto;
  }

  .preview-source {
    margin: 0;
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 8px;
    font-size: 12.5px;
  }

  .source-name {
    font-weight: 700;
    color: #5c3f1f;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .source-host {
    color: #6d655b;
    font-size: 11.5px;
    flex-shrink: 0;
  }

  .preview-field {
    display: flex;
    flex-direction: column;

    select,
    input {
      width: 100%;
      box-sizing: border-box;
      padding: 8px 10px;
      border-radius: 9px;
      border: 1px solid rgba(27, 23, 18, 0.22);
      background: #fffdf8;
      color: #1b1712;
      font: inherit;
      font-size: 13px;
      outline: none;

      &:focus {
        border-color: #1b1712;
      }
    }
  }

  .target-readonly {
    padding: 8px 10px;
    border-radius: 9px;
    border: 1px solid rgba(27, 23, 18, 0.16);
    background: #f5eee0;
    color: #484138;
    font-size: 12.5px;
    font-weight: 600;
  }

  .preview-feedback {
    padding: 7px 10px;
    border-radius: 8px;
    font-size: 12px;
    font-weight: 600;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    flex-wrap: wrap;

    &[data-tone='ok'] {
      background: #e9f4e9;
      color: #265028;
    }

    &[data-tone='warn'] {
      background: #fae8d4;
      color: #7d3e14;
    }
  }

  .feedback-actions {
    display: flex;
    gap: 6px;
  }

  .fb-btn {
    border: 1px solid currentColor;
    background: transparent;
    color: inherit;
    border-radius: 6px;
    padding: 2px 8px;
    font: inherit;
    font-size: 11.5px;
    font-weight: 700;
    cursor: pointer;
  }

  .preview-foot {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    padding-top: 2px;
  }

  .esc-hint {
    border: none;
    background: none;
    padding: 4px 2px;
    font: inherit;
    font-size: 12.5px;
    color: #6d655b;
    cursor: pointer;

    &:hover {
      color: #1b1712;
    }
  }

  .save-btn {
    padding: 8px 16px;
    border-radius: 9px;
    border: 1px solid #2b241d;
    background: #2b241d;
    color: #fbf6ec;
    font: inherit;
    font-size: 13px;
    font-weight: 600;
    cursor: pointer;

    &:not(:disabled):hover {
      background: #1b1712;
    }

    &:disabled {
      opacity: 0.55;
      cursor: default;
    }
  }

  .sr-only {
    position: absolute;
    width: 1px;
    height: 1px;
    padding: 0;
    margin: -1px;
    overflow: hidden;
    clip: rect(0, 0, 0, 0);
    border: 0;
  }
</style>
