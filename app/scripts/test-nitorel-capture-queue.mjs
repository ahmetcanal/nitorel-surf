import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  computeRetryDelayMs,
  enqueueCaptureItem,
  getDueCaptureItems,
  isTransientCaptureError,
  parseCaptureQueueJson,
  recordCaptureAttemptFailure,
  removeCaptureItem
} from '../src/main/nitorelCaptureQueuePolicy.ts'

test('isTransientCaptureError separates network outages from auth and validation failures', () => {
  for (const transient of [
    'http_0',
    'http_502',
    'http_503',
    'http_504',
    'http_429',
    'Error: ERR_INTERNET_DISCONNECTED',
    'TypeError: fetch failed',
    'Error: Unexpected Nitorel bridge page',
    'Error: Nitorel session check failed: http_0 TypeError: fetch failed'
  ]) {
    assert.equal(isTransientCaptureError(transient), true, transient)
  }

  for (const permanent of [
    'http_400',
    'http_401',
    'http_403',
    'http_404',
    'http_422',
    'not_a_web_page',
    'empty',
    'non_json_response_http_200: SyntaxError',
    ''
  ]) {
    assert.equal(isTransientCaptureError(permanent), false, permanent)
  }
})

test('enqueueCaptureItem deduplicates by operation id or Marks URL and enforces cap', () => {
  const base = {
    id: '1',
    payload: { kind: 'marks', url: 'https://example.com/a', note: 'first' },
    createdAt: 1000,
    attempts: 1,
    nextAttemptAt: 2000
  }
  const updated = {
    id: '2',
    payload: { kind: 'marks', url: 'https://example.com/a', note: 'second' },
    createdAt: 1500,
    attempts: 1,
    nextAttemptAt: 2500
  }
  const q1 = enqueueCaptureItem([base], updated, 10)
  assert.equal(q1.length, 1)
  assert.equal(q1[0].id, '2')
  assert.equal(q1[0].payload.note, 'second')

  let capped = []
  for (let i = 0; i < 5; i++) {
    capped = enqueueCaptureItem(
      capped,
      {
        id: `d-${i}`,
        payload: { kind: 'dump', text: `note ${i}`, operationId: `op-${i}` },
        createdAt: i,
        attempts: 1,
        nextAttemptAt: i + 100
      },
      3
    )
  }
  assert.deepEqual(
    capped.map((x) => x.id),
    ['d-2', 'd-3', 'd-4']
  )
})

test('backoff, due filtering, retry drop and JSON parsing behave deterministically', () => {
  assert.equal(computeRetryDelayMs(1), 30_000)
  assert.equal(computeRetryDelayMs(2), 60_000)
  assert.ok(computeRetryDelayMs(20) <= 15 * 60_000)

  const item = {
    id: 'q1',
    payload: { kind: 'day', text: 'hello', date: '2026-12-16', entryId: 'e1' },
    createdAt: 1000,
    attempts: 1,
    nextAttemptAt: 5000
  }
  assert.equal(getDueCaptureItems([item], 4999).length, 0)
  assert.equal(getDueCaptureItems([item], 5000).length, 1)

  const failedOnce = recordCaptureAttemptFailure([item], 'q1', 'http_503', 10_000, 3)
  assert.equal(failedOnce.dropped, false)
  assert.equal(failedOnce.queue[0].attempts, 2)
  assert.equal(failedOnce.queue[0].nextAttemptAt, 10_000 + 60_000)

  const failedMax = recordCaptureAttemptFailure(failedOnce.queue, 'q1', 'http_503', 80_000, 3)
  assert.equal(failedMax.dropped, true)
  assert.equal(failedMax.queue.length, 0)

  assert.equal(removeCaptureItem([item], 'q1').length, 0)

  const roundTrip = parseCaptureQueueJson(JSON.stringify([item, { bad: true }]))
  assert.equal(roundTrip.length, 1)
  assert.equal(roundTrip[0].id, 'q1')
  assert.deepEqual(parseCaptureQueueJson('{corrupt'), [])
})
