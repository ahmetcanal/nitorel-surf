import assert from 'node:assert/strict'
import { test } from 'node:test'
import { EventEmitter } from 'node:events'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { registerHooks } from 'node:module'
import {
  isAllowedLocalDocumentRequest,
  isStoredLocalDocumentViewUrl,
  LOCAL_HTML_CSP,
  LOCAL_HTML_SCHEME
} from '../src/main/localDocumentIsolationPolicy.ts'
import {
  assertOrdinarySessionPartition,
  isDedicatedSessionPartition
} from '../src/main/workspaceSessionBoundary.ts'

// Electron is deliberately mocked here so the security CI can run without
// native binaries. This exercises main-process authorization, not Chromium.
const sessions = []
const handlers = new Map()
class FakeSession extends EventEmitter {
  webRequest = {
    onBeforeRequest: (handler) => { this.request = handler }
  }
  protocol = {
    handle: (_scheme, handler) => { this.serve = handler },
    unhandle: () => { this.serve = undefined }
  }
  setPermissionRequestHandler(handler) { this.permission = handler }
  setPermissionCheckHandler(handler) { this.check = handler }
  setDevicePermissionHandler(handler) { this.device = handler }
  async clearStorageData() {
    this.clearedStorage = true
  }
  async clearCache() {
    this.clearedCache = true
  }
}
class FakeContents extends EventEmitter {
  mainFrame = { url: '' }
  destroyed = false
  constructor(session) {
    super()
    this.session = session
  }
  setWindowOpenHandler(handler) { this.popup = handler }
  isDestroyed() { return this.destroyed }
  async loadURL(url) { this.mainFrame.url = url }
}
globalThis.__dirname = fileURLToPath(new URL('../src/main/', import.meta.url))
globalThis.localDocumentTestElectron = {
  session: {
    fromPartition(partition, options) {
      const result = new FakeSession()
      sessions.push({ partition, options, result })
      return result
    }
  },
  ipcMain: {
    handle(channel, handler) { handlers.set(channel, handler) }
  }
}
const dataModule = (code) => 'data:text/javascript,' + encodeURIComponent(code)
const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === 'electron') {
      return {
        url: dataModule('export const { session, ipcMain } = globalThis.localDocumentTestElectron'),
        shortCircuit: true
      }
    }
    if (specifier === './localDocumentArchive') {
      return { url: dataModule('export async function readDocumentArchive() { return new Map() }'), shortCircuit: true }
    }
    if (specifier.startsWith('./') && context.parentURL?.includes('/src/main/') &&
        !specifier.endsWith('.ts')) {
      return nextResolve(specifier + '.ts', context)
    }
    return nextResolve(specifier, context)
  }
})
const { createLocalDocumentIsolation, guardLocalDocumentContents } =
  await import('../src/main/localDocumentIsolation.ts')
const { bindLocalDocument, releaseLocalDocument } =
  await import('../src/main/localDocumentSession.ts')
const { openIsolatedHtml } = await import('../src/main/localHtmlRenderer.ts')
hooks.deregister()

const entry = pathToFileURL(join(globalThis.__dirname, '../renderer/LocalDocument/document.html')).href
const assets = join(globalThis.__dirname, '../renderer/assets')
const htmlEntry = `${LOCAL_HTML_SCHEME}://123/document.html`
const allowed = (mode, url, type, method = 'GET') =>
  isAllowedLocalDocumentRequest(mode, mode === 'html' ? htmlEntry : entry, assets, url, type, method)

test('document partitions cannot be borrowed by generic tabs or guest APIs', () => {
  for (const part of ['nitorel-local-document-example', 'persist:NITOREL-LOCAL-DOCUMENT-X']) {
    assert.equal(isDedicatedSessionPartition(part), true)
    assert.throws(() => assertOrdinarySessionPartition(part))
  }
  assert.doesNotThrow(() => assertOrdinarySessionPartition('persist:horizon'))
})

