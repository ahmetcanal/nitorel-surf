;(() => {
  const $ = (id) => document.getElementById(id)
  const question = $('question')
  const send = $('send')
  const stop = $('stop')
  const messages = $('messages')
  const conversation = $('conversation')
  const status = $('status')
  const notice = $('notice')
  const mascot = $('surf-mascot')
  const mascotHome = $('mascot-home')
  const mascotDock = $('mascot-dock')
  const brandLogo = $('brand-logo')
  let mascotTimer
  function setMascotState(state) {
    clearTimeout(mascotTimer)
    document.documentElement.dataset.mascotState = state
    if (state === 'done') {
      mascotTimer = setTimeout(() => setMascotState('idle'), 800)
    }
  }
  let history = []
  let current = null
  let consent = false
  let available = false
  let checking = false
  let checkGeneration = 0
  let attached = null
  let contextBypass = ''
  const contextPrompt = $('context-prompt')
  const dialog = $('consent-dialog')
  const attachment = $('attachment')
  // Only explicit page/selection references trigger a local prompt; no page read or API call is automatic.
  function asksForPage(text) {
    const value = text.toLocaleLowerCase('tr-TR')
    return /(?:makaleyi|bu makale|sayfayı|bu sayfa|açık sekme|seçili metin|seçtiğim metin|bu yazı|yukarıdaki metin|this (?:page|article|tab)|selected text|current (?:page|tab))/.test(
      value
    )
  }
  function updateAttachment() {
    attachment.hidden = !attached
    $('attachment-label').textContent = attached
      ? (attached.kind === 'page' ? 'Aktif sayfa' : 'Seçili metin') +
        ' · ' +
        attached.text.length +
        ' karakter' +
        (attached.truncated ? ' · kısaltıldı' : '')
      : ''
    const note = $('attachment-note')
    note.hidden = !attached?.truncated
    note.textContent = attached?.truncated
      ? attached.sourceLength
        ? 'Sayfa ' +
          attached.sourceLength.toLocaleString('tr-TR') +
          ' karakter; yalnızca ilk ' +
          attached.text.length.toLocaleString('tr-TR') +
          ' karakter eklendi. Sayfanın sonu bağlamda yok.'
        : 'Metin 12.000 karakter sınırında kısaltıldı. Sayfanın sonu bağlamda yok.'
      : ''
    $('attachment-text').textContent = attached?.text ?? ''
    $('context-label').textContent = attached ? 'Bağlam eklendi' : 'Yalnızca sohbet'
  }
  document.addEventListener('surf-assistant-context', (event) => {
    if (current || dialog.open) return
    try {
      const data = JSON.parse(event.detail)
      if (
        !['page', 'selection'].includes(data.kind) ||
        typeof data.text !== 'string' ||
        !data.text.trim() ||
        data.text.length > 12000
      )
        return
      const truncated = data.truncated === true
      const sourceLength =
        truncated && Number.isInteger(data.sourceLength) && data.sourceLength > data.text.length
          ? data.sourceLength
          : null
      attached = { kind: data.kind, text: data.text, truncated, sourceLength }
      contextBypass = ''
      contextPrompt.hidden = true
      attachment.open = true
      updateAttachment()
      question.focus()
    } catch {
      /* ignore malformed local event */
    }
  })
  $('attachment-remove').onclick = () => {
    attached = null
    updateAttachment()
  }
  $('context-skip').onclick = () => {
    contextBypass = question.value.trim()
    contextPrompt.hidden = true
    void ask()
  }
  $('consent-cancel').onclick = () => {
    dialog.close()
    question.focus()
  }
  $('consent-accept').onclick = () => {
    consent = true
    dialog.close()
    void ask()
  }

  function update() {
    send.disabled = !available || checking || !question.value.trim() || !!current
    send.hidden = !!current
    stop.hidden = !current
    const inChat = messages.childElementCount > 0
    const destination = inChat ? mascotDock : mascotHome
    if (mascot && mascot.parentElement !== destination) destination.append(mascot)
    mascotDock.hidden = !inChat
    brandLogo.hidden = inChat
    $('welcome').hidden = inChat
  }
  function showNotice(text = '') {
    notice.textContent = text
    notice.hidden = !text
  }
  // Deliberately supported subset: create text nodes/elements only, never HTML or links.
  function inline(parent, text) {
    const tokens = text.split(/(\*\*[^*\n]+\*\*|`[^`\n]+`)/g)
    for (const token of tokens) {
      const bold = token.startsWith('**') && token.endsWith('**') && token.length > 4
      const code = token.startsWith('`') && token.endsWith('`') && token.length > 2
      if (bold || code) {
        const el = document.createElement(bold ? 'strong' : 'code')
        el.textContent = bold ? token.slice(2, -2) : token.slice(1, -1)
        parent.append(el)
      } else if (token) parent.append(document.createTextNode(token))
    }
  }
  function renderMarkdown(parent, text) {
    let list = null
    let listTag = ''
    let code = null
    for (const line of text.split('\n')) {
      if (/^```/.test(line)) {
        if (code) code = null
        else {
          list = null
          const pre = document.createElement('pre')
          code = document.createElement('code')
          pre.append(code)
          parent.append(pre)
        }
        continue
      }
      if (code) {
        code.textContent += line + '\n'
        continue
      }
      const item = line.match(/^\s*(?:([-*+])|(\d+)\.)\s+(.+)$/)
      if (item) {
        const tag = item[2] ? 'ol' : 'ul'
        if (!list || tag !== listTag) {
          list = document.createElement(tag)
          listTag = tag
          parent.append(list)
        }
        const li = document.createElement('li')
        inline(li, item[3])
        list.append(li)
        continue
      }
      list = null
      if (!line.trim()) continue
      const heading = line.match(/^#{1,6}\s+(.+)$/)
      const block = document.createElement(heading ? 'h3' : 'p')
      inline(block, heading ? heading[1] : line)
      parent.append(block)
    }
  }
  function add(role, text) {
    const message = document.createElement('article')
    message.className = 'message ' + (role === 'user' ? 'user' : 'assistant-message')
    const label = document.createElement('span')
    label.className = 'message-label'
    label.textContent = role === 'user' ? 'Sen' : 'Surf'
    const content = document.createElement('div')
    content.className = 'message-text'
    if (role === 'model') renderMarkdown(content, text)
    else content.textContent = text
    message.append(label, content)
    messages.append(message)
    conversation.scrollTop = conversation.scrollHeight
    update()
    return message
  }
  async function check() {
    const generation = ++checkGeneration
    checking = true
    update()
    try {
      const res = await fetch('/api/surf-assistant', { credentials: 'omit', cache: 'no-store' })
      const ready = res.ok && (await res.json()).available === true
      if (generation !== checkGeneration) return
      available = ready
      status.textContent = available ? 'Hazır' : 'Hizmet henüz açık değil'
    } catch {
      if (generation !== checkGeneration) return
      available = false
      status.textContent = 'Bağlantı yok'
    } finally {
      if (generation === checkGeneration) {
        checking = false
        update()
      }
    }
  }
  function setTheme(theme) {
    document.documentElement.dataset.theme = theme
    $('theme').setAttribute('aria-label', theme === 'dark' ? 'Açık temaya geç' : 'Koyu temaya geç')
    try {
      localStorage.setItem('surf-assistant-theme', theme)
    } catch {
      /* optional preference */
    }
  }
  let theme
  try {
    theme = localStorage.getItem('surf-assistant-theme')
  } catch {
    /* optional preference */
  }
  if (theme === 'dark' || theme === 'light') setTheme(theme)
  $('theme').onclick = () => {
    const selected = document.documentElement.dataset.theme
    const dark = selected ? selected === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches
    setTheme(dark ? 'light' : 'dark')
  }

  async function ask() {
    const text = question.value.trim()
    if (!available || current || !text || checking) return
    if (!attached && asksForPage(text) && contextBypass !== text) {
      contextPrompt.hidden = false
      return
    }
    contextPrompt.hidden = true
    if (!consent) {
      if (!dialog.open) dialog.showModal()
      return
    }
    const context = attached
    const request = new AbortController()
    current = request
    setMascotState('thinking')
    showNotice()
    const user = add('user', text)
    question.value = ''
    contextBypass = ''
    status.textContent = 'Düşünüyor…'
    update()
    try {
      const response = await fetch('/api/surf-assistant', {
        method: 'POST',
        credentials: 'omit',
        cache: 'no-store',
        signal: request.signal,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messages: [...history.slice(-4), { role: 'user', text }],
          // The server accepts only kind and text; truncation info stays in the local preview.
          ...(context ? { context: { kind: context.kind, text: context.text } } : {})
        })
      })
      const result = await response.json()
      if (current !== request) return
      if (!response.ok || typeof result.answer !== 'string') {
        throw new Error(
          response.status === 429
            ? 'İstek sınırına ulaşıldı. Daha sonra tekrar dene.'
            : response.status === 503
              ? 'Asistan şu anda kullanılamıyor. Daha sonra tekrar dene.'
              : 'Yanıt alınamadı. Sorunu yeniden gönderebilirsin.'
        )
      }
      history.push({ role: 'user', text }, { role: 'model', text: result.answer })
      history = history.slice(-4)
      if (attached === context) {
        attached = null
        updateAttachment()
      }
      add('model', result.answer)
      setMascotState('done')
      status.textContent = 'Hazır'
    } catch (error) {
      if (current !== request) return
      user.remove()
      setMascotState('idle')
      if (!question.value) question.value = text
      status.textContent = 'Hazır'
      showNotice(
        error.name === 'AbortError' ? 'İstek durduruldu.' : error.message || 'Yanıt alınamadı.'
      )
    } finally {
      if (current === request) {
        current = null
        update()
      }
    }
  }
  $('composer').onsubmit = (event) => {
    event.preventDefault()
    void ask()
  }
  question.oninput = () => {
    contextBypass = ''
    contextPrompt.hidden = true
    update()
  }
  question.onkeydown = (event) => {
    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
      event.preventDefault()
      void ask()
    }
  }
  stop.onclick = () => current?.abort()
  $('reset').onclick = () => {
    if (current) current.abort()
    current = null
    setMascotState('idle')
    history = []
    contextBypass = ''
    contextPrompt.hidden = true
    attached = null
    updateAttachment()
    messages.replaceChildren()
    question.value = ''
    showNotice()
    status.textContent = available ? 'Hazır' : 'Hizmet henüz açık değil'
    update()
    void check()
    question.focus()
  }
  document.querySelectorAll('[data-prompt]').forEach((button) => {
    button.onclick = () => {
      question.value = button.dataset.prompt
      contextBypass = ''
      contextPrompt.hidden = true
      update()
      question.focus()
    }
  })
  setMascotState('idle')
  updateAttachment()
  update()
  void check()
})()
