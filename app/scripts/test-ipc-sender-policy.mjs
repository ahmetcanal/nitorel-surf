import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  isTopFrame,
  isResourceDocument,
  isCoreDocument,
  isOverlayDocument,
  isExpectedDocument
} from '../src/main/ipcSenderPolicy.ts'

test('subframes and other renderer processes are not main frames', () => {
  const main = { processId: 1, routingId: 2, url: 'surf-internal://Core/Core/core.html' }
  assert.equal(isTopFrame(main, { ...main }), true)
  assert.equal(isTopFrame({ ...main, routingId: 3 }, main), false)
  assert.equal(isTopFrame({ ...main, processId: 2 }, main), false)
  assert.equal(isTopFrame(null, main), false)
})

test('resource documents use exact scheme, host and route', () => {
  for (const url of [
    'surf://surf/resource/abc',
    'surf://surf/notebook',
    'surf://surf/notebook/',
    'surf://surf/notebook/abc?view=1'
  ])
    assert.equal(isResourceDocument(url), true, url)
  for (const url of [
    'https://surf/resource/abc',
    'surf://surf.example/resource/abc',
    'surf://surf/notebookevil/abc',
    'surf://surf/resource/abc/raw',
    'surf://surf/resource/abc?raw=1',
    'surf://surf/resource/a%2Fb',
    'surf://surf/resource/',
    'bad'
  ])
    assert.equal(isResourceDocument(url), false, url)
})

test('settings IPC binds to the exact document and allows tab query parameters', () => {
  const expected = 'file:///app/out/renderer/Settings/settings.html'
  assert.equal(isExpectedDocument(expected + '?tab=privacy', expected), true)
  assert.equal(isExpectedDocument('https://example.com/Settings/settings.html', expected), false)
  assert.equal(isExpectedDocument(expected + '.evil', expected), false)
  assert.equal(
    isExpectedDocument(
      'file:///c:/Users/Ahmet/AppData/Local/Programs/Nitorel%20Surf/resources/app.asar/out/renderer/Settings/settings.html?tab=nitorel',
      'file:///C:/Users/Ahmet/AppData/Local/Programs/Nitorel%20Surf/resources/app.asar/out/renderer/Settings/settings.html'
    ),
    true
  )
})

test('core IPC only accepts the actual application document', () => {
  assert.equal(isCoreDocument('surf-internal://Core/Core/core.html'), true)
  for (const url of [
    'https://core/Core/core.html',
    'surf-internal://core.example/Core/core.html',
    'surf-internal://Core/Overlay/overlay.html',
    'surf://core/Core/core.html'
  ])
    assert.equal(isCoreDocument(url), false, url)
})

test('overlay IPC only accepts the exact overlay document and rejects web pages', () => {
  assert.equal(isOverlayDocument('surf-internal://Core/Overlay/overlay.html'), true)
  assert.equal(
    isOverlayDocument('surf-internal://Core/Overlay/overlay.html?overlayId=selection-capture'),
    true
  )
  for (const url of [
    'https://example.com/Overlay/overlay.html',
    'surf-internal://Core/Core/core.html',
    'surf-internal://core.evil/Overlay/overlay.html',
    'http://nitorel.surf'
  ])
    assert.equal(isOverlayDocument(url), false, url)
})