test('HTML allows only its own main document and embedded data/blob resources', () => {
  assert.equal(allowed('html', htmlEntry, 'mainFrame'), true)
  assert.equal(allowed('html', 'data:image/png;base64,AA==', 'image'), true)
  assert.equal(allowed('html', htmlEntry, 'mainFrame', 'POST'), false)
  for (const url of ['https://example.com/', 'file:///etc/passwd', 'surf://surf/notebook',
    'surf-internal://Core/Core/core.html', 'nitorel-local-view://other/document.html',
    'blob:null/abc', 'data:text/html,hello']) {
    assert.equal(allowed('html', url, 'mainFrame'), false, url)
  }
  assert.equal(allowed('html', 'https://example.com/', 'image'), false)
  assert.equal(allowed('html', 'file:///etc/passwd', 'xhr'), false)
  assert.equal(allowed('html', 'wss://example.com/', 'webSocket'), false)
  assert.equal(allowed('html', 'data:text/html,hello', 'subFrame'), false)
})

test('viewer entry, hashed JS/CSS/PDF worker assets and blob images remain available', () => {
  assert.equal(allowed('viewer', entry, 'mainFrame'), true)
  for (const asset of ['document-123.js', 'pdf.worker-123.mjs', 'document-123.css']) {
    assert.equal(allowed('viewer', pathToFileURL(join(assets, asset)).href, 'script'), true)
  }
  assert.equal(allowed('viewer', 'blob:null/image', 'image'), true)
  for (const url of [
    pathToFileURL(join(assets, '../Core/core.html')).href,
    pathToFileURL(join(assets + '-evil', 'payload.js')).href,
    pathToFileURL(join(assets, 'document-123.js')).href + '?x=1',
    'file:///etc/passwd',
    'https://example.com/file.js'
  ]) assert.equal(allowed('viewer', url, 'script'), false, url)
  assert.equal(allowed('viewer', pathToFileURL(join(assets, 'document-123.js')).href, 'mainFrame'), false)
})

test('old sensitive HTML data URLs and private viewer URLs never restore into normal tabs', () => {
  const previous = '<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'"><h1>secret</h1>'
  const oldUrl = 'data:text/html;charset=utf-8;base64,' + Buffer.from(previous).toString('base64')
  assert.equal(isStoredLocalDocumentViewUrl(oldUrl), true)
  assert.equal(isStoredLocalDocumentViewUrl(htmlEntry), true)
  assert.equal(isStoredLocalDocumentViewUrl(entry), true)
  assert.equal(isStoredLocalDocumentViewUrl('https://example.com/'), false)
  assert.equal(isStoredLocalDocumentViewUrl('data:text/plain,hello'), false)
})

test('each session is ephemeral, denies permissions/downloads, and closes access on dispose', async () => {
  const first = createLocalDocumentIsolation('html')
  const second = createLocalDocumentIsolation('html')
  assert.notEqual(first.session, second.session)
  assert.notEqual(first.entryUrl, second.entryUrl)
  for (const { partition, options } of sessions) {
    assert.ok(!partition.startsWith('persist:'))
    assert.equal(options.cache, false)
  }
  let permitted
  first.session.permission(null, 'camera', (value) => { permitted = value })
  assert.equal(permitted, false)
  assert.equal(first.session.check(), false)
  assert.equal(first.session.device(), false)
  let cancelled = false
  first.session.emit('will-download', { preventDefault: () => { cancelled = true } })
  assert.equal(cancelled, true)
  const request = (url, resourceType) => {
    let response
    first.session.request({ url, resourceType, method: 'GET' }, (value) => { response = value })
    return response.cancel
  }
  assert.equal(request(first.entryUrl, 'mainFrame'), false)
  assert.equal(request('https://example.com/', 'script'), true)
  first.dispose()
  assert.equal(request(first.entryUrl, 'mainFrame'), true)
  second.dispose()
})

