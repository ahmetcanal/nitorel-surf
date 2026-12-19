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

test('isolated panel interface, consent, privacy and worker routing', () => {
  const html = read('../public/assistant.html')
  const client = read('../public/assistant-client.js')
  const worker = read('../src/worker.js')
  assert.match(html, /<h1>Surf<\/h1>/)
  assert.doesNotMatch(html + client, /nitorel\.com|Nito’ya|\/api\/nito|generativelanguage\.googleapis\.com/)
  assert.match(client, /if \(!consent\)\s*\{\s*if \(!confirm\(/)
  assert.match(client, /credentials: 'omit'/)
  assert.doesNotMatch(client, /innerHTML|window\.api|localStorage\.setItem\([^,]*(history|messages)/)
  assert.match(worker, /'\/sor': \[assistantHtml/)
  assert.match(worker, /url\.pathname === '\/api\/surf-assistant'\) return handleSurfAssistant/)
  assert.match(worker, /'noindex, nofollow'/)
})

test('upstream unavailability backs off; isolate accepts at most five new requests per minute', async () => {
  const { handleSurfAssistant: fresh } = await import('../src/assistant.mjs?fresh')
  let calls = 0
  const provider = async () => {
    calls++
    return Response.json({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: 'OK' }] } }] })
  }
  for (let i = 0; i < 5; i++) assert.equal((await fresh(req(), env, provider, time)).status, 200)
  assert.equal((await fresh(req(), env, never, time + 1000)).status, 429)
  const down = await fresh(req(), env, async () => new Response('', { status: 503 }), time + 61000)
  assert.equal(down.status, 503)
  assert.equal((await fresh(req(), env, never, time + 61001)).status, 503)
  assert.equal(calls, 5)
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
        if (/\.(?:html|svg|css|txt|xml|webmanifest|json)$/.test(path) || path.endsWith('/assistant-client.js')) {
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
    assert.doesNotMatch(panel.headers.get('content-security-policy'), /unsafe-inline/)
    assert.equal(panel.headers.get('x-frame-options'), 'DENY')
    assert.match(await panel.text(), /<h1>Surf<\/h1>/)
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
