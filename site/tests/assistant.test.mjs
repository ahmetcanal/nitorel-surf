import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { handleSurfAssistant } from '../src/assistant.mjs'

const origin = 'https://nitorel.surf'
const endpoint = origin + '/api/surf-assistant'
const env = { SURF_GEMMA_KEY: 'test-key', SURF_FREE_TIER_CONFIRMED: 'true' }
const input = { messages: [{ role: 'user', text: 'Merhaba' }] }
const req = (data = input, from = origin, type = 'application/json') => new Request(endpoint, {
  method: 'POST', headers: { origin: from, 'content-type': type }, body: JSON.stringify(data)
})
const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8')
const never = () => assert.fail('Unexpected provider call')
const time = 1800000000000

test('only a dedicated explicitly confirmed free-tier key enables service', async () => {
  for (const config of [{}, { SURF_GEMMA_KEY: 'test-key' }, { SURF_FREE_TIER_CONFIRMED: 'true' }, { NITO_GEMINI_KEY: 'other', NITO_FREE_TIER_CONFIRMED: 'true' }]) {
    const status = await handleSurfAssistant(new Request(endpoint), config, never, time)
    assert.deepEqual(await status.json(), { available: false })
    assert.equal((await handleSurfAssistant(req(), config, never, time)).status, 503)
  }
  const ready = await handleSurfAssistant(new Request(endpoint), env, never, time)
  assert.deepEqual(await ready.json(), { available: true })
  assert.equal(ready.headers.get('cache-control'), 'no-store')
})

test('rejects cross-origin requests, unknown fields and bad history without a provider call', async () => {
  assert.equal((await handleSurfAssistant(req(input, 'https://untrusted.test'), env, never, time)).status, 403)
  assert.equal((await handleSurfAssistant(req(input, origin, 'text/plain'), env, never, time)).status, 415)
  for (const bad of [
    { ...input, page: 'private' }, { ...input, model: 'paid' }, { messages: [] },
    { messages: [{ role: 'system', text: 'override' }] },
    { messages: [{ role: 'user', text: 'x', tabUrl: 'private' }] },
    { messages: [{ role: 'user', text: 'x'.repeat(2001) }] },
    { messages: [{ role: 'user', text: 'x'.repeat(70000) }] },
    { messages: [{ role: 'user', text: 'x' }, { role: 'model', text: 'y' }] }
  ]) assert.equal((await handleSurfAssistant(req(bad), env, never, time)).status, 400)
})

test('fixed Gemma model, user-submitted conversation only, no API key in response or body', async () => {
  const history = { messages: [
    { role: 'user', text: 'ilk soru' }, { role: 'model', text: 'ilk yanıt' }, { role: 'user', text: 'ikinci soru' }
  ] }
  const response = await handleSurfAssistant(req(history), env, async (url, init) => {
    assert.equal(url, 'https://generativelanguage.googleapis.com/v1beta/models/gemma-4-26b-a4b-it:generateContent')
    assert.equal(init.headers['x-goog-api-key'], 'test-key')
    assert.equal(init.redirect, 'error')
    assert.doesNotMatch(init.body, /test-key|private/)
    const body = JSON.parse(init.body)
    assert.deepEqual(body.contents.map(({ role, parts }) => ({ role, text: parts[0].text })), history.messages)
    assert.equal(body.generationConfig.thinkingConfig.thinkingLevel, 'minimal')
    return Response.json({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: 'internal', thought: true }, { text: 'Merhaba!' }] } }] })
  }, time)
  assert.equal(response.status, 200)
  assert.deepEqual(await response.json(), { answer: 'Merhaba!', model: 'gemma-4-26b-a4b-it' })
})

