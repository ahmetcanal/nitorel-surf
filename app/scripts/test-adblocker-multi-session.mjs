import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  ADBLOCKER_INJECT_COSMETIC_CHANNEL,
  ADBLOCKER_MUTATION_OBSERVER_CHANNEL,
  AdblockerSessionController
} from '../src/main/adblockerSessions.ts'

function createStrictIpcMain() {
  const handlers = new Map()
  return {
    handlers,
    handle(channel, listener) {
      if (handlers.has(channel)) {
        throw new Error(`Attempted to register a second handler for '${channel}'`)
      }
      handlers.set(channel, listener)
    },
    removeHandler(channel) {
      handlers.delete(channel)
    }
  }
}

function createFakeSession(initialPreloads = []) {
  let preloads = [...initialPreloads]
  return {
    getPreloads() {
      return [...preloads]
    },
    setPreloads(next) {
      preloads = [...next]
    }
  }
}

test('enabling adblocker across main, incognito, and workspace sessions registers cosmetic IPC once', () => {
  const ipc = createStrictIpcMain()
  const controller = new AdblockerSessionController(ipc)

  const horizon = createFakeSession(['/existing/preload.js'])
  const incognito = createFakeSession()
  const workspace = createFakeSession()

  const removed = []
  const makeHooks = (name) => () => ({
    removeBeforeRequest: () => removed.push(`${name}:beforeRequest`),
    removeHeadersReceived: () => removed.push(`${name}:headersReceived`)
  })

  const injected = []
  const bridge = {
    loadCosmeticFilters: true,
    preloadPath: '/mock/adblocker-preload.js',
    onInjectCosmeticFilters: (_event, url) => {
      injected.push(url)
    },
    onIsMutationObserverEnabled: () => false
  }

  assert.equal(controller.enable('persist:horizon', horizon, makeHooks('horizon'), bridge), true)
  assert.equal(controller.enable('incognito-uuid-1', incognito, makeHooks('incognito'), bridge), true)
  assert.equal(
    controller.enable('persist:nitorel-workspace-work', workspace, makeHooks('workspace'), bridge),
    true
  )
  // Idempotent repeat enable must be a no-op.
  assert.equal(controller.enable('incognito-uuid-1', incognito, makeHooks('dup'), bridge), false)

  assert.equal(controller.activeCount(), 3)
  assert.equal(controller.hasCosmeticIpcRegistered(), true)
  assert.equal(ipc.handlers.size, 2)
  assert.deepEqual(horizon.getPreloads(), ['/existing/preload.js', '/mock/adblocker-preload.js'])
  assert.deepEqual(incognito.getPreloads(), ['/mock/adblocker-preload.js'])
  assert.deepEqual(workspace.getPreloads(), ['/mock/adblocker-preload.js'])

  // Closing incognito removes only incognito's preload & hooks; shared IPC stays alive for main & workspace.
  assert.equal(controller.disable('incognito-uuid-1'), true)
  assert.equal(controller.isEnabled('incognito-uuid-1'), false)
  assert.equal(controller.isEnabled('persist:horizon'), true)
  assert.deepEqual(incognito.getPreloads(), [])
  assert.deepEqual(horizon.getPreloads(), ['/existing/preload.js', '/mock/adblocker-preload.js'])
  assert.deepEqual(removed, ['incognito:beforeRequest', 'incognito:headersReceived'])
  assert.equal(controller.hasCosmeticIpcRegistered(), true)
  assert.equal(ipc.handlers.size, 2)

  // Cosmetic IPC ignores disabled sessions while still serving active sessions.
  const injectHandler = ipc.handlers.get(ADBLOCKER_INJECT_COSMETIC_CHANNEL)
  injectHandler({ sender: { session: incognito } }, 'https://disabled.example')
  injectHandler({ sender: { session: horizon } }, 'https://active.example')
  assert.deepEqual(injected, ['https://active.example'])

  const mutationHandler = ipc.handlers.get(ADBLOCKER_MUTATION_OBSERVER_CHANNEL)
  assert.equal(mutationHandler({ sender: { session: incognito } }), false)

  // Disabling the remaining sessions releases the shared IPC handlers cleanly.
  assert.equal(controller.disable('persist:nitorel-workspace-work'), true)
  assert.equal(controller.hasCosmeticIpcRegistered(), true)
  assert.equal(controller.disable('persist:horizon'), true)
  assert.equal(controller.hasCosmeticIpcRegistered(), false)
  assert.equal(ipc.handlers.size, 0)
  assert.deepEqual(horizon.getPreloads(), ['/existing/preload.js'])

  // Re-enabling after full teardown works cleanly.
  assert.equal(controller.enable('persist:horizon', horizon, makeHooks('horizon2'), bridge), true)
  assert.equal(controller.hasCosmeticIpcRegistered(), true)
  assert.equal(ipc.handlers.size, 2)
})

test('source wiring uses AdblockerSessionController and never calls single-session BlockingContext helpers', () => {
  const adblockSrc = readFileSync(new URL('../src/main/adblocker.ts', import.meta.url), 'utf8')
  const incSrc = readFileSync(new URL('../src/main/incognitoWindow.ts', import.meta.url), 'utf8')

  assert.match(adblockSrc, /new AdblockerSessionController\(ipcMain\)/)
  assert.doesNotMatch(adblockSrc, /enableBlockingInSession\s*\(/)
  assert.doesNotMatch(adblockSrc, /disableBlockingInSession\s*\(/)
  assert.match(incSrc, /try\s*\{\s*setAdblockerState\(partition, true, \{ persist: false \}\)/)
})
