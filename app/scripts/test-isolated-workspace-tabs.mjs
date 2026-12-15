import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { WorkspaceTabs, MAX_WORKSPACE_TABS } from '../src/main/workspaceTabsModel.ts'
const read = path => readFileSync(new URL(path, import.meta.url), 'utf8')
test('tabs are scoped to their owning registry', () => {
  const a = new WorkspaceTabs(), b = new WorkspaceTabs()
  a.add(1, 'one'); b.add(2, 'two')
  assert.equal(a.select(2), undefined); assert.equal(b.remove(1), undefined)
  assert.equal(a.activeId, 1); assert.equal(b.activeId, 2)
})
test('switch and close preserve other tabs and choose neighbour', () => {
  const a = new WorkspaceTabs(); a.add(1, 'one'); a.add(2, 'two'); a.add(3, 'three')
  assert.equal(a.select(2), 'two'); assert.equal(a.remove(2), 'two'); assert.equal(a.activeId, 3)
  a.remove(1); assert.equal(a.activeId, 3); a.remove(3); assert.equal(a.activeId, null)
})
test('bounded registry rejects duplicate and invalid identifiers', () => {
  const a = new WorkspaceTabs()
  for (let i = 1; i <= MAX_WORKSPACE_TABS; i++) assert.equal(a.add(i, i), true)
  assert.equal(a.add(17, 17), false); assert.equal(a.add(1, 'duplicate'), false)
  assert.equal(a.add(NaN, 0), false); assert.equal(a.tabs.size, MAX_WORKSPACE_TABS)
})
test('native tabs use only owning persistent session and no privileged preload', () => {
  const src = read('../src/main/incognitoWindow.ts')
  const create = src.slice(src.indexOf('function addWorkspaceTab'), src.indexOf('function closeWorkspaceTab'))
  assert.match(create, /session\.fromPartition\(workspaceSessionPartition\(inst\.workspace\.id\)\)/)
  assert.match(create, /nodeIntegration: false, contextIsolation: true,\s*sandbox: true, webSecurity: true, webviewTag: false/)
  assert.doesNotMatch(create, /preload:|persist:horizon/)
  assert.match(src, /if \(workspace\) addWorkspaceTab\(inst, resolved\)/)
  assert.match(src, /if \(initialUrl && isWorkspaceWebUrl\(initialUrl\)\) addWorkspaceTab\(existing, initialUrl\)/)
})
test('tab IPC is owner-scoped and all native views close before profile cleanup', () => {
  const src = read('../src/main/incognitoWindow.ts')
  for (const channel of ['select','close']) {
    const body = src.split(`ipcMain.on('workspace-tab:${channel}'`)[1].split('\n  })')[0]
    assert.match(body, /getInstance\(event\)/); assert.match(body, /inst\?\.workspace/)
  }
  assert.match(src, /const ownedViews = inst\.workspaceTabs/)
  assert.match(src, /for \(const owned of ownedViews\)/)
  assert.match(read('../src/main/workspaceSessionBoundary.ts'), /persist:nitorel-workspace-/)
})
