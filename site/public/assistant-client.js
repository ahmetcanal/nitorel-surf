(() => {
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
  function add(role, text) {
    const message = document.createElement('article')
    message.className = 'message ' + (role === 'user' ? 'user' : 'assistant-message')
    const label = document.createElement('span')
    label.className = 'message-label'
    label.textContent = role === 'user' ? 'Sen' : 'Surf'
    const content = document.createElement('div')
    content.className = 'message-text'
    content.textContent = text
    message.append(label, content)
    messages.append(message)
    conversation.scrollTop = conversation.scrollHeight
    update()
    return message
  }
  async function check() {
    checking = true
    update()
    try {
      const res = await fetch('/api/surf-assistant', { credentials: 'omit', cache: 'no-store' })
      available = res.ok && (await res.json()).available === true
      status.textContent = available ? 'Hazır' : 'Hizmet henüz açık değil'
    } catch {
      available = false
      status.textContent = 'Bağlantı yok'
    } finally {
      checking = false
      update()
    }
  }
  function setTheme(theme) {
    document.documentElement.dataset.theme = theme
    $('theme').setAttribute('aria-label', theme === 'dark' ? 'Açık temaya geç' : 'Koyu temaya geç')
    try { localStorage.setItem('surf-assistant-theme', theme) } catch { /* optional preference */ }
  }
  let theme
  try { theme = localStorage.getItem('surf-assistant-theme') } catch { /* optional preference */ }
  if (theme === 'dark' || theme === 'light') setTheme(theme)
  $('theme').onclick = () => {
    const selected = document.documentElement.dataset.theme
    const dark = selected ? selected === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches
    setTheme(dark ? 'light' : 'dark')
  }

  async function ask() {
    const text = question.value.trim()
    if (!available || current || !text || checking) return
    if (!consent) {
      if (!confirm('Surf, yalnızca yazdığın mesajları ve bu sohbetin son yanıtlarını Google Gemma 4 ücretsiz API hizmetine iletir. Google bu içerikleri ürün geliştirmede kullanabilir. Kişisel bilgi paylaşma. Devam edilsin mi?')) return
      consent = true
    }
    const request = new AbortController()
    current = request
    setMascotState('thinking')
    showNotice()
    const user = add('user', text)
    question.value = ''
    status.textContent = 'Düşünüyor…'
    update()
    try {
      const response = await fetch('/api/surf-assistant', {
        method: 'POST', credentials: 'omit', cache: 'no-store',
        signal: request.signal,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ messages: [...history.slice(-4), { role: 'user', text }] })
      })
      const result = await response.json()
      if (current !== request) return
      if (!response.ok || typeof result.answer !== 'string') {
        throw new Error(response.status === 429 ? 'Ücretsiz kota doldu veya istek sınırına ulaşıldı. Daha sonra tekrar dene.' :
          response.status === 503 ? 'Gemma 4 şu anda kullanılamıyor. Daha sonra tekrar dene.' : 'Yanıt alınamadı. Sorunu yeniden gönderebilirsin.')
      }
      history.push({ role: 'user', text }, { role: 'model', text: result.answer })
      history = history.slice(-4)
      add('model', result.answer)
      setMascotState('done')
      status.textContent = 'Hazır'
    } catch (error) {
      if (current !== request) return
      user.remove()
      setMascotState('idle')
      question.value = text
      status.textContent = 'Hazır'
      showNotice(error.name === 'AbortError' ? 'İstek durduruldu.' : error.message || 'Yanıt alınamadı.')
    } finally {
      if (current === request) {
        current = null
        update()
      }
    }
  }
  $('composer').onsubmit = (event) => { event.preventDefault(); void ask() }
  question.oninput = update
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
      update()
      question.focus()
    }
  })
  setMascotState('idle')
  update()
  void check()
})()
