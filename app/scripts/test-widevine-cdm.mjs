import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

import { prepareWidevineCdm } from '../src/main/widevineCdm.ts'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')

test('returns unsupported-runtime cleanly on stock Electron without components API', async () => {
  const result = await prepareWidevineCdm(undefined)
  assert.equal(result.status, 'unsupported-runtime')
})

test('resolves ready with component status when ECS components.whenReady succeeds', async () => {
  let called = false
  const result = await prepareWidevineCdm({
    whenReady: async () => {
      called = true
    },
    status: () => ({
      widevinecdm: { status: 'ready', version: '4.10.2891.0' }
    })
  })
  assert.equal(called, true)
  assert.equal(result.status, 'ready')
  assert.equal(result.componentsStatus?.widevinecdm?.version, '4.10.2891.0')
})

test('catches network/CDM errors without rejecting or blocking browser startup', async () => {
  const warnings = []
  const result = await prepareWidevineCdm(
    {
      whenReady: async () => {
        throw new Error('ERR_INTERNET_DISCONNECTED')
      },
      status: () => ({
        widevinecdm: { status: 'failed', error: { code: 'NET_ERR' } }
      })
    },
    {
      logger: {
        info(...args) {
          void args
        },
        warn(...args) {
          warnings.push(args.join(' '))
        }
      }
    }
  )
  assert.equal(result.status, 'error')
  assert.match(result.error ?? '', /ERR_INTERNET_DISCONNECTED/)
  assert.equal(warnings.length, 1)
})

test('returns timeout cleanly if ECS component download stalls', async () => {
  // prepareWidevineCdm unrefs its timeout so it never keeps the app alive. In this test that
  // timer is the only pending work, so node --test ended the file before it fired and
  // cancelled this test and the next. Hold the event loop open until the result arrives.
  const keepAlive = setInterval(() => {}, 1_000)
  try {
    const result = await prepareWidevineCdm(
      {
        whenReady: () => new Promise(() => {})
      },
      { timeoutMs: 25 }
    )
    assert.equal(result.status, 'timeout')
  } finally {
    clearInterval(keepAlive)
  }
})

test('main entry invokes prepareWidevineCdm non-blockingly and never sideloads CDMs', () => {
  const indexSrc = fs.readFileSync(path.join(ROOT, 'app/src/main/index.ts'), 'utf8')
  const cdmSrc = fs.readFileSync(path.join(ROOT, 'app/src/main/widevineCdm.ts'), 'utf8')
  assert.match(indexSrc, /void prepareWidevineCdm\(/)
  assert.doesNotMatch(cdmSrc, /widevine-cdm-path|no-sandbox|disable-web-security/i)
})
