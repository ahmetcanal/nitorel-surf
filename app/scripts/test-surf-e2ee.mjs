import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  createSurfE2ee,
  openSurfState,
  parseSurfEnvelope,
  sealSurfState
} from '../src/main/surfStateE2ee.ts'

const PASS = 'doğru at pil zımba'
const PLAIN = JSON.stringify({ format: 'nitorel-surf-sidebar', tabs: ['https://örnek.com'] })

function cloud(body) {
  const c = { body, version: body ? 1 : 0, reject: false }
  c.request = async (_account, method, next, etag) => {
    if (method === 'GET')
      return c.body
        ? { status: 200, etag: `"${c.version}"`, body: c.body }
        : { status: 404, etag: null, body: '' }
    if (c.reject) return { status: 400, etag: null, body: '' }
    if (c.body && etag !== `"${c.version}"`) return { status: 412, etag: null, body: '' }
    c.body = next
    return { status: 200, etag: `"${++c.version}"`, body: '' }
  }
  return c
}
function device(c) {
  let key = null
  return createSurfE2ee({
    request: c.request,
    load: async () => key,
    save: async (k) => void (key = k),
    clear: async () => void (key = null)
  })
}

test('enabling rewrites the plaintext copy and a second device joins', async () => {
  const c = cloud(PLAIN)
  const a = device(c)
  assert.equal(await a.status('u'), 'new')
  await a.unlock('u', PASS)
  assert.ok(!c.body.includes('https://'))
  assert.equal((await a.request('u', 'GET')).body, PLAIN)
  const b = device(c)
  assert.equal(await b.status('u'), 'locked')
  await assert.rejects(b.request('u', 'GET'), /şifreli/)
  await assert.rejects(b.unlock('u', 'yanlış parola yanlış'), /açılamadı/)
  await b.unlock('u', PASS)
  assert.equal((await b.request('u', 'GET')).body, PLAIN)
  await b.request('u', 'PUT', PLAIN, `"${c.version}"`)
  assert.ok(parseSurfEnvelope(c.body))
})

test('a server without envelope support changes nothing and stores no key', async () => {
  const c = cloud(PLAIN)
  c.reject = true
  const a = device(c)
  await assert.rejects(a.unlock('u', PASS), /kabul etmedi/)
  assert.equal(c.body, PLAIN)
  assert.equal((await a.request('u', 'GET')).body, PLAIN)
})

test('first upload on an empty cloud is encrypted', async () => {
  const c = cloud('')
  const a = device(c)
  await a.unlock('u', PASS)
  assert.equal(await a.status('u'), 'on')
  await a.request('u', 'PUT', PLAIN)
  assert.ok(parseSurfEnvelope(c.body))
})

test('plaintext injected after encryption is refused', async () => {
  const c = cloud(PLAIN)
  const a = device(c)
  await a.unlock('u', PASS)
  c.body = PLAIN
  await assert.rejects(a.request('u', 'GET'), /şifresiz/)
})

test('tampering and another account fail to open', () => {
  const k = {
    accountId: 'u',
    key: Buffer.alloc(32, 7).toString('base64'),
    salt: 'x',
    iterations: 600000,
    sealed: true
  }
  const e = JSON.parse(sealSurfState(PLAIN, k))
  assert.equal(openSurfState(e, k), PLAIN)
  assert.throws(() => openSurfState(e, { ...k, accountId: 'other' }))
  const data = Buffer.from(e.data, 'base64')
  data[0] ^= 1
  assert.throws(() => openSurfState({ ...e, data: data.toString('base64') }, k))
})

test('short passphrase is refused; reset replaces a forgotten one', async () => {
  const c = cloud(PLAIN)
  await assert.rejects(device(c).unlock('u', 'kısa'), /12/)
  await device(c).unlock('u', PASS)
  const b = device(c)
  await b.reset('u', 'yepyeni bir parola', PLAIN)
  assert.equal((await b.request('u', 'GET')).body, PLAIN)
  await assert.rejects(device(c).unlock('u', PASS), /açılamadı/)
})
