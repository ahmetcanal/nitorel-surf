import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { test } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'

import { showWhenReady } from '../src/main/showWhenReady.ts'

const GRACE = 20
const setup = () => {
  const window = new EventEmitter()
  window.webContents = new EventEmitter()
  window.destroyed = false
  window.isDestroyed = () => window.destroyed
  let shown = 0
  showWhenReady(window, () => shown++, GRACE)
  return { window, shown: () => shown }
}

test('shows on ready-to-show, and only once', async () => {
  const { window, shown } = setup()
  window.webContents.emit('did-finish-load')
  window.emit('ready-to-show')
  assert.equal(shown(), 1)
  await sleep(GRACE * 3)
  window.emit('ready-to-show')
  assert.equal(shown(), 1)
})

test('shows a loaded window whose first paint never comes', async () => {
  const { window, shown } = setup()
  window.webContents.emit('did-finish-load')
  assert.equal(shown(), 0)
  await sleep(GRACE * 3)
  assert.equal(shown(), 1)
  window.emit('ready-to-show')
  assert.equal(shown(), 1)
})

test('never touches a window that was closed first', async () => {
  const { window, shown } = setup()
  window.webContents.emit('did-finish-load')
  window.destroyed = true
  window.emit('closed')
  await sleep(GRACE * 3)
  assert.equal(shown(), 0)
})
