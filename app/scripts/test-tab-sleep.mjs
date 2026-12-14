import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import test from 'node:test'

import {
  canManuallySleepTab,
  canSleepTab,
  DEFAULT_TAB_SLEEP_MINUTES,
  normalizeTabSleepMinutes,
  TAB_SLEEP_MINUTE_OPTIONS
} from '../../packages/services/src/lib/tabs/tabLifecycle.ts'

const ROOT = resolve(import.meta.dirname, '..', '..')

const ordinaryProtection = {
  pinned: false,
  mounted: true,
  externalPage: true,
  protectedView: false,
  loading: false,
  mediaReported: false,
  formActivityObserved: false,
  mediaActivityObserved: false,
  pendingDownload: false,
  pendingAIWork: false
}

test('normalizeTabSleepMinutes accepts valid options and falls back to default', () => {
  assert.deepEqual(TAB_SLEEP_MINUTE_OPTIONS, [0, 15, 30, 60])
  assert.equal(normalizeTabSleepMinutes(0), 0)
  assert.equal(normalizeTabSleepMinutes(15), 15)
  assert.equal(normalizeTabSleepMinutes(30), 30)
  assert.equal(normalizeTabSleepMinutes(60), 60)
  assert.equal(normalizeTabSleepMinutes(undefined), DEFAULT_TAB_SLEEP_MINUTES)
  assert.equal(normalizeTabSleepMinutes(-5), DEFAULT_TAB_SLEEP_MINUTES)
  assert.equal(normalizeTabSleepMinutes(45), DEFAULT_TAB_SLEEP_MINUTES)
  assert.equal(normalizeTabSleepMinutes('30'), DEFAULT_TAB_SLEEP_MINUTES)
})

test('canSleepTab only allows sleeping idle ordinary external tabs when enabled', () => {
  const thirtyMin = 30 * 60_000

  assert.deepEqual(
    canSleepTab({ state: 'background', idleMs: thirtyMin }, ordinaryProtection, {
      enabled: true,
      idleThresholdMs: thirtyMin
    }),
    { canSleep: true, reasons: [] }
  )

  // Disabled memory saver never sleeps tabs
  const disabled = canSleepTab({ state: 'background', idleMs: thirtyMin * 4 }, ordinaryProtection, {
    enabled: false,
    idleThresholdMs: thirtyMin
  })
  assert.equal(disabled.canSleep, false)
  assert.ok(disabled.reasons.includes('disabled'))

  // Not idle long enough
  const tooSoon = canSleepTab({ state: 'background', idleMs: thirtyMin - 1 }, ordinaryProtection, {
    enabled: true,
    idleThresholdMs: thirtyMin
  })
  assert.equal(tooSoon.canSleep, false)
  assert.ok(tooSoon.reasons.includes('not-idle-long-enough'))

  // Selected or unobserved tabs never sleep
  assert.equal(
    canSleepTab({ state: 'selected', idleMs: 0 }, ordinaryProtection, {
      enabled: true,
      idleThresholdMs: thirtyMin
    }).canSleep,
    false
  )
  assert.equal(
    canSleepTab({ state: 'unobserved', idleMs: null }, ordinaryProtection, {
      enabled: true,
      idleThresholdMs: thirtyMin
    }).canSleep,
    false
  )
})

test('canSleepTab protects pinned, internal, loading, media, form, download, and AI-active tabs', () => {
  const thirtyMin = 30 * 60_000
  const cases = [
    ['pinned', { pinned: true }],
    ['not-mounted', { mounted: false }],
    ['not-external-page', { externalPage: false }],
    ['protected-view', { protectedView: true }],
    ['loading', { loading: true }],
    ['media-reported', { mediaReported: true }],
    ['form-activity', { formActivityObserved: true }],
    ['media-activity', { mediaActivityObserved: true }],
    ['pending-download', { pendingDownload: true }],
    ['pending-ai-work', { pendingAIWork: true }]
  ]

  for (const [reason, override] of cases) {
    const decision = canSleepTab(
      { state: 'background', idleMs: thirtyMin * 2 },
      { ...ordinaryProtection, ...override },
      { enabled: true, idleThresholdMs: thirtyMin }
    )
    assert.equal(decision.canSleep, false, `expected ${reason} to block tab sleep`)
    assert.ok(decision.reasons.includes(reason), `expected reason ${reason}`)
  }
})

test('canManuallySleepTab permits ordinary background web tabs and blocks protected ones', () => {
  assert.deepEqual(canManuallySleepTab(ordinaryProtection), { canSleep: true, reasons: [] })
  assert.equal(canManuallySleepTab({ ...ordinaryProtection, pinned: true }).canSleep, false)
  assert.equal(canManuallySleepTab({ ...ordinaryProtection, externalPage: false }).canSleep, false)
  assert.equal(canManuallySleepTab({ ...ordinaryProtection, mediaReported: true }).canSleep, false)
  assert.equal(canManuallySleepTab({ ...ordinaryProtection, loading: true }).canSleep, false)
})

test('OverlayManager disables warm overlay pooling when memory_saver is enabled', () => {
  const src = readFileSync(
    resolve(ROOT, 'packages/services/src/lib/views/overlayManager.ts'),
    'utf8'
  )
  assert.match(src, /settings\.memory_saver === true/)
  assert.match(src, /setPoolEnabled\(!memorySaver\)/)
  assert.match(src, /window\.removeEventListener\('click', this\.onWindowClick\)/)
})
