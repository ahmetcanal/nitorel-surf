import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { makeWorkspaceLock, verifyWorkspaceLock, validLockRecord, validWorkspacePassword } from '../src/main/workspaceLockPolicy.ts'
const source = path => readFileSync(new URL('../src/' + path, import.meta.url), 'utf8')
test('salted scrypt password records, no plaintext', async () => {
  const a = await makeWorkspaceLock('test-password-123')
  const b = await makeWorkspaceLock('test-password-123')
  assert.notEqual(a.salt,b.salt); assert.notEqual(a.hash,b.hash)
  assert.ok(validLockRecord(a)); assert.ok(!JSON.stringify(a).includes('test-password-123'))
  assert.equal(await verifyWorkspaceLock(a,'test-password-123'),true)
  assert.equal(await verifyWorkspaceLock(a,'wrong-password'),false)
})
test('reject short, oversized and malformed credentials', async () => {
  assert.equal(validWorkspacePassword('1234567'),false)
  assert.equal(validWorkspacePassword('x'.repeat(129)),false)
  assert.equal(validLockRecord({version:1,salt:'bad',hash:'bad'}),false)
  await assert.rejects(makeWorkspaceLock('short'))
})
test('ordinary open and reset guard before creating sessions', () => {
  const s=source('main/incognitoWindow.ts')
  assert.match(s,/if \(workspace && !authorized && workspaceLockBlocks\(workspace.id\)\)\s*throw/)
  assert.match(s,/if \(!authorized && workspaceLockBlocks\(workspace.id\)\) return false/)
})
test('trusted core only; protected actions verify and serialize before opening or resetting', () => {
  const s=source('main/ipcHandlers.ts').split("ipcMain.handle('workspace-lock:action'")[1].split('IPC_EVENTS_MAIN.openWorkspaceSession')[0]
  assert.match(s,/validateIPCSender.*isCoreDocument/)
  assert.ok(s.indexOf('authenticateWorkspace(ws.id, password)') < s.indexOf('createIncognitoWindow'))
  assert.match(s,/withWorkspaceLock\(\s*ws.id/)
  assert.match(s,/if \(hasWorkspaceWindow\(ws.id\)\) return false/)
})
test('lock storage fails closed and rate limits failed attempts', () => {
  const s=source('main/workspaceLock.ts')
  assert.match(s,/return 'error'/); assert.match(s,/busy.has\(id\)/)
  assert.match(s,/previous.until/); assert.match(s,/mode: 0o600/)
  assert.match(s,/renameSync\(tmp, target\)/)
})
