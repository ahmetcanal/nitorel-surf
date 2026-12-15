import assert from 'node:assert/strict'
import { test } from 'node:test'
import { normalizeGlanceUrl } from '../src/main/glancePolicy.ts'
import {
  OAUTH2_ENDPOINTS,
  buildAuthorizeUrl,
  buildRevokePayloads,
  buildTokenForm,
  parseCallbackRedirect
} from '../src/main/nitorelOAuthPolicy.ts'
import {
  clampSplitRatio,
  closeSplitState,
  loadSplitRatio,
  openSplitState,
  reconcileSplitState
} from '../src/renderer/Core/stores/splitViewModel.ts'
import {
  addWorkspace,
  assignTabWorkspace,
  createDefaultWorkspacesState,
  getTabWorkspaceId,
  isTabInActiveWorkspace,
  loadWorkspacesState,
  pruneClosedTabsInState,
  removeWorkspaceFromState
} from '../src/renderer/Core/stores/workspacesModel.ts'
import {
  filterPaletteCommands,
  parsePaletteQuery
} from '../src/renderer/Core/components/NavigationBar/commandPalette.ts'
import { mapVisibleIndexToFull } from '../src/renderer/Core/components/Tabs/TabsList/dndIndex.ts'

const memoryStorage = (initial = {}) => {
  const data = new Map(Object.entries(initial))
  return { getItem: (k) => (data.has(k) ? data.get(k) : null), setItem: (k, v) => data.set(k, v) }
}

test('Glance only accepts plain http(s) URLs without credentials or control characters', () => {
  assert.equal(normalizeGlanceUrl('https://example.com/a?b=1'), 'https://example.com/a?b=1')
  assert.equal(normalizeGlanceUrl(' http://localhost:3000/ '), 'http://localhost:3000/')
  for (const bad of [
    'javascript:alert(1)',
    'file:///etc/passwd',
    'surf://surf/notebook',
    'https://user:pass@example.com/',
    'https://example.com/\nx',
    'not a url',
    '',
    42,
    null,
    'https://example.com/' + 'a'.repeat(5000)
  ])
    assert.equal(normalizeGlanceUrl(bad), null, String(bad).slice(0, 40))
})

test('OAuth 2.1 uses the provider endpoints with PKCE and no default audience', () => {
  assert.match(OAUTH2_ENDPOINTS.authorize, /\/api\/auth\/oauth2\/authorize$/)
  assert.match(OAUTH2_ENDPOINTS.token, /\/api\/auth\/oauth2\/token$/)
  assert.match(OAUTH2_ENDPOINTS.revoke, /\/api\/auth\/oauth2\/revoke$/)
  assert.ok(!Object.values(OAUTH2_ENDPOINTS).some((u) => u.includes('/api/auth/mcp/')))

  const url = new URL(buildAuthorizeUrl({ clientId: 'c1', state: 's1', codeChallenge: 'x' }))
  assert.equal(url.searchParams.get('code_challenge_method'), 'S256')
  assert.equal(url.searchParams.get('response_type'), 'code')
  assert.equal(url.searchParams.get('resource'), null)
  const bound = new URL(
    buildAuthorizeUrl({ clientId: 'c1', state: 's1', codeChallenge: 'x', resource: 'https://r' })
  )
  assert.equal(bound.searchParams.get('resource'), 'https://r')

  assert.deepEqual(buildTokenForm({ a: '1' }), { a: '1' })
  assert.deepEqual(buildTokenForm({ a: '1' }, 'https://r'), { a: '1', resource: 'https://r' })
})

test('OAuth callback checks redirect, state and issuer', () => {
  const cb = 'http://127.0.0.1:47824/surf-callback'
  assert.deepEqual(parseCallbackRedirect('https://example.com/?code=1', 's'), { matched: false })
  assert.deepEqual(parseCallbackRedirect(`${cb}?code=abc&state=s`, 's'), {
    matched: true,
    ok: true,
    code: 'abc'
  })
  assert.equal(parseCallbackRedirect(`${cb}?code=abc&state=t`, 's').ok, false)
  assert.equal(
    parseCallbackRedirect(`${cb}?code=abc&state=s&iss=https://evil.example`, 's').ok,
    false
  )
  assert.equal(
    parseCallbackRedirect(`${cb}?code=abc&state=s&iss=https://auth.nitorel.com`, 's').ok,
    true
  )
  assert.deepEqual(parseCallbackRedirect(`${cb}?error=access_denied&state=s`, 's'), {
    matched: true,
    ok: false,
    error: 'access_denied'
  })
  assert.equal(parseCallbackRedirect(`${cb}?code=abc&state=s#frag`, 's').ok, false)
})

