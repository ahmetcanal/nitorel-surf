import assert from 'node:assert/strict'
import { test } from 'node:test'
import { routingHost, normalizeRoutingState, resolveWorkspaceRoute, putWorkspaceRoute, loadRoutingState, ROUTING_STORAGE_KEY } from '../src/renderer/Core/stores/workspaceRoutingModel.ts'
const ids = ['work', 'research']
const rules = normalizeRoutingState({ rules: [{host: 'github.com', workspaceId: 'work'}, {host: 'docs.github.com', workspaceId: 'research'}] })
test('only valid HTTP(S) URLs without credentials, canonical domain', () => {
  assert.equal(routingHost('https://GitHub.COM:443/path'), 'github.com')
  assert.equal(routingHost('https://örnek.com/'), 'xn--rnek-4qa.com')
  for (const url of ['surf://notebook', 'file:///tmp/a', 'javascript:alert(1)', 'https://user:pass@github.com', 'https://github.com/\n']) assert.equal(routingHost(url), null)
})
test('exact domain or subdomain, longest match, no suffix impersonation', () => {
  assert.equal(resolveWorkspaceRoute(rules, 'https://github.com/x', ids), 'work')
  assert.equal(resolveWorkspaceRoute(rules, 'https://docs.github.com/x', ids), 'research')
  assert.equal(resolveWorkspaceRoute(rules, 'https://api.github.com/x', ids), 'work')
  assert.equal(resolveWorkspaceRoute(rules, 'https://notgithub.com', ids), null)
  assert.equal(resolveWorkspaceRoute(rules, 'https://github.com.evil.test', ids), null)
})
test('disabled and deleted workspace rules are ignored', () => {
  assert.equal(resolveWorkspaceRoute({...rules, enabled: false}, 'https://github.com', ids), null)
  assert.equal(resolveWorkspaceRoute(rules, 'https://docs.github.com', ['work']), 'work')
  assert.equal(resolveWorkspaceRoute(rules, 'https://github.com', ['research']), null)
})
test('upsert is deterministic; invalid persisted data is sanitized', () => {
  const changed = putWorkspaceRoute(rules, 'github.com', 'research')
  assert.equal(changed.rules.length, 2)
  assert.equal(resolveWorkspaceRoute(changed, 'https://github.com', ids), 'research')
  assert.equal(putWorkspaceRoute(changed, 'github.com/path', 'work'), changed)
  assert.deepEqual(loadRoutingState({getItem: () => 'bad JSON'}), {enabled:true,rules:[]})
  assert.deepEqual(loadRoutingState({getItem: (key) => key === ROUTING_STORAGE_KEY ? JSON.stringify(changed) : null}), changed)
})