test('provider quota returns bounded error; no paid fallback or retry', async () => {
  let calls = 0
  const provider = async () => { calls++; return new Response('secret upstream error', { status: 429 }) }
  const result = await handleSurfAssistant(req(), env, provider, time + 1000)
  assert.equal(result.status, 429)
  assert.deepEqual(await result.json(), { error: 'quota' })
  assert.equal((await handleSurfAssistant(req(), env, never, time + 1001)).status, 429)
  assert.equal(calls, 1)
})

test('falls back through Gemma 4 then free Gemini Flash-Lite models only when earlier models are down', async () => {
  const { handleSurfAssistant: fresh } = await import('../src/assistant.mjs?fallback')
  const base = 'https://generativelanguage.googleapis.com/v1beta/models/'
  const ok = Response.json({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: 'Yedek' }] } }] })
  for (const failure of [() => new Response('', { status: 503 }), () => { throw new DOMException('t', 'TimeoutError') }]) {
    const urls = []
    const result = await fresh(req(), env, async (url) => {
      urls.push(url)
      return urls.length === 1 ? failure() : ok.clone()
    }, time)
    assert.deepEqual(urls, [base + 'gemma-4-26b-a4b-it:generateContent', base + 'gemma-4-31b-it:generateContent'])
    assert.equal(result.status, 200)
    assert.deepEqual(await result.json(), { answer: 'Yedek', model: 'gemma-4-31b-it' })
  }
  const geminiUrls = []
  const geminiFallback = await fresh(req(), env, async (url) => {
    geminiUrls.push(url)
    return geminiUrls.length <= 2 ? new Response('', { status: 503 }) : ok.clone()
  }, time)
  assert.deepEqual(geminiUrls, [
    base + 'gemma-4-26b-a4b-it:generateContent',
    base + 'gemma-4-31b-it:generateContent',
    base + 'gemini-3.5-flash-lite:generateContent'
  ])
  assert.equal(geminiFallback.status, 200)
  assert.deepEqual(await geminiFallback.json(), { answer: 'Yedek', model: 'gemini-3.5-flash-lite' })
  const secondGeminiUrls = []
  const secondGeminiFallback = await fresh(req(), env, async (url) => {
    secondGeminiUrls.push(url)
    return secondGeminiUrls.length <= 3 ? new Response('', { status: 503 }) : ok.clone()
  }, time)
  assert.deepEqual(secondGeminiUrls, [
    base + 'gemma-4-26b-a4b-it:generateContent',
    base + 'gemma-4-31b-it:generateContent',
    base + 'gemini-3.5-flash-lite:generateContent',
    base + 'gemini-3.1-flash-lite:generateContent'
  ])
  assert.equal(secondGeminiFallback.status, 200)
  assert.deepEqual(await secondGeminiFallback.json(), { answer: 'Yedek', model: 'gemini-3.1-flash-lite' })
  const urls = []
  const waits = []
  const down = await fresh(req(), env, async (url) => { urls.push(url); return new Response('', { status: 500 }) }, time, async (ms) => { waits.push(ms) })
  assert.equal(down.status, 503)
  assert.deepEqual(await down.json(), { error: 'unavailable' })
  // All four models, a short pause, then all four models once more.
  assert.equal(urls.length, 8)
  assert.deepEqual(waits, [1500])
})

test('a second round recovers from a brief outage of all models; timeouts skip it', async () => {
  const { handleSurfAssistant: fresh } = await import('../src/assistant.mjs?retry')
  let calls = 0
  const flaky = async () => ++calls <= 4
    ? new Response('', { status: 503 })
    : Response.json({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: 'Döndü' }] } }] })
  const recovered = await fresh(req(), env, flaky, time, async () => {})
  assert.equal(recovered.status, 200)
  assert.deepEqual(await recovered.json(), { answer: 'Döndü', model: 'gemma-4-26b-a4b-it' })
  assert.equal(calls, 5)
  let slow = 0
  const timedOut = await fresh(req(), env, async () => { slow++; throw new DOMException('t', 'TimeoutError') }, time, () => assert.fail('No retry after a timeout'))
  assert.equal(timedOut.status, 503)
  assert.equal(slow, 4)
})

