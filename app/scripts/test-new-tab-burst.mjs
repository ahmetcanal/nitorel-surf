import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createNewTabBurstGuard } from '../../packages/services/src/lib/tabs/newTabBurst.ts'

function setup() {
  let time = 0
  let opened = 0
  const guard = createNewTabBurstGuard(() => time)
  return {
    press: (at, scope = 'a') => {
      time = at
      return guard(scope, async () => ++opened)
    },
    opened: () => opened
  }
}

test('a held key (250 ms delay, 25 ms repeat) opens one tab', async () => {
  const t = setup()
  await t.press(0)
  for (let at = 250; at < 2000; at += 25) await t.press(at)
  assert.equal(t.opened(), 1)
})

test('requests arriving while a tab is still being created are dropped', async () => {
  const t = setup()
  const first = t.press(0)
  const second = t.press(5000)
  await Promise.all([first, second])
  assert.equal(t.opened(), 1)
})

test('deliberate presses and other workspaces still open tabs', async () => {
  const t = setup()
  await t.press(0)
  await t.press(400)
  await t.press(410, 'b')
  assert.equal(t.opened(), 3)
})

test('a failed open does not leave the guard stuck', async () => {
  let time = 0
  const guard = createNewTabBurstGuard(() => time)
  await assert.rejects(guard('a', async () => Promise.reject(new Error('x'))))
  time = 1000
  assert.equal(await guard('a', async () => 'ok'), 'ok')
})
