import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  parseBridgeFetchAnswer,
  parseNitorelAccountAnswer
} from '../src/main/nitorelMarksPolicy.ts'
import {
  loadSidebarUiState,
  saveSidebarUiState,
  SIDEBAR_UI_STORAGE_KEY
} from '../src/renderer/Core/components/Tabs/sidebarCollectionsTree.ts'
import {
  loadWorkspaceState,
  saveWorkspaceState,
  RESEARCH_DESK_STORAGE_KEY
} from '../src/renderer/Resource/components/researchDeskState.ts'

test('parseBridgeFetchAnswer preserves HTTP status on non-JSON error responses', () => {
  const unauthorized = parseBridgeFetchAnswer(401, 'Unauthorized')
  assert.equal(unauthorized.status, 401)
  assert.equal(unauthorized.body, 'Unauthorized')

  const forbidden = parseBridgeFetchAnswer(403, '<html>Forbidden</html>')
  assert.equal(forbidden.status, 403)
  assert.equal(forbidden.body, '<html>Forbidden</html>')

  const gateway = parseBridgeFetchAnswer(502, '<html>Bad Gateway</html>')
  assert.equal(gateway.status, 502)
  assert.equal(gateway.body, '<html>Bad Gateway</html>')
})

test('parseBridgeFetchAnswer fails loudly when a 2xx response is not valid JSON', () => {
  const html200 = parseBridgeFetchAnswer(200, '<!doctype html><html>Login</html>')
  assert.equal(html200.status, 0)
  assert.match(String(html200.body), /^non_json_response_http_200:/)

  const empty204 = parseBridgeFetchAnswer(204, '')
  assert.deepEqual(empty204, { status: 204, body: null })

  const validJson = parseBridgeFetchAnswer(200, '{"ok":true}')
  assert.deepEqual(validJson, { status: 200, body: { ok: true } })
})

test('parseNitorelAccountAnswer distinguishes explicit signed-out from server and parse failures', () => {
  assert.equal(parseNitorelAccountAnswer(parseBridgeFetchAnswer(401, 'Unauthorized')), null)
  assert.equal(parseNitorelAccountAnswer(parseBridgeFetchAnswer(403, '<html>Denied</html>')), null)
  assert.equal(parseNitorelAccountAnswer(parseBridgeFetchAnswer(200, '{"user":null}')), null)

  assert.deepEqual(
    parseNitorelAccountAnswer(
      parseBridgeFetchAnswer(200, '{"user":{"id":"u1","email":"a@nitorel.com"}}')
    ),
    { id: 'u1', email: 'a@nitorel.com' }
  )

  assert.throws(
    () => parseNitorelAccountAnswer(parseBridgeFetchAnswer(502, '<html>Bad Gateway</html>')),
    /http_502/
  )
  assert.throws(
    () => parseNitorelAccountAnswer({ status: 0, body: 'TypeError: fetch failed' }),
    /http_0/
  )
  assert.throws(
    () => parseNitorelAccountAnswer(parseBridgeFetchAnswer(200, '<html>Unexpected</html>')),
    /non_json_response_http_200/
  )
})

test('sidebar and research desk storage helpers surface write failures instead of swallowing them', () => {
  const quotaStorage = {
    getItem: () => null,
    setItem: () => {
      throw new Error('QuotaExceededError')
    }
  }

  assert.throws(
    () => saveSidebarUiState(loadSidebarUiState(quotaStorage), quotaStorage),
    /QuotaExceededError/
  )
  assert.throws(
    () => saveWorkspaceState(loadWorkspaceState(quotaStorage), quotaStorage),
    /QuotaExceededError/
  )

  const corruptStorage = {
    getItem: (key) =>
      key === SIDEBAR_UI_STORAGE_KEY || key === RESEARCH_DESK_STORAGE_KEY ? '{corrupt' : null
  }
  const origError = console.error
  const logged = []
  console.error = (...args) => logged.push(args)
  try {
    loadSidebarUiState(corruptStorage)
    loadWorkspaceState(corruptStorage)
  } finally {
    console.error = origError
  }
  assert.equal(logged.length, 2)
})