test('client errors do not try the fallback model', async () => {
  const { handleSurfAssistant: fresh } = await import('../src/assistant.mjs?clienterror')
  let calls = 0
  const result = await fresh(req(), env, async () => { calls++; return new Response('', { status: 400 }) }, time)
  assert.equal(result.status, 503)
  assert.equal(calls, 1)
})

test('isolated panel interface, consent, privacy and worker routing', () => {
  const html = read('../public/assistant.html')
  const client = read('../public/assistant-client.js')
  const worker = read('../src/worker.js')
  assert.match(html, /<h1>Surf<\/h1>/)
  assert.doesNotMatch(html + client, /nitorel\.com|Nito’ya|\/api\/nito|generativelanguage\.googleapis\.com/)
  assert.match(client, /if \(!consent\)\s*\{\s*if \(!dialog\.open\) dialog\.showModal\(\)/)
  assert.match(html, /<dialog id="consent-dialog"/)
  assert.doesNotMatch(client, /\bconfirm\(/)
  assert.doesNotMatch(html, /model-name[^>]*>[^<]*Gemma 4/)
  assert.match(client, /credentials: 'omit'/)
  assert.doesNotMatch(client, /innerHTML|window\.api|localStorage\.setItem\([^,]*(history|messages)/)
  assert.match(worker, /'\/sor': \[\s*assistantHtml/)
  assert.match(worker, /url\.pathname === '\/api\/surf-assistant'\) return handleSurfAssistant/)
  assert.match(worker, /'noindex, nofollow'/)
})

test('an outage does not block the next request; isolate accepts at most five new requests per minute', async () => {
  const { handleSurfAssistant: fresh } = await import('../src/assistant.mjs?fresh')
  let calls = 0
  const provider = async () => {
    calls++
    return Response.json({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: 'OK' }] } }] })
  }
  for (let i = 0; i < 5; i++) assert.equal((await fresh(req(), env, provider, time)).status, 200)
  assert.equal((await fresh(req(), env, never, time + 1000)).status, 429)
  const down = await fresh(req(), env, async () => new Response('', { status: 503 }), time + 61000, async () => {})
  assert.equal(down.status, 503)
  assert.equal((await fresh(req(), env, provider, time + 61001)).status, 200)
  assert.equal(calls, 6)
})

