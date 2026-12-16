import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { parseWorkspaceSession, workspaceSessionPartition, isWorkspaceWebUrl } from '../src/main/workspaceSessionPolicy.ts'

test('stable, distinct persistent partitions; never shared or incognito', () => {
  const a = workspaceSessionPartition('ws-general')
  assert.equal(a, workspaceSessionPartition('ws-general'))
  assert.notEqual(a, workspaceSessionPartition('ws-work'))
  assert.notEqual(a, 'persist:horizon')
  assert.match(a, /^persist:nitorel-workspace-/)
})
test('invalid identifiers and payloads rejected', () => {
  for (const id of ['persist:horizon','../ws-a','ws-a/b','ws-','ws-A','__proto__']) {
    assert.equal(parseWorkspaceSession({id,name:'X'}), null)
    assert.throws(() => workspaceSessionPartition(id))
  }
  assert.deepEqual(parseWorkspaceSession({id:'ws-work',name:' İş '}), {id:'ws-work',name:'İş'})
  assert.equal(parseWorkspaceSession({id:'ws-work',name:'\nX'}), null)
})
test('only HTTP(S) URL without URL credentials', () => {
  for (const u of ['surf://surf/notebook','file:///etc/passwd','javascript:alert(1)','data:text/html,x','https://a:b@example.com','about:blank']) assert.equal(isWorkspaceWebUrl(u),false)
  assert.equal(isWorkspaceWebUrl('https://example.com'),true)
  assert.equal(isWorkspaceWebUrl('http://localhost:3000'),true)
})
test('source guards persistent data from incognito cleanup', () => {
  const src = readFileSync(new URL('../src/main/incognitoWindow.ts',import.meta.url),'utf8')
  assert.match(src,/if \(!workspace\) \{\s*void incSession\.clearStorageData/)
  assert.match(src,/workspace\s*\? workspaceSessionPartition\(workspace.id\)/)
  assert.match(src,/win\.webContents\.setWindowOpenHandler\(\(\) => \(\{ action: 'deny' \}\)\)/)
})
