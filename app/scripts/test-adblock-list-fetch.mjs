import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import {
  ADBLOCK_RETRY_DELAYS_MS,
  answerListFetch,
  isAdblockListUrl,
  isListFetchRequest
} from '../src/main/adblockListFetch.ts'
import { createBridgedFetch } from '../src/main/adblockBridgedFetch.ts'

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8')
const LIST =
  'https://raw.githubusercontent.com/ghostery/adblocker/master/packages/adblocker/assets/easylist/easylist.txt'

test('only Ghostery filter lists can be downloaded for the worker', () => {
  assert.equal(isAdblockListUrl(LIST), true)
  assert.equal(
    isAdblockListUrl(
      'https://raw.githubusercontent.com/ghostery/adblocker/master/packages/adblocker/assets/ublock-origin/resources.json'
    ),
    true
  )
  for (const bad of [
    'http://raw.githubusercontent.com/ghostery/adblocker/x.txt',
    'https://raw.githubusercontent.com/evil/adblocker/x.txt',
    'https://raw.githubusercontent.com.evil.example/ghostery/adblocker/x.txt',
    'https://user@raw.githubusercontent.com/ghostery/adblocker/x.txt',
    'https://raw.githubusercontent.com/ghostery/adblocker/x.exe',
    'file:///etc/passwd',
    42,
    null
  ]) {
    assert.equal(isAdblockListUrl(bad), false, String(bad))
  }
})

test('the worker fetch bridge round-trips list text and errors', async () => {
  const sent = []
  const bridge = createBridgedFetch((msg) => sent.push(msg))
  const first = bridge.fetch(LIST).then((r) => r.text())
  const second = bridge.fetch(LIST).then((r) => r.text())
  assert.equal(sent.length, 2)
  assert.ok(sent.every(isListFetchRequest))
  bridge.receive({ type: 'fetch-result', id: sent[0].id, text: '||ads.example^' })
  bridge.receive({ type: 'fetch-result', id: sent[1].id, error: 'http_503' })
  assert.equal(await first, '||ads.example^')
  await assert.rejects(second, /http_503/)
  bridge.receive({ type: 'fetch-result', id: 999, text: 'ignored' })
  bridge.receive(null)
})

test('the main process answers list requests through the given downloader only for lists', async () => {
  const calls = []
  const download = async (url) => {
    calls.push(url)
    return { ok: true, status: 200, text: async () => 'rules' }
  }
  assert.deepEqual(await answerListFetch({ type: 'fetch', id: 1, url: LIST }, download), {
    type: 'fetch-result',
    id: 1,
    text: 'rules'
  })
  assert.equal(
    (await answerListFetch({ type: 'fetch', id: 2, url: 'https://example.com/a.txt' }, download)).error,
    'url_not_allowed'
  )
  assert.equal(calls.length, 1)
  const failing = async () => ({ ok: false, status: 404, text: async () => '' })
  assert.equal((await answerListFetch({ type: 'fetch', id: 3, url: LIST }, failing)).error, 'http_404')
  const throwing = async () => {
    throw new Error('offline')
  }
  assert.match((await answerListFetch({ type: 'fetch', id: 4, url: LIST }, throwing)).error, /offline/)
})

test('a failed first build is retried on a growing backoff', () => {
  assert.ok(ADBLOCK_RETRY_DELAYS_MS.length >= 3)
  for (let i = 1; i < ADBLOCK_RETRY_DELAYS_MS.length; i++) {
    assert.ok(ADBLOCK_RETRY_DELAYS_MS[i] > ADBLOCK_RETRY_DELAYS_MS[i - 1])
  }
  const src = read('../src/main/adblocker.ts')
  assert.match(src, /scheduleFirstBuildRetry\(0\)/)
  assert.match(src, /net\.fetch\(url\)/)
  const worker = read('../src/main/workers/adblockEngine.ts')
  assert.match(worker, /createBridgedFetch/)
  assert.doesNotMatch(worker, /globalThis\.fetch/)
})
