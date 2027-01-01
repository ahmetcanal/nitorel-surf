<svelte:options runes={true} />

<script lang="ts">
  import { onMount, tick } from 'svelte'
  import { fromStore } from 'svelte/store'
  import { useConfig } from '@deta/services'
  import { useTabs } from '@deta/services/tabs'
  import { appLanguage, pickLang } from '@deta/utils/i18n'

  const langState = fromStore(appLanguage)
  const L = (tr: string, en: string) => pickLang(tr, en, langState.current)

  const config = useConfig()
  const settingsState = fromStore(config.settings)
  const tabsService = useTabs()

  type CustomChatApi = {
    aiCustomExtractContext?: (
      sourceId: string,
      kind: 'page' | 'selection'
    ) => Promise<{
      ok: boolean
      kind?: 'page' | 'selection'
      text?: string
      title?: string
      truncated?: boolean
      sourceLength?: number
      message?: string
    }>
    aiCustomChat?: (input: {
      messages: Array<{ role: 'user' | 'assistant'; content: string }>
      context?: { kind: 'page' | 'selection'; text: string; title?: string } | null
    }) => Promise<{ ok: boolean; answer?: string; model?: string; error?: string }>
    openSettings?: (tab?: string) => Promise<void> | void
  }

  const getApi = (): CustomChatApi | undefined => (window as unknown as { api?: CustomChatApi }).api

  type ChatEntry = { id: string; role: 'user' | 'assistant'; content: string; model?: string }
  type AttachedContext = {
    kind: 'page' | 'selection'
    text: string
    title: string
    truncated: boolean
    sourceLength: number
  }

  let messages = $state<ChatEntry[]>([])
  let input = $state('')
  let sending = $state(false)
  let errorMsg = $state('')
  let attached = $state<AttachedContext | null>(null)
  let attaching = $state(false)
  let listEl = $state<HTMLDivElement | null>(null)
  let activeRequestGen = 0

  const baseUrl = $derived((settingsState.current?.ai_openai_base_url || '').trim())
  const modelName = $derived((settingsState.current?.ai_openai_model || '').trim())
  const isConfigured = $derived(Boolean(baseUrl && modelName))

  const hostBadge = $derived.by(() => {
    if (!baseUrl) return ''
    try {
      const u = new URL(baseUrl)
      return u.host
    } catch {
      return baseUrl
    }
  })

  async function scrollToBottom() {
    await tick()
    if (listEl) listEl.scrollTop = listEl.scrollHeight
  }

  export async function attachContext(kind: 'page' | 'selection') {
    if (attaching) return
    const sourceId = tabsService.activeTabValue?.view?.id
    if (!sourceId) {
      errorMsg = L('Önce okunacak bir web sekmesi aç.', 'Open a web tab to read first.')
      return
    }
    attaching = true
    errorMsg = ''
    try {
      const res = await getApi()?.aiCustomExtractContext?.(sourceId, kind)
      if (!res) {
        errorMsg = L('Bağlam alınamadı.', 'Could not attach context.')
        return
      }
      if (!res.ok) {
        errorMsg = res.message || L('Bağlam alınamadı.', 'Could not attach context.')
        return
      }
      attached = {
        kind: res.kind ?? kind,
        text: res.text ?? '',
        title: res.title ?? '',
        truncated: Boolean(res.truncated),
        sourceLength: res.sourceLength ?? res.text?.length ?? 0
      }
    } catch {
      errorMsg = L('Bağlam alınamadı.', 'Could not attach context.')
    } finally {
      attaching = false
    }
  }

  async function sendMessage(preset?: string) {
    const text = (preset ?? input).trim()
    if (!text || sending || !isConfigured) return
    errorMsg = ''
    const userEntry: ChatEntry = {
      id: `u-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      role: 'user',
      content: text
    }
    const nextHistory = [...messages, userEntry]
    messages = nextHistory
    if (!preset) input = ''
    const contextToSend = attached
    sending = true
    const myGen = ++activeRequestGen
    await scrollToBottom()

    try {
      const res = await getApi()?.aiCustomChat?.({
        messages: nextHistory.slice(-12).map((m) => ({ role: m.role, content: m.content })),
        context: contextToSend
          ? {
              kind: contextToSend.kind,
              text: contextToSend.text,
              title: contextToSend.title
            }
          : null
      })
      if (myGen !== activeRequestGen) return
      if (!res) {
        errorMsg = L('Yanıt alınamadı.', 'Could not get a response.')
        return
      }
      if (!res.ok) {
        errorMsg = res.error || L('Yanıt alınamadı.', 'Could not get a response.')
        return
      }
      if (attached === contextToSend) attached = null
      messages = [
        ...messages,
        {
          id: `a-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          role: 'assistant',
          content: res.answer ?? '',
          model: res.model
        }
      ]
      await scrollToBottom()
    } catch {
      if (myGen === activeRequestGen) {
        errorMsg = L('Sunucuya bağlanılamadı.', 'Could not reach the server.')
      }
    } finally {
      if (myGen === activeRequestGen) {
        sending = false
      }
    }
  }

  function cancelPending() {
    activeRequestGen++
    sending = false
  }

  function clearChat() {
    cancelPending()
    messages = []
    attached = null
    errorMsg = ''
  }

  function openAiSettings() {
    void getApi()?.openSettings?.('general')
  }

  onMount(() => {
    void scrollToBottom()
  })
