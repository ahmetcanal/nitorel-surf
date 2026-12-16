import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
const read = path => readFileSync(new URL(path, import.meta.url), 'utf8')
const src = read('../src/main/incognitoWindow.ts')
const ipc = read('../src/main/ipcHandlers.ts')
const core = read('../src/renderer/Core/Core.svelte')
test('reset is limited to closed workspace and explicitly confirmed', () => {
  const body = src.slice(src.indexOf('export async function resetWorkspaceSession'), src.indexOf('function ensureIncognitoIpc'))
  assert.match(body, /if \(findWorkspaceWindow\(workspace.id\)\)/)
  assert.match(body, /defaultId: 0,\s*cancelId: 0/)
  assert.match(body, /if \(answer.response !== 1 \|\| findWorkspaceWindow\(workspace.id\)\) return false/)
  assert.match(body, /session.fromPartition\(workspaceSessionPartition\(workspace.id\)\)/)
  assert.match(body, /storagePath === session.fromPartition\('persist:horizon'\).getStoragePath\(\)/)
  assert.match(body, /clearSessionPermissions\(storagePath\)/)
  assert.doesNotMatch(body, /clearAllPermissions|rmSync|fs\.rm/)
})
test('profile cannot be opened while reset is in progress', () => {
  assert.match(src, /resettingWorkspaceIds.add\(workspace.id\)/)
  assert.match(src, /finally \{\s*resettingWorkspaceIds.delete\(workspace.id\)/)
  assert.match(ipc, /if \(\s*!workspace \|\|\s*isWorkspaceSessionResetting\(workspace.id\) \|\|\s*workspaceLockBlocks\(workspace.id\)\s*\)\s*return false/)
  assert.match(src, /if \(isWorkspaceSessionResetting\(workspace.id\)\)\s*throw new Error\('Workspace session reset in progress'\)/)
  assert.match(ipc, /if \(isWorkspaceSessionResetting\(ws.id\)\) return false/)
})
test('privileged IPC validates core and URL; commands preserve original tab', () => {
  const open = ipc.slice(ipc.indexOf('IPC_EVENTS_MAIN.openWorkspaceSession.handle'), ipc.indexOf('IPC_EVENTS_MAIN.openIncognitoWindow.handle'))
  assert.match(open, /!validateIPCSender\(event\) \|\| !isCoreDocument/)
  assert.match(open, /input.url !== undefined && !isWorkspaceWebUrl\(input.url\)/)
  assert.match(open, /createIncognitoWindow\(input.url, workspace\)/)
  assert.match(core, /Bu Sayfayı İzole Oturumda Aç/)
  assert.match(core, /İzole Oturumu Temizle/)
})