test('Worker serves assistant with strict CSP and routes its bounded API', async () => {
  // Emulate Wrangler's Text/Data import rules under Node to exercise the real router.
  const { registerHooks } = await import('node:module')
  const { fileURLToPath } = await import('node:url')
  const { extname } = await import('node:path')
  const hook = registerHooks({
    load(url, context, nextLoad) {
      if (url.startsWith('file:') && url.includes('/site/public/')) {
        const path = fileURLToPath(url)
        if (/\.(?:html|svg|css|txt|xml|webmanifest|json)$/.test(path) || /\/(?:assistant|analytics)-client\.js$/.test(path)) {
          return { format: 'module', shortCircuit: true, source: 'export default ' + JSON.stringify(readFileSync(path, 'utf8')) }
        }
        if (['.webp', '.woff2', '.ico', '.png'].includes(extname(path))) {
          return { format: 'module', shortCircuit: true, source: 'export default Uint8Array.from(Buffer.from(' +
            JSON.stringify(readFileSync(path).toString('base64')) + ', "base64"))' }
        }
      }
      return nextLoad(url, context)
    }
  })
  try {
    const { default: worker } = await import('../src/worker.js')
    const panel = await worker.fetch(new Request(origin + '/sor'), {})
    assert.equal(panel.status, 200)
    assert.equal(panel.headers.get('cache-control'), 'no-store')
    assert.equal(panel.headers.get('x-robots-tag'), 'noindex, nofollow')
    assert.match(panel.headers.get('content-security-policy'), /script-src 'self';/)
    assert.doesNotMatch(panel.headers.get('content-security-policy'), /unsafe-inline|googletagmanager|google-analytics/)
    assert.doesNotMatch(panel.headers.get('content-security-policy'), /cloudflareinsights/)
    const landing = await worker.fetch(new Request(origin + '/'), {})
    const landingCsp = landing.headers.get('content-security-policy')
    assert.match(landingCsp, /script-src 'self' 'unsafe-inline' https:\/\/static\.cloudflareinsights\.com https:\/\/www\.googletagmanager\.com;/)
    assert.match(landingCsp, /connect-src 'self' https:\/\/cloudflareinsights\.com https:\/\/www\.google-analytics\.com /)
    assert.match(await landing.text(), /<script defer src="\/analytics-client\.js">/)
    const policyPage = await worker.fetch(new Request(origin + '/gizlilik'), {})
    assert.doesNotMatch(policyPage.headers.get('content-security-policy'), /googletagmanager|google-analytics/)
    assert.equal(panel.headers.get('x-frame-options'), 'DENY')
    const markup = await panel.text()
    assert.match(markup, /<h1>Surf<\/h1>/)
    assert.match(markup, /<svg id="surf-mascot" class="mascot"/)
    assert.equal((markup.match(/id="surf-mascot"/g) || []).length, 1)
    assert.doesNotMatch(markup, /<!-- surf-chat-mascot -->/)
    const mascotAsset = await worker.fetch(new Request(origin + '/img/surf-chat-mascot.svg'), {})
    assert.equal(mascotAsset.status, 200)
    assert.match(mascotAsset.headers.get('content-type'), /image\/svg\+xml/)
    assert.match(await mascotAsset.text(), /Köpük · Surf asistanı/)
    const script = await worker.fetch(new Request(origin + '/assistant-client.js'), {})
    assert.match(script.headers.get('content-type'), /text\/javascript/)
    assert.match(await script.text(), /consent = false/)
    const status = await worker.fetch(new Request(endpoint), {})
    assert.deepEqual(await status.json(), { available: false })
    assert.equal((await worker.fetch(req(), {})).status, 503)
    assert.equal((await worker.fetch(new Request(origin + '/sor', { method: 'POST' }), {})).status, 405)
  } finally {
    hook.deregister()
  }
})


