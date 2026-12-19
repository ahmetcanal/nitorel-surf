(() => {
  'use strict'
  if (location.hostname !== 'nitorel.surf' || location.pathname !== '/') return
  const id = 'G-45441ZXE0Z'
  const key = 'surf-analytics-consent-v1'
  const disable = 'ga-disable-' + id
  const dialog = document.getElementById('surf-analytics-preferences')
  const open = document.getElementById('surf-analytics-open')
  if (!dialog || !open || typeof dialog.showModal !== 'function') return
  let loaded = false
  let choice
  try { choice = localStorage.getItem(key) } catch {}
  window[disable] = choice !== 'accept'
  function start() {
    window[disable] = false
    if (loaded) return
    loaded = true
    const allowedCampaignKeys = ['utm_source', 'utm_medium', 'utm_campaign']
    const campaigns = new URL(location.origin + '/')
    const incoming = new URL(location.href)
    // Accept short conventional campaign slugs only; never forward arbitrary parameters.
    for (const name of allowedCampaignKeys) {
      const value = incoming.searchParams.get(name)
      if (value && /^[a-z0-9_-]{1,48}$/i.test(value)) campaigns.searchParams.set(name, value)
    }
    let referrer = ''
    try { referrer = new URL(document.referrer).origin } catch {}
    window.dataLayer = window.dataLayer || []
    function gtag() { window.dataLayer.push(arguments) }
    gtag('consent', 'default', {
      analytics_storage: 'granted',
      ad_storage: 'denied',
      ad_user_data: 'denied',
      ad_personalization: 'denied'
    })
    gtag('js', new Date())
    gtag('config', id, {
      allow_google_signals: false,
      allow_ad_personalization_signals: false,
      page_location: campaigns.href,
      page_referrer: referrer
    })
    const script = document.createElement('script')
    script.async = true
    script.referrerPolicy = 'no-referrer'
    script.src = 'https://www.googletagmanager.com/gtag/js?id=' + id
    document.head.append(script)
  }
  function show() {
    if (dialog.open) return
    dialog.returnValue = ''
    dialog.showModal()
    document.getElementById('surf-analytics-reject')?.focus()
  }
  open.addEventListener('click', event => { event.preventDefault(); show() })
  window.addEventListener('hashchange', () => {
    if (location.hash === '#surf-analytics-preferences') show()
  })
  window.addEventListener('storage', event => {
    if (event.key !== key && event.key !== null) return
    window[disable] = event.newValue !== 'accept'
  })
  dialog.addEventListener('close', () => {
    const value = dialog.returnValue
    if (value !== 'accept' && value !== 'reject') return
    try { localStorage.setItem(key, value) } catch {}
    if (value === 'accept') start()
    else {
      window[disable] = true
      for (const cookie of document.cookie.split(';')) {
        const name = cookie.trim().split('=')[0]
        if (!/^_ga(?:_[A-Z0-9]+)?$/.test(name)) continue
        document.cookie = name + '=; Max-Age=0; Path=/; Secure'
        document.cookie = name + '=; Max-Age=0; Path=/; Domain=nitorel.surf; Secure'
      }
    }
  })
  if (choice === 'accept') start()
  if (location.hash === '#surf-analytics-preferences' || !['accept', 'reject'].includes(choice)) show()
})()