test('HTML is served only by its private protocol, with CSP response header and opaque URL', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'surf-isolation-'))
  const isolation = createLocalDocumentIsolation('html')
  try {
    const filename = join(dir, 'document.html')
    const source = '<!doctype html><script>document.title="secret"</script><h1>local-secret</h1>'
    writeFileSync(filename, source)
    const contents = new FakeContents(isolation.session)
    guardLocalDocumentContents(contents, isolation)
    await openIsolatedHtml(contents, filename, isolation)
    assert.equal(contents.mainFrame.url, isolation.entryUrl)
    assert.ok(!contents.mainFrame.url.includes('secret'))
    const serve = isolation.session.serve
    const response = await serve({ url: isolation.entryUrl, method: 'GET' })
    assert.equal(await response.text(), source)
    assert.equal(response.headers.get('content-security-policy'), LOCAL_HTML_CSP)
    assert.match(LOCAL_HTML_CSP, /sandbox allow-scripts/)
    assert.match(LOCAL_HTML_CSP, /connect-src 'none'/)
    assert.equal((await serve({ url: isolation.entryUrl + '?other', method: 'GET' })).status, 404)
    assert.equal(contents.popup().action, 'deny')
    for (const event of ['will-navigate', 'will-frame-navigate', 'will-redirect', 'will-attach-webview']) {
      let prevented = false
      contents.emit(event, { preventDefault: () => { prevented = true } })
      assert.equal(prevented, true)
    }
    contents.emit('destroyed')
    assert.equal((await serve({ url: isolation.entryUrl, method: 'GET' })).status, 404)
  } finally {
    isolation.dispose()
    rmSync(dir, { recursive: true, force: true })
  }
})

test('document IPC is restricted to bound top frame, URL and session; reload and cleanup work', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'surf-isolation-'))
  const isolation = createLocalDocumentIsolation('viewer')
  try {
    const filename = join(dir, 'document.md')
    writeFileSync(filename, '# Test')
    const contents = new FakeContents(isolation.session)
    guardLocalDocumentContents(contents, isolation)
    await bindLocalDocument(contents, filename, isolation, (value) => value)
    const load = handlers.get('local-document:load')
    const invoke = () => load({ sender: contents, senderFrame: contents.mainFrame })
    assert.throws(invoke)
    contents.mainFrame.url = isolation.entryUrl
    assert.equal(invoke().name, 'document.md')
    assert.equal(invoke().renderedMarkdown, '# Test')
    assert.throws(() => load({ sender: contents, senderFrame: { url: isolation.entryUrl } }))
    assert.throws(() => load({ sender: new FakeContents(isolation.session), senderFrame: contents.mainFrame }))
    contents.mainFrame.url = 'https://example.com'
    assert.throws(invoke)
    contents.mainFrame.url = isolation.entryUrl
    releaseLocalDocument(contents)
    assert.throws(invoke)
  } finally {
    isolation.dispose()
    rmSync(dir, { recursive: true, force: true })
  }
})

test('manager wiring keeps documents out of normal preload recreation and IPC', () => {
  const read = (name) => readFileSync(new URL('../src/main/' + name, import.meta.url), 'utf8')
  const manager = read('viewManager.ts')
  assert.match(manager, /localDocument\?\.session \?\? session\.fromPartition/)
  assert.match(manager, /localDocument\.mode === 'html'\s*\? undefined/)
  assert.match(manager, /if \(this\.isLocalDocument\) throw new Error/)
  assert.match(manager, /if \(view\.isLocalDocument\) return\s*this\.setupMessagePort/)
  assert.match(manager, /if \(view\.isLocalDocument\) return\s*if \(channel/)
  assert.match(manager, /releaseLocalDocument\(owner\)\s*this\.localDocument\.dispose\(\)/)
  assert.match(read('mainWindow.ts'), /if \(!view\.isLocalDocument\) setupWebContentsViewWebContentsHandlers/)
})