test('sign-out revokes refresh token first, then access token', () => {
  assert.deepEqual(
    buildRevokePayloads({ clientId: 'c', refreshToken: 'r', accessToken: 'a' }).map(
      (p) => p.token_type_hint
    ),
    ['refresh_token', 'access_token']
  )
  assert.deepEqual(buildRevokePayloads({ clientId: 'c', refreshToken: null, accessToken: ' ' }), [])
})

test('split view keeps two distinct tabs and clamps the divider', () => {
  assert.equal(clampSplitRatio(10), 25)
  assert.equal(clampSplitRatio(90), 75)
  assert.equal(clampSplitRatio(Number.NaN), 50)
  assert.equal(loadSplitRatio(memoryStorage({ 'nitorel-split-ratio-v1': '62.34' })), 62.3)

  const base = { secondaryTabId: null, ratio: 50 }
  assert.equal(openSplitState(base, 'a', 'a'), base)
  const open = openSplitState(base, 'a', 'b')
  assert.equal(open.secondaryTabId, 'b')
  assert.equal(closeSplitState(open).secondaryTabId, null)
  assert.equal(reconcileSplitState(open, ['a'], 'a').secondaryTabId, null)
  assert.equal(reconcileSplitState(open, ['a', 'b'], 'b').secondaryTabId, null)
  assert.equal(reconcileSplitState(open, ['a', 'b'], 'a'), open)
})

test('workspaces scope unpinned tabs and survive bad storage', () => {
  let state = createDefaultWorkspacesState()
  const [general, research] = state.workspaces
  state = assignTabWorkspace(state, 't1', research.id)
  assert.equal(getTabWorkspaceId(state, 't1'), research.id)
  assert.equal(getTabWorkspaceId(state, 'unknown'), general.id)
  assert.equal(isTabInActiveWorkspace(state, 't1', false), false)
  assert.equal(isTabInActiveWorkspace(state, 't1', true), true)

  const removed = removeWorkspaceFromState(state, research.id)
  assert.equal(getTabWorkspaceId(removed, 't1'), general.id)

  const pruned = pruneClosedTabsInState(state, [])
  assert.deepEqual(pruned.tabWorkspaceMap, {})

  const { state: added, created } = addWorkspace(state, '  Okul  ', 'rose', 'ws-x')
  assert.equal(created?.name, 'Okul')
  assert.equal(added.activeWorkspaceId, 'ws-x')

  assert.deepEqual(loadWorkspacesState(memoryStorage({ 'nitorel-workspaces-v1': '{bad' })), createDefaultWorkspacesState())
  const loaded = loadWorkspacesState(
    memoryStorage({
      'nitorel-workspaces-v1': JSON.stringify({
        workspaces: [{ id: 'a', name: 'A', color: 'nope' }],
        activeWorkspaceId: 'missing',
        tabWorkspaceMap: { t: 'a', u: 'gone' }
      })
    })
  )
  assert.equal(loaded.activeWorkspaceId, 'a')
  assert.equal(loaded.workspaces[0].color, 'amber')
  assert.deepEqual(loaded.tabWorkspaceMap, { t: 'a' })
})

test('command palette ">" prefix and Turkish-aware matching', () => {
  assert.deepEqual(parsePaletteQuery('> Böl'), { commandsOnly: true, needle: 'böl' })
  assert.deepEqual(parsePaletteQuery('İş'), { commandsOnly: false, needle: 'iş' })
  const cmds = [
    { id: 'split', title: 'Yan Yana Böl', subtitle: '', category: 'Görünüm', run: () => {} },
    { id: 'compact', title: 'Kompakt Mod', subtitle: '', keywords: ['zen'], category: 'Görünüm', run: () => {} }
  ]
  assert.deepEqual(filterPaletteCommands(cmds, 'zen').map((c) => c.id), ['compact'])
  assert.deepEqual(filterPaletteCommands(cmds, 'yan böl').map((c) => c.id), ['split'])
  assert.equal(filterPaletteCommands(cmds, '').length, 2)
})

test('drop indexes in a workspace-filtered tab list map to full-list indexes', () => {
  const all = ['p', 'a', 'x', 'b', 'y']
  const visible = ['p', 'a', 'b']
  assert.equal(mapVisibleIndexToFull(all, visible, 0), 0)
  assert.equal(mapVisibleIndexToFull(all, visible, 2), 3)
  assert.equal(mapVisibleIndexToFull(all, visible, 3), 4)
  assert.equal(mapVisibleIndexToFull(all, all, 4), 4)
  assert.equal(mapVisibleIndexToFull(all, [], 0), 5)
})