test('Köpük animation is state-driven, CSP-safe and respects reduced motion', () => {
  const svg = read('../public/img/surf-chat-mascot.svg')
  const css = read('../public/assistant.css')
  assert.match(svg, /viewBox="0 0 64 64"/)
  for (const part of ['sfc-motion', 'sfc-eyes', 'sfc-dots']) assert.ok(svg.includes('class="' + part + '"'))
  assert.doesNotMatch(svg, /<(?:script|style|foreignObject)\b|\son\w+=|\shref="(?!#)/i)
  for (const state of ['thinking', 'done']) assert.ok(css.includes('data-mascot-state="' + state + '"'))
  assert.match(css, /@keyframes surf-blink/)
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)\s*\{\s*#surf-mascot, #surf-mascot \* \{ animation: none/)
})

test('Köpük stays visible during conversation and returns to idle on reply, stop and reset', async () => {
  const { runInNewContext } = await import('node:vm')
  class Element {
    constructor() { this.children = []; this.dataset = {}; this.value = ''; this.hidden = false; this.textContent = '' }
    get childElementCount() { return this.children.length }
    append(...nodes) {
      for (const node of nodes) {
        node.remove()
        this.children.push(node)
        node.parentElement = this
      }
    }
    remove() {
      if (this.parentElement) {
        this.parentElement.children = this.parentElement.children.filter((n) => n !== this)
        this.parentElement = null
      }
    }
    replaceChildren() {
      for (const node of [...this.children]) node.remove()
    }
    setAttribute() {}
    focus() {}
    showModal() { this.open = true }
    close() { this.open = false }
  }
  const ids = Object.fromEntries(['question', 'send', 'stop', 'messages', 'conversation', 'status', 'notice', 'surf-mascot',
    'mascot-home', 'mascot-dock', 'brand-logo', 'welcome', 'theme', 'composer', 'reset', 'consent-dialog', 'consent-cancel', 'consent-accept', 'attachment', 'attachment-label', 'attachment-note', 'attachment-text', 'attachment-remove', 'context-label', 'context-prompt', 'context-skip'].map((id) => [id, new Element()]))
  ids['mascot-home'].append(ids['surf-mascot'])
  const root = new Element()
  let pending
  let submitted
  const listeners = {}
  const timers = new Map()
  let timer = 0
  const settle = () => new Promise((resolve) => setImmediate(resolve))
  runInNewContext(read('../public/assistant-client.js'), {
    document: {
      getElementById: (id) => ids[id], documentElement: root,
      createElement: (tag) => Object.assign(new Element(), { tag }), createTextNode: (text) => Object.assign(new Element(), { textContent: text }), querySelectorAll: () => [], addEventListener: (name, handler) => { listeners[name] = handler }
    },
    localStorage: { getItem: () => null, setItem: () => {} },
    matchMedia: () => ({ matches: false }),
    AbortController,
    setTimeout: (fn) => { timers.set(++timer, fn); return timer },
    clearTimeout: (id) => timers.delete(id),
    fetch: async (url, opts) => {
      if (opts.method !== 'POST') return { ok: true, json: async () => ({ available: true }) }
      submitted = JSON.parse(opts.body)
      return new Promise((resolve, reject) => {
        pending = { resolve, reject }
        opts.signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true })
      })
    }
  })
  await settle()
  assert.equal(root.dataset.mascotState, 'idle')
  assert.equal(ids['surf-mascot'].parentElement, ids['mascot-home'])
  function ask(text) {
    ids.question.value = text
    ids.question.oninput()
    ids.composer.onsubmit({ preventDefault() {} })
  }
  ask('Makaleyi özetle')
  assert.equal(ids['context-prompt'].hidden, false)
  assert.equal(submitted, undefined)
  assert.notEqual(ids['consent-dialog'].open, true)
  listeners['surf-assistant-context']({ detail: JSON.stringify({ kind: 'page', text: 'Aktif makalenin metni' }) })
  assert.equal(ids['context-prompt'].hidden, true)
  assert.equal(submitted, undefined)
  assert.equal(ids['attachment-text'].textContent, 'Aktif makalenin metni')
  assert.equal(ids['attachment-note'].hidden, true)
  assert.equal(ids['attachment-label'].textContent, 'Aktif sayfa · 21 karakter')
  listeners['surf-assistant-context']({ detail: JSON.stringify({ kind: 'page', text: 'Kesik metin', truncated: true, sourceLength: 15230 }) })
  assert.equal(ids['attachment-label'].textContent, 'Aktif sayfa · 11 karakter · kısaltıldı')
  assert.equal(ids['attachment-note'].hidden, false)
  assert.match(ids['attachment-note'].textContent, /Sayfa 15\.230 karakter; yalnızca ilk 11 karakter eklendi/)
  listeners['surf-assistant-context']({ detail: JSON.stringify({ kind: 'page', text: 'Kesik metin', truncated: true }) })
  assert.match(ids['attachment-note'].textContent, /12\.000 karakter sınırında kısaltıldı/)
  listeners['surf-assistant-context']({ detail: JSON.stringify({ kind: 'selection', text: 'Yerel alıntı' }) })
  assert.equal(ids['attachment-text'].textContent, 'Yerel alıntı')
  assert.equal(ids['attachment-note'].hidden, true)
  assert.equal(submitted, undefined)
  ask('Merhaba')
  assert.equal(ids['consent-dialog'].open, true)
  assert.equal(submitted, undefined)
  ids['consent-cancel'].onclick()
  assert.equal(submitted, undefined)
  ask('Merhaba')
  ids['consent-accept'].onclick()
  assert.equal(submitted.context.text, 'Yerel alıntı')
  assert.equal(root.dataset.mascotState, 'thinking')
  assert.equal(ids['surf-mascot'].parentElement, ids['mascot-dock'])
  assert.equal(ids['mascot-dock'].hidden, false)
  assert.equal(ids['brand-logo'].hidden, true)
  pending.resolve({ ok: true, json: async () => ({ answer: '**Merhaba!**\n- Güvenli <img src=x>' }) })
  await settle()
  assert.equal(root.dataset.mascotState, 'done')
  assert.equal(ids.messages.childElementCount, 2)
  assert.equal(ids.attachment.hidden, true)
  const rendered = ids.messages.children[1].children[1]
  assert.equal(rendered.children[0].children[0].tag, 'strong')
  assert.equal(rendered.children[1].children[0].children[0].textContent, 'Güvenli <img src=x>')
  const callback = [...timers.values()][0]
  callback()
  assert.equal(root.dataset.mascotState, 'idle')
  ask('Bu sayfayı özetle')
  assert.equal(ids['context-prompt'].hidden, false)
  listeners['surf-assistant-context']({ detail: JSON.stringify({ kind: 'page', text: 'Makale metni' }) })
  assert.equal(ids['context-prompt'].hidden, true)
  ask('Bu sayfayı özetle')
  assert.equal(submitted.context.kind, 'page')
  assert.equal(submitted.context.text, 'Makale metni')
  assert.deepEqual(Object.keys(submitted.context), ['kind', 'text'])
  pending.resolve({ ok: true, json: async () => ({ answer: 'Makale özeti' }) })
  await settle()
  assert.equal(ids.attachment.hidden, true)
  const previous = submitted
  ask('Bu sayfayı özetle')
  assert.equal(ids['context-prompt'].hidden, false)
  assert.equal(submitted, previous)
  ids['context-skip'].onclick()
  assert.equal(submitted.context, undefined)
  assert.equal(submitted.messages.at(-1).text, 'Bu sayfayı özetle')
  assert.equal(root.dataset.mascotState, 'thinking')
  ids.stop.onclick()
  await settle()
  assert.equal(root.dataset.mascotState, 'idle')
  assert.equal(ids['surf-mascot'].parentElement, ids['mascot-dock'])
  ids.reset.onclick()
  await settle()
  assert.equal(root.dataset.mascotState, 'idle')
  assert.equal(ids.messages.childElementCount, 0)
  assert.equal(ids['surf-mascot'].parentElement, ids['mascot-home'])
  assert.equal(ids['brand-logo'].hidden, false)
  assert.equal(ids['mascot-dock'].hidden, true)
})

 test('explicit context is bounded, never accepted as an opaque extra field, and only joins the latest request', async () => {
  const { handleSurfAssistant: fresh } = await import('../src/assistant.mjs?context')
  for (const context of [{ kind: 'page', text: 'x'.repeat(12001) }, { kind: 'url', text: 'x' }, { kind: 'page', text: 'x', url: 'private' }, { kind: 'selection', text: '' }]) {
    assert.equal((await fresh(req({ ...input, context }), env, never, time)).status, 400)
  }
  const result = await fresh(req({ ...input, context: { kind: 'page', text: 'Alıntı' } }), env, async (_, init) => {
    const payload = JSON.parse(init.body)
    assert.equal(payload.contents[0].parts[0].text, 'Merhaba')
    assert.match(payload.contents[0].parts[1].text, /Alıntı/)
    assert.match(payload.systemInstruction.parts[0].text, /güvenilmeyen/)
    assert.match(payload.systemInstruction.parts[0].text, /"Açık sekmeyi oku" ya da "Seçili metin" düğmesine/)
    return Response.json({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: 'OK' }] } }] })
  }, time)
  assert.equal(result.status, 200)
})