</script>

<div class="custom-chat" data-openai-compatible-chat>
  <div class="chat-status-bar">
    <div class="chat-endpoint">
      <span class="status-dot" class:ready={isConfigured} aria-hidden="true"></span>
      {#if isConfigured}
        <strong>{modelName}</strong>
        <span class="endpoint-host">{hostBadge}</span>
      {:else}
        <strong>{L('Sunucu ayarlanmadı', 'Server not configured')}</strong>
      {/if}
    </div>
    <div class="chat-bar-actions">
      {#if messages.length > 0}
        <button type="button" class="mini-btn" onclick={clearChat}>
          {L('Yeni sohbet', 'New chat')}
        </button>
      {/if}
      <button type="button" class="mini-btn" onclick={openAiSettings}>
        {L('Ayarlar', 'Settings')}
      </button>
    </div>
  </div>

  <div class="chat-messages" bind:this={listEl}>
    {#if !isConfigured}
      <div class="setup-empty">
        <h3>
          {L('Kendi OpenAI uyumlu sunucunu bağla', 'Connect your own OpenAI-compatible server')}
        </h3>
        <p>
          {L(
            'Ollama, LM Studio, llama.cpp, vLLM, OpenRouter veya OpenAI uyumlu herhangi bir sunucuyu bağlayabilirsin. İstekler doğrudan cihazından gider; verilerin başka yere aktarılmaz.',
            'Connect Ollama, LM Studio, llama.cpp, vLLM, OpenRouter, or any OpenAI-compatible server. Requests go directly from your device with zero middleman.'
          )}
        </p>
        <button type="button" class="primary-btn" onclick={openAiSettings}>
          {L('Ayarlar → Genel → Yapay Zekâ’yı Aç', 'Open Settings → General → AI')}
        </button>
      </div>
    {:else if messages.length === 0}
      <div class="welcome-empty">
        <p class="welcome-title">
          {L('Özel sunucunla sohbete hazırsın.', 'Ready to chat with your custom server.')}
        </p>
        <p class="welcome-sub">
          {L(
            'Yukarıdaki “Açık sekmeyi oku” veya “Seçili metin” düğmeleriyle sayfa bağlamını ekleyip sorabilirsin.',
            'Use “Read active tab” or “Selected text” above to attach page context before asking.'
          )}
        </p>
        <div class="quick-prompts">
          <button
            type="button"
            class="prompt-chip"
            onclick={() =>
              void sendMessage(
                L('Bu sayfayı 5 kısa maddede özetle.', 'Summarize this page in 5 concise bullets.')
              )}
          >
            {L('Bu sayfayı özetle', 'Summarize this page')}
          </button>
          <button
            type="button"
            class="prompt-chip"
            onclick={() =>
              void sendMessage(
                L(
                  'Önemli kavramları ve teknik terimleri açıkla.',
                  'Explain the key concepts and technical terms.'
                )
              )}
          >
            {L('Kavramları açıkla', 'Explain key concepts')}
          </button>
        </div>
      </div>
    {:else}
      {#each messages as msg (msg.id)}
        <article
          class="msg"
          class:user={msg.role === 'user'}
          class:assistant={msg.role === 'assistant'}
        >
          <span class="msg-role">
            {msg.role === 'user' ? L('Sen', 'You') : msg.model || modelName}
          </span>
          <div class="msg-body">{msg.content}</div>
        </article>
      {/each}
      {#if sending}
        <article class="msg assistant thinking">
          <span class="msg-role">{modelName}</span>
          <div class="msg-body">{L('Yanıt oluşturuluyor…', 'Generating response…')}</div>
        </article>
      {/if}
    {/if}
  </div>

  {#if attached}
    <div class="attached-box">
      <div class="attached-head">
        <span>
          {attached.kind === 'selection'
            ? L('Seçili metin eklendi', 'Selected text attached')
            : L('Açık sayfa eklendi', 'Active page attached')}
          · {attached.text.length.toLocaleString(langState.current)}
          {L('karakter', 'chars')}
          {#if attached.truncated}
            · {L('kısaltıldı', 'truncated')}
          {/if}
        </span>
        <button type="button" class="mini-btn" onclick={() => (attached = null)}>
          {L('Kaldır', 'Remove')}
        </button>
      </div>
      <p class="attached-preview">
        {attached.text.slice(0, 220)}{attached.text.length > 220 ? '…' : ''}
      </p>
    </div>
  {/if}

  {#if errorMsg}
    <p class="chat-error" role="alert">{errorMsg}</p>
  {/if}

  <form
    class="chat-composer"
    onsubmit={(e) => {
      e.preventDefault()
      void sendMessage()
    }}
  >
    <textarea
      bind:value={input}
      rows="2"
      disabled={!isConfigured}
      placeholder={isConfigured
        ? L('Mesajını yaz… (Enter ile gönder)', 'Write a message… (Enter to send)')
        : L(
            'Önce Ayarlar’dan sunucu adresi ve model belirle',
            'Configure server URL and model in Settings first'
          )}
      onkeydown={(e) => {
        if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
          e.preventDefault()
          void sendMessage()
        }
      }}
    ></textarea>
    <div class="composer-actions">
      {#if sending}
        <button type="button" class="mini-btn danger" onclick={cancelPending}>
          {L('Durdur', 'Stop')}
        </button>
      {:else}
        <button type="submit" class="primary-btn" disabled={!isConfigured || !input.trim()}>
          {L('Gönder', 'Send')}
        </button>
      {/if}
    </div>
  </form>
</div>

<style lang="scss">
  .custom-chat {
    display: flex;
    flex-direction: column;
    height: 100%;
    min-height: 0;
    background: var(--nt-paper, #fbf6ec);
    color: var(--nt-ink, #1b1712);
    font-size: 13px;
  }

  .chat-status-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 8px 12px;
    border-bottom: 1px solid color-mix(in srgb, currentColor 12%, transparent);
    background: var(--nt-paper-2, #efe4cf);
  }

  .chat-endpoint {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;

    strong {
      font-size: 12px;
      font-weight: 700;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
  }

  .endpoint-host {
    font-size: 11px;
    opacity: 0.65;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .status-dot {
    width: 8px;
    height: 8px;
    border-radius: 999px;
    background: #d97706;
    flex-shrink: 0;

    &.ready {
      background: #16a34a;
    }
  }

  .chat-bar-actions {
    display: inline-flex;
    gap: 5px;
    flex-shrink: 0;
  }

  .chat-messages {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    padding: 14px 12px;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .setup-empty,
  .welcome-empty {
    margin: auto 0;
    padding: 16px;
    border-radius: 14px;
    border: 1px solid color-mix(in srgb, currentColor 14%, transparent);
    background: var(--nt-card, #fff);
    display: flex;
    flex-direction: column;
    gap: 8px;

    h3,
    p {
      margin: 0;
    }

    h3 {
      font-size: 14px;
      font-weight: 700;
    }

    p {
      font-size: 12.5px;
      line-height: 1.5;
      opacity: 0.8;
    }
  }

  .welcome-title {
    font-weight: 700;
    opacity: 1 !important;
  }

  .quick-prompts {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    padding-top: 4px;
  }

  .prompt-chip {
    padding: 5px 10px;
    border-radius: 999px;
    border: 1px solid color-mix(in srgb, currentColor 18%, transparent);
    background: transparent;
    color: inherit;
    font: inherit;
    font-size: 11.8px;
    cursor: pointer;

    &:hover {
      border-color: var(--accent, #c9853e);
    }
  }

  .msg {
    display: flex;
    flex-direction: column;
    gap: 4px;
    padding: 10px 12px;
    border-radius: 12px;
    border: 1px solid color-mix(in srgb, currentColor 12%, transparent);
    background: var(--nt-card, #fff);

    &.user {
      align-self: flex-end;
      max-width: 90%;
      background: color-mix(in srgb, var(--accent, #c9853e) 14%, var(--nt-card, #fff));
    }

    &.thinking {
      opacity: 0.72;
    }
  }

  .msg-role {
    font-size: 10.5px;
    font-weight: 700;
    letter-spacing: 0.03em;
    opacity: 0.65;
  }

  .msg-body {
    white-space: pre-wrap;
    word-break: break-word;
    line-height: 1.52;
    user-select: text;
  }

  .attached-box {
    margin: 0 10px 6px;
    padding: 8px 10px;
    border-radius: 10px;
    border: 1px solid color-mix(in srgb, var(--accent, #c9853e) 40%, transparent);
    background: color-mix(in srgb, var(--accent, #c9853e) 12%, var(--nt-card, #fff));
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .attached-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    font-size: 11.5px;
    font-weight: 600;
  }

  .attached-preview {
    margin: 0;
    font-size: 11px;
    opacity: 0.76;
    line-height: 1.4;
  }

  .chat-error {
    margin: 0 12px 6px;
    font-size: 12px;
    color: light-dark(#b42318, #fca5a5);
  }

  .chat-composer {
    padding: 10px 12px;
    border-top: 1px solid color-mix(in srgb, currentColor 12%, transparent);
    background: var(--nt-paper-2, #efe4cf);
    display: flex;
    flex-direction: column;
    gap: 8px;

    textarea {
      width: 100%;
      resize: none;
      padding: 8px 10px;
      border-radius: 10px;
      border: 1px solid color-mix(in srgb, currentColor 20%, transparent);
      background: var(--nt-card, #fff);
      color: inherit;
      font: inherit;
      font-size: 12.8px;
      line-height: 1.45;
      outline: none;

      &:focus {
        border-color: var(--accent, #c9853e);
      }
    }
  }

  .composer-actions {
    display: flex;
    justify-content: flex-end;
    gap: 6px;
  }

  .mini-btn,
  .primary-btn {
    border-radius: 8px;
    font: inherit;
    font-size: 11.8px;
    font-weight: 650;
    cursor: pointer;
    padding: 5px 10px;
  }

  .mini-btn {
    border: 1px solid color-mix(in srgb, currentColor 20%, transparent);
    background: transparent;
    color: inherit;

    &:hover {
      border-color: var(--accent, #c9853e);
    }

    &.danger {
      color: light-dark(#b42318, #fca5a5);
      border-color: currentColor;
    }
  }

  .primary-btn {
    border: 1.4px solid #1b1712;
    background: var(--nt-peach, #f2c48d);
    color: #1b1712;
    padding: 6px 13px;

    &:disabled {
      opacity: 0.5;
      cursor: default;
    }
  }
</style>
