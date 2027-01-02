import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'

const read = (p) => readFileSync(new URL('../public/' + p, import.meta.url), 'utf8')
const readRoot = (p) => readFileSync(new URL('../../' + p, import.meta.url), 'utf8')

const html = read('index.html')
const llms = read('llms.txt')
const llmsFull = read('llms-full.txt')
const versionJson = JSON.parse(read('version.json'))
const readme = readRoot('README.md')

const ldMatch = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)
const ldGraph = ldMatch ? JSON.parse(ldMatch[1])['@graph'] : []
const softwareApp = ldGraph.find((x) => x['@type'] === 'SoftwareApplication')
const faqPage = ldGraph.find((x) => x['@type'] === 'FAQPage')

test('structured data and local section anchors', () => {
  assert.ok(ldMatch)
  assert.ok(softwareApp)
  for (const id of ['kenar', 'bulut', 'araclar']) {
    assert.equal((html.match(new RegExp('id="' + id + '"', 'g')) || []).length, 1)
  }
  for (const id of ['kenar', 'bulut']) assert.ok(html.includes('href="#' + id + '"'))
})

test('sidebar example supports selection and arrow keys', () => {
  const script = html.match(
    /<script>\s*(\(\(\) => \{\s*const tabs = \[\.\.\.document\.querySelectorAll\('\.guide-tabs[\s\S]*?)<\/script>/
  )
  assert.ok(script)
  const tabs = Array.from({ length: 3 }, (_, i) => ({
    id: 'guide-' + i,
    attrs: {},
    events: {},
    focus() {
      this.focused = true
    },
    setAttribute(k, v) {
      this.attrs[k] = v
    },
    addEventListener(k, v) {
      this.events[k] = v
    }
  }))
  const nodes = Object.fromEntries(
    ['guide-panel', 'guide-title', 'guide-desc'].map((id) => [
      id,
      {
        setAttribute(k, v) {
          this[k] = v
        }
      }
    ])
  )
  vm.runInNewContext(script[1], {
    document: { querySelectorAll: () => tabs, getElementById: (id) => nodes[id] }
  })
  tabs[1].events.click()
  assert.equal(nodes['guide-title'].textContent, 'Profiller')
  tabs[1].events.keydown({ key: 'ArrowRight', preventDefault() {} })
  assert.equal(nodes['guide-title'].textContent, 'Arşiv')
  assert.equal(tabs[2].attrs['aria-selected'], 'true')
  assert.equal(tabs[2].focused, true)
})

test('cloud descriptions and version agree', () => {
  assert.match(versionJson.version, /^\d+\.\d+\.\d+-\d+$/)
  assert.equal(softwareApp.softwareVersion, versionJson.version)
  assert.match(versionJson.windows.version, /^\d+\.\d+\.\d+-\d+$/)
  assert.ok(versionJson.windows.url.endsWith('/' + versionJson.windows.version))
  assert.match(versionJson.windows.sha256, /^[a-f0-9]{64}$/)
  for (const document of [html, llms, llmsFull]) {
    assert.ok(document.includes(versionJson.windows.url))
    assert.ok(document.includes('Linux v' + versionJson.version))
  }
  assert.match(llmsFull, /Tam otomatik çakışma birleştirme desteklenmez/)
  assert.match(read('gizlilik.html'), /R2 tarayıcı düzeni/)
  assert.doesNotMatch(html, /<span>Surflet|<span>Smart Notes/)
})

test('platform availability is consistent across menu, install, FAQ, JSON-LD, llms, README, and version.json', () => {
  // Menu
  const menuMatch = html.match(/<nav aria-label="Ana menü">([\s\S]*?)<\/nav>/)
  assert.ok(menuMatch)
  assert.match(menuMatch[1], /Arch\/Omarchy/i)
  assert.match(menuMatch[1], /Windows 10\/11 x64/i)

  // Install subtitle
  const installMatch = html.match(/<section class="install-sec" id="kurulum">([\s\S]*?)<\/section>/)
  assert.ok(installMatch)
  assert.match(installMatch[1], /Arch Linux ve Omarchy[\s\S]*GPG imzalı Pacman/i)
  assert.match(installMatch[1], /Windows 10\/11 x64[\s\S]*\.exe/i)

  // Visible FAQ and JSON-LD FAQ must agree on OS support
  const osFaq = faqPage.mainEntity.find((q) => q.name === 'Hangi işletim sistemleri destekleniyor?')
  assert.ok(osFaq)
  assert.match(osFaq.acceptedAnswer.text, /Arch Linux ve Omarchy[\s\S]*GPG imzalı Pacman/i)
  assert.match(osFaq.acceptedAnswer.text, /Windows 10\/11 x64[\s\S]*\.exe/i)

  const visibleOsFaq = html.match(
    /<summary>Hangi işletim sistemleri destekleniyor\?<\/summary>\s*<p>([\s\S]*?)<\/p>/
  )
  assert.ok(visibleOsFaq)
  const extractPlainText = (fragment) => {
    let out = ''
    let inTag = false
    for (let i = 0; i < fragment.length; i += 1) {
      const ch = fragment[i]
      if (ch === '<') {
        inTag = true
      } else if (ch === '>') {
        inTag = false
      } else if (!inTag) {
        out += ch
      }
    }
    return out.replace(/\s+/g, ' ').trim()
  }
  const normalizedVisible = extractPlainText(visibleOsFaq[1])
  assert.equal(normalizedVisible, osFaq.acceptedAnswer.text)

  // SoftwareApplication + README + llms files
  assert.match(softwareApp.operatingSystem, /Arch Linux/i)
  assert.match(softwareApp.operatingSystem, /Windows 10\/11/i)
  assert.match(readme, /Arch Linux \/ Omarchy[\s\S]*Windows 10\/11 \(x64\)/i)
  for (const [name, content] of [
    ['llms.txt', llms],
    ['llms-full.txt', llmsFull]
  ]) {
    assert.match(content, /Arch Linux ve Omarchy[\s\S]*GPG imzalı Pacman/i, name)
    assert.match(content, /Windows 10\/11[\s\S]*\.exe/i, name)
    assert.doesNotMatch(
      content,
      /Şu an resmi destek Arch Linux ve Omarchy.*Diğer platformlar hazır olmadan/i,
      name
    )
  }

  // No "Arch/Omarchy only" contradiction left in index.html
  assert.doesNotMatch(
    html,
    /Şu an resmi destek Arch Linux ve Omarchy.*Diğer platformlar hazır olmadan/i
  )
  assert.doesNotMatch(html, /Surf'ü kur — Linux\s*</)
})

test('Windows .exe is never claimed to be Authenticode signed without verification', () => {
  for (const [name, content] of [
    ['index.html', html],
    ['llms.txt', llms],
    ['llms-full.txt', llmsFull]
  ]) {
    assert.doesNotMatch(content, /imzalı\s+(?:Windows\s+)?(?:\.exe|NSIS|kurucu)/i, name)
    assert.doesNotMatch(content, /Windows[^.\n]{0,80}(?:Authenticode\s+imzalı|imzalı\s+\.exe)/i, name)
    assert.doesNotMatch(content, /Authenticode[^.\n]{0,60}süreçte/i, name)
    assert.match(content, /SHA-?256/i, name)
  }
})

test('all six required features are visibly documented in index.html, JSON-LD, and llms files', () => {
  const checks = [
    ['password vault + CLI bridges + CSV/HTML import', /parola kasası[\s\S]*Bitwarden[\s\S]*1Password[\s\S]*CSV[\s\S]*HTML yer imi/i],
    ['Ghostery adblock + site allowlist', /Ghostery[\s\S]*reklam[\s\S]*site bazlı izin listesi/i],
    ['per-workspace isolated cookies/logins', /persist:nitorel-workspace-\*[\s\S]*çerez|çerez[\s\S]*persist:nitorel-workspace-\*/i],
    ['domain-based workspace routing', /alan adına göre[\s\S]*yönlendirme|alan adı kurallarıyla[\s\S]*çalışma alanına/i],
    ['auto_toggle_pip', /auto_toggle_pip/],
    ['site-specific custom CSS', /Site bazlı özel CSS/i]
  ]

  for (const [label, regex] of checks) {
    assert.match(html, regex, `index.html missing: ${label}`)
    assert.match(llms, regex, `llms.txt missing: ${label}`)
    assert.match(llmsFull, regex, `llms-full.txt missing: ${label}`)
  }

  const featureListText = softwareApp.featureList.join('\n')
  assert.match(featureListText, /Bitwarden.*1Password.*CSV.*HTML/i)
  assert.match(featureListText, /Ghostery.*izin listesi/i)
  assert.match(featureListText, /yalıtılmış çerez ve giriş/i)
  assert.match(featureListText, /Alan adına göre.*yönlendirme/i)
  assert.match(featureListText, /auto_toggle_pip/)
  assert.match(featureListText, /Site bazlı özel CSS/i)
})

test('technical line includes verified engine versions, license exceptions, Sentry condition, and docs/PRIVACY.md', () => {
  const techMatch = html.match(/<p class="tech-strip[^"]*" id="teknik-bilgi">([\s\S]*?)<\/p>/)
  assert.ok(techMatch, 'index.html must include technical strip')
  const tech = techMatch[1]
  for (const [name, content] of [
    ['index.html#teknik-bilgi', tech],
    ['llms.txt', llms],
    ['llms-full.txt', llmsFull]
  ]) {
    assert.match(content, /Electron 45\.8\.3/, name)
    assert.match(content, /Chromium 156\.0\.8078\.159/, name)
    assert.match(content, /Apache(?:-|\s+License\s+)2\.0/i, name)
    assert.match(content, /MPL-2\.0/, name)
    assert.match(content, /Defuddle[\s\S]*MIT/i, name)
    assert.match(content, /M_VITE_SENTRY_DSN/, name)
    assert.match(content, /docs\/PRIVACY\.md/, name)
  }
})

test('every feature card carries a Canlı or Planlanan badge and avoids unexposed AI claims', () => {
  const featCards = [...html.matchAll(/<button type="button" class="feat-btn"[\s\S]*?<\/button>/g)]
  const duoCards = [...html.matchAll(/<div class="duo-card[\s\S]*?(?=<div class="duo-card|<\/div>\s*<\/section>)/g)]
  const bentoCards = [...html.matchAll(/<article class="bento-card[\s\S]*?<\/article>/g)]

  assert.equal(featCards.length, 4)
  assert.equal(duoCards.length, 2)
  assert.ok(bentoCards.length >= 12, `expected >= 12 bento cards, got ${bentoCards.length}`)

  for (const [group, cards] of [
    ['feat-btn', featCards],
    ['duo-card', duoCards],
    ['bento-card', bentoCards]
  ]) {
    cards.forEach((m, idx) => {
      assert.match(
        m[0],
        /<span class="status-badge status-(?:live|planned)">(Canlı|Planlanan)<\/span>/,
        `${group}[${idx}] missing Canlı/Planlanan badge`
      )
    })
  }

  // Surf has no paid tier: vault sync and R2 layout need only a free account
  assert.match(html, /Kasa Senkronu[\s\S]*ücretsiz bir Nitorel hesabı/i)
  assert.match(html, /id="bulut"[\s\S]*ücretsiz Nitorel hesabınla/i)
  assert.doesNotMatch(html, /Nitorel Pro/)

  // No unexposed AI feature claims
  for (const [name, content] of [
    ['index.html', html],
    ['llms.txt', llms],
    ['llms-full.txt', llmsFull]
  ]) {
    assert.doesNotMatch(content, /AI işlemi|Smart Notes|Surflet/i, name)
  }
})


test('Surf assistant is presented as an explicit, Linux right-sidebar context workflow', () => {
  assert.match(html, /data-stage="3"[^>]*>[\s\S]*?Surf asistanı/)
  assert.match(html, /data-panel="3"[^>]*>[\s\S]*?Örnek kullanım[\s\S]*?Açık sekmeyi oku \/ Seçili metin/)
  assert.match(html, /Göndermeden önce bağlamı gör/)
  assert.match(softwareApp.featureList.join('\n'), /Surf sağ panel asistanı/)
})


test('assistant feature is linked, uses the shared shell, and the landing typography is Fraunces', () => {
  assert.match(html, /--sans: "Fraunces", Georgia, serif;/)
  assert.match(html, /--brand: "Fraunces", Georgia, serif;/)
  assert.match(html, /<section class="assistant-feature-sec" id="surf-asistan"[\s\S]*?<div class="shell">/)
  assert.match(html, /href="#surf-asistan"/)
  assert.match(html, /<img src="\/img\/surf-chat-mascot\.svg"/)
  assert.match(html, /id="btn-ask"[^>]*aria-pressed="true"/)
  assert.match(html, /id="sa-nitorel-demo"[^>]*hidden/)
  assert.match(html, /Etkileşimli örnek · Veriler gönderilmez/)
})

test('local hero assistant toggles panels, page and selection without any provider call', () => {
  const code = html.match(/\/\/ Local deterministic assistant preview:[\s\S]*?(?=  const loadTab =)/)?.[0]
  assert.ok(code)
  assert.doesNotMatch(code, /\bfetch\(|XMLHttpRequest|WebSocket/)
  const ids = {}
  const getElementById = (id) => (ids[id] ||= {
    hidden: id === 'sa-nitorel-demo', attributes: {}, dataset: {}, textContent: '',
    addEventListener(name, fn) { this[name] = fn },
    setAttribute(name, value) { this.attributes[name] = value }
  })
  const ctx = {
    document: { getElementById },
    pages: [
      { body: 'İlk sayfa', quote: 'İlk alıntı' },
      { body: 'İkinci sayfa', quote: 'İkinci alıntı' },
      { body: 'Üçüncü sayfa', quote: 'Üçüncü alıntı' }
    ],
    curTab: 0
  }
  vm.createContext(ctx)
  vm.runInContext(code, ctx)
  assert.equal(ids['sa-demo-context-text'].textContent, 'İlk sayfa')
  ids['sa-context-selection'].click()
  assert.equal(ids['sa-demo-context-text'].textContent, 'İlk alıntı')
  assert.equal(ids['sa-context-selection'].attributes['aria-pressed'], 'true')
  ids['sa-demo-send'].click()
  assert.match(ids['sa-demo-answer'].textContent, /^Alıntı/)
  ids['sa-mode-nitorel'].click()
  assert.equal(ids['sa-assistant-demo'].hidden, true)
  assert.equal(ids['sa-nitorel-demo'].hidden, false)
  ids['btn-ask'].click()
  assert.equal(ids['sa-assistant-demo'].hidden, false)
  ctx.curTab = 1
  ids['sa-context-page'].click()
  assert.equal(ids['sa-demo-context-text'].textContent, 'İkinci sayfa')
  ids['sa-demo-send'].click()
  assert.match(ids['sa-demo-answer'].textContent, /^Alan adına/)
})

test('android beta page is routed, listed and points to GitHub', () => {
  const android = read('android.html')
  const worker = readFileSync(new URL('../src/worker.js', import.meta.url), 'utf8')
  assert.match(worker, /'\/android': \[androidHtml/)
  assert.match(read('sitemap.xml'), /https:\/\/nitorel\.surf\/android</)
  assert.match(llms, /\]\(https:\/\/nitorel\.surf\/android\)/)
  assert.ok(html.includes('href="/android"'))
  assert.match(android, /<link rel="canonical" href="https:\/\/nitorel\.surf\/android"/)
  assert.ok((android.match(/Beta/g) || []).length >= 5)
  assert.match(android, /class="betanote"/)
  // Same header, theme and footer as the home page
  for (const id of ['id="theme-toggle"', 'id="hd-burger"', 'class="nf-giant"', 'nitorel-surf-theme']) assert.ok(android.includes(id), id)
  assert.ok(!android.includes('/subpage.css'))
  assert.match(android, /id="senkron"/)
  assert.ok(android.includes(`href="https://github.com/ahmetcanal/nitorel-surf/releases/tag/android-${versionJson.android.version}"`))
  const ld = JSON.parse(android.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1])
  assert.ok(ld['@graph'].some((x) => x['@type'] === 'SoftwareApplication' && /Android/.test(x.operatingSystem)))
})

test('support page is routed, listed and wired to FUNDING.yml and README', () => {
  const destek = read('destek.html')
  const worker = readFileSync(new URL('../src/worker.js', import.meta.url), 'utf8')
  assert.match(worker, /'\/destek': \[destekHtml/)
  for (const alias of ['/sponsor', '/support', '/donate']) assert.ok(worker.includes(`'${alias}': '/destek'`), alias)
  assert.match(read('sitemap.xml'), /https:\/\/nitorel\.surf\/destek</)
  assert.match(llms, /\]\(https:\/\/nitorel\.surf\/destek\)/)
  assert.ok(html.includes('href="/destek"'))
  assert.match(destek, /<link rel="canonical" href="https:\/\/nitorel\.surf\/destek"/)
  JSON.parse(destek.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1])
  for (const id of ['id="bagis"', 'id="butce"', 'id="hedefler"', 'id="parasiz"', 'id="kurumsal"']) assert.ok(destek.includes(id), id)
  assert.ok(!destek.includes('\u2014'))
  // Same header, theme and footer as the home page, not the legal subpage shell
  for (const id of ['id="theme-toggle"', 'id="hd-burger"', 'class="nf-giant"', 'nitorel-surf-theme']) assert.ok(destek.includes(id), id)
  assert.ok(!destek.includes('/subpage.css'))
  assert.match(readRoot('.github/FUNDING.yml'), /https:\/\/nitorel\.surf\/destek/)
  assert.match(readRoot('.github/FUNDING.yml'), /^github: ahmetcanal$/m)
  assert.match(destek, /href="https:\/\/github\.com\/sponsors\/ahmetcanal"/)
  assert.match(destek, /id="kreosus"[^>]*data-id="6557"[^>]*data-bg-color="fffdf7"/)
  assert.match(destek, /https:\/\/kreosus\.com\/public\/kreosus\/iframe\/js\/iframe-api\.js/)
  assert.match(worker, /if \(pathname === '\/destek'\) headers\['content-security-policy'\] = SUPPORT_CSP/)
  assert.match(worker, /const KREOSUS_ORIGIN = 'https:\/\/kreosus\.com'/)
  // Shared header exposes the heart donation icon across main capsule pages
  for (const page of [html, read('android.html'), destek]) {
    assert.match(page, /class="hd-icon hd-donate" href="\/destek"/)
  }
  assert.match(readme, /\]\(https:\/\/nitorel\.surf\/destek\)/)
})

test('changelog page is routed, listed and privacy table matches 0.2.0-52 network lists', () => {
  const yenilikler = read('yenilikler.html')
  const gizlilik = read('gizlilik.html')
  const android = read('android.html')
  const worker = readFileSync(new URL('../src/worker.js', import.meta.url), 'utf8')
  assert.match(worker, /'\/yenilikler': \[yeniliklerHtml/)
  assert.match(worker, /'\/changelog': '\/yenilikler'/)
  assert.match(read('sitemap.xml'), /https:\/\/nitorel\.surf\/yenilikler</)
  assert.match(llms, /\]\(https:\/\/nitorel\.surf\/yenilikler\)/)
  assert.ok(html.includes('href="/yenilikler"'))
  JSON.parse(yenilikler.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1])
  assert.match(yenilikler, /0\.2\.0-53/)
  assert.match(yenilikler, /0\.2\.0-52/)
  assert.match(yenilikler, /0\.1\.10/)
  for (const host of ['raw.githubusercontent.com', 'malware-filter.gitlab.io', 'web.archive.org']) {
    assert.ok(gizlilik.includes(host), host)
  }
  for (const term of ['Wayback', 'malware-filter', 'EasyPrivacy', 'utm_*']) {
    assert.ok(html.includes(term), term)
  }
  for (const term of ['Sayfada bul', 'Metin boyutu', 'Wayback 404/410']) {
    assert.ok(android.includes(term), term)
  }
})

test('Chrome Web Store extension support and setup steps are documented across landing, FAQ, privacy, and llms files', () => {
  const gizlilik = read('gizlilik.html')
  assert.equal((html.match(/id="eklentiler"/g) || []).length, 1)
  assert.match(html, /href="#eklentiler"/)
  assert.match(html, /\+ Surf'e Ekle/)
  assert.match(html, /CRX3/)
  assert.match(html, /\.crx Kur/)
  assert.match(html, /Klasör Kur/)
  assert.match(html, /Ayarlar → Eklentiler/)

  const extFaq = faqPage.mainEntity.find(
    (q) => q.name === 'Google Chrome eklentileri kurulabiliyor mu? Nasıl kurulur?'
  )
  assert.ok(extFaq, 'FAQPage JSON-LD missing Chrome extensions question')
  const visibleExtFaq = html.match(
    /<summary>Google Chrome eklentileri kurulabiliyor mu\? Nasıl kurulur\?<\/summary>\s*<p>([\s\S]*?)<\/p>/
  )
  assert.ok(visibleExtFaq, 'Visible FAQ missing Chrome extensions question')
  let plainOut = ''
  let inTag = false
  for (let i = 0; i < visibleExtFaq[1].length; i += 1) {
    const ch = visibleExtFaq[1][i]
    if (ch === '<') {
      inTag = true
    } else if (ch === '>') {
      inTag = false
    } else if (!inTag) {
      plainOut += ch
    }
  }
  const plainVisible = plainOut.replace(/\s+/g, ' ').trim()
  assert.equal(plainVisible, extFaq.acceptedAnswer.text)

  assert.match(softwareApp.featureList.join('\n'), /Chrome Web Mağazası eklenti desteği/i)
  assert.match(gizlilik, /clients2\.google\.com/)
  assert.match(gizlilik, /nitorel-cws-fetch/)
  assert.match(llms, /Google Chrome Web Mağazası Eklentileri/)
  assert.match(llmsFull, /Google Chrome Web Mağazası eklentileri/)
})

test('mobile and desktop sync with E2EE and tab handoff is documented across landing, android, FAQ, privacy, and llms files', () => {
  const android = read('android.html')
  const gizlilik = read('gizlilik.html')

  for (const term of ['AES-256-GCM', 'PBKDF2-SHA256', 'Bilgisayardaki sekmeler', 'Bilgisayara gönder', 'Senkron Şifrelemesi']) {
    assert.ok(html.includes(term), `index.html missing ${term}`)
    assert.ok(llms.includes(term), `llms.txt missing ${term}`)
    assert.ok(llmsFull.includes(term), `llms-full.txt missing ${term}`)
  }
  assert.match(android, /AES-256-GCM/)
  assert.match(android, /Bilgisayardaki sekmeler/)
  assert.match(android, /Bilgisayara gönder/)
  assert.match(gizlilik, /sync\.nitorel\.com\/api\/sync\/surf-state/)
  assert.match(gizlilik, /AES-256-GCM/)
  assert.match(gizlilik, /mobileTabs/)

  const syncFaq = faqPage.mainEntity.find(
    (q) => q.name === 'Mobil (Android) ve masaüstü tarayıcılar arasında senkronizasyon var mı?'
  )
  assert.ok(syncFaq, 'FAQPage JSON-LD missing mobile/desktop sync question')
  const visibleSyncFaq = html.match(
    /<summary>Mobil \(Android\) ve masaüstü tarayıcılar arasında senkronizasyon var mı\?<\/summary>\s*<p>([\s\S]*?)<\/p>/
  )
  assert.ok(visibleSyncFaq, 'Visible FAQ missing mobile/desktop sync question')
  let plainOut = ''
  let inTag = false
  for (let i = 0; i < visibleSyncFaq[1].length; i += 1) {
    const ch = visibleSyncFaq[1][i]
    if (ch === '<') {
      inTag = true
    } else if (ch === '>') {
      inTag = false
    } else if (!inTag) {
      plainOut += ch
    }
  }
  assert.equal(plainOut.replace(/\s+/g, ' ').trim(), syncFaq.acceptedAnswer.text)
})

test('global paper dot-grid background stays fixed behind scrolling content across site pages', () => {
  for (const [name, content] of [
    ['index.html', html],
    ['en.html', read('en.html')],
    ['android.html', read('android.html')],
    ['destek.html', read('destek.html')],
    ['subpage.css', read('subpage.css')]
  ]) {
    assert.match(content, /body::before\s*\{[\s\S]*?position:\s*fixed;[\s\S]*?z-index:\s*-1;/, name)
  }
})

test('English landing page (/en) stays synced with version.json, hreflang, FAQ JSON-LD, and worker routing', () => {
  const enHtml = read('en.html')
  const workerSrc = readRoot('site/src/worker.js')

  assert.match(enHtml, /<html lang="en"/)
  assert.ok(enHtml.includes('<link rel="canonical" href="https://nitorel.surf/en" />'))
  assert.ok(enHtml.includes('<link rel="alternate" hreflang="tr" href="https://nitorel.surf/" />'))
  assert.ok(enHtml.includes('<link rel="alternate" hreflang="en" href="https://nitorel.surf/en" />'))
  assert.ok(html.includes('<link rel="alternate" hreflang="en" href="https://nitorel.surf/en" />'))
  assert.ok(html.includes('href="/en"'))

  assert.ok(enHtml.includes('Linux v' + versionJson.version))
  assert.ok(enHtml.includes('Windows v' + versionJson.windows.version))
  assert.ok(enHtml.includes(versionJson.windows.url))
  assert.ok(enHtml.includes('v' + versionJson.android.version))
  assert.doesNotMatch(enHtml, /Authenticode[- ]signed/i)
  assert.match(enHtml, /How is Nitorel Surf different from Deta Surf\?/)

  const enLdMatch = enHtml.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)
  assert.ok(enLdMatch)
  const enGraph = JSON.parse(enLdMatch[1])['@graph']
  const enApp = enGraph.find((x) => x['@type'] === 'SoftwareApplication')
  const enFaq = enGraph.find((x) => x['@type'] === 'FAQPage')
  assert.equal(enApp.softwareVersion, versionJson.version)
  assert.equal(enApp.inLanguage, 'en')
  assert.ok(enFaq.mainEntity.length >= 5)
  for (const q of enFaq.mainEntity) {
    assert.ok(enHtml.includes(`<summary>${q.name}</summary>`), `en.html missing FAQ: ${q.name}`)
  }

  assert.match(workerSrc, /'\/en':\s*\[enHtml/)
  assert.match(workerSrc, /'\/en\.html':\s*'\/en'/)
})

test('Turkish (index.html) and English (en.html) landing pages maintain 1:1 visual and structural parity', () => {
  const enHtml = read('en.html')

  // Identical CSS block
  const extractStyle = (doc) => {
    const m = doc.match(/<style>([\s\S]*?)<\/style>/)
    assert.ok(m)
    return m[1]
  }
  assert.equal(extractStyle(enHtml), extractStyle(html), 'en.html CSS must stay identical to index.html')

  // Identical section, card, badge, install, and FAQ counts
  const count = (doc, re) => (doc.match(re) || []).length
  const checks = [
    ['sections', /<section\b/g],
    ['feature showcase tabs', /<button type="button" class="feat-btn"/g],
    ['stage panels', /<div class="stage-panel"/g],
    ['duo cards', /<div class="duo-card\b/g],
    ['bento cards', /<article class="bento-card\b/g],
    ['status badges', /<span class="status-badge status-(?:live|planned)">/g],
    ['extension steps', /<article class="ext-step">/g],
    ['install command rows', /<div class="cmd-row">/g],
    ['visible FAQ items', /<details class="faq-item\b/g],
    ['footer columns', /<nav class="nf-col"/g]
  ]
  for (const [label, re] of checks) {
    assert.equal(
      count(enHtml, re),
      count(html, re),
      `en.html ${label} count must match index.html`
    )
  }

  // Interactive hero desk and sidebar guide must exist in both
  for (const id of [
    'id="theme-toggle"',
    'id="hd-burger"',
    'id="sa-urlform"',
    'id="sa-assistant-demo"',
    'id="sa-nitorel-demo"',
    'id="pile-arena"',
    'id="guide-panel"',
    'id="term-body"',
    'class="nf-giant"'
  ]) {
    assert.ok(enHtml.includes(id), `en.html missing interactive element ${id}`)
  }

  // Both JSON-LD FAQPage graphs must have matching question counts
  const enLd = JSON.parse(enHtml.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1])
  const enFaq = enLd['@graph'].find((x) => x['@type'] === 'FAQPage')
  assert.equal(enFaq.mainEntity.length, faqPage.mainEntity.length)
})

test('0.2.0-79 intro tour, 7 theme presets, local SearXNG, and OpenAI-compatible AI are documented across TR/EN site, privacy, and llms', () => {
  const enHtml = read('en.html')
  const gizlilik = read('gizlilik.html')

  for (const term of ['SearXNG', 'Ollama', 'LM Studio', 'llama.cpp', 'vLLM', 'OpenRouter', 'Midnight', 'Sepia']) {
    assert.ok(html.includes(term), `index.html missing ${term}`)
    assert.ok(enHtml.includes(term), `en.html missing ${term}`)
    assert.ok(llmsFull.includes(term), `llms-full.txt missing ${term}`)
  }
  assert.match(html, /Minimal \/ Dengeli \/ Tam/)
  assert.match(enHtml, /Minimal \/ Balanced \/ Full/)
  assert.match(gizlilik, /SearXNG/)
  assert.match(gizlilik, /Ollama, LM Studio/)
  assert.match(llms, /SearXNG/)
  assert.match(llms, /Ollama, LM Studio/)

  const byoFaq = faqPage.mainEntity.find(
    (q) => q.name === "Kendi yerel AI sunucumu (Ollama, LM Studio) veya SearXNG'mi bağlayabilir miyim?"
  )
  assert.ok(byoFaq, 'FAQPage JSON-LD missing local AI / SearXNG question')
  const visibleByoFaq = html.match(
    /<summary>Kendi yerel AI sunucumu \(Ollama, LM Studio\) veya SearXNG'mi bağlayabilir miyim\?<\/summary>\s*<p>([\s\S]*?)<\/p>/
  )
  assert.ok(visibleByoFaq, 'Visible FAQ missing local AI / SearXNG question')
  let plainOut = ''
  let inTag = false
  for (let i = 0; i < visibleByoFaq[1].length; i += 1) {
    const ch = visibleByoFaq[1][i]
    if (ch === '<') {
      inTag = true
    } else if (ch === '>') {
      inTag = false
    } else if (!inTag) {
      plainOut += ch
    }
  }
  assert.equal(plainOut.replace(/\s+/g, ' ').trim(), byoFaq.acceptedAnswer.text)
})
