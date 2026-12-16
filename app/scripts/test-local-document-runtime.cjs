// Real Electron smoke test. Run only after electron-vite build, as a normal desktop user.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const ts = require('typescript')
const { app, protocol, BrowserWindow, WebContentsView } = require('electron')

const appDir = path.resolve(__dirname, '..')
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'nitorel-document-runtime-'))
fs.mkdirSync(path.join(scratch, 'profile'))
app.setPath('userData', path.join(scratch, 'profile'))
app.setPath('sessionData', path.join(scratch, 'profile'))
protocol.registerSchemesAsPrivileged([
  { scheme: 'nitorel-local-view', privileges: { standard: true } }
])

let compiled
let window
const views = []
const sessions = []
const timeout = setTimeout(() => {
  console.error('LOCAL DOCUMENT RUNTIME: timed out')
  app.exit(1)
}, 45000)
timeout.unref()

function compileHelpers() {
  const output = path.join(appDir, 'out')
  assert.ok(fs.existsSync(path.join(output, 'renderer/LocalDocument/document.html')), 'Build first')
  compiled = fs.mkdtempSync(path.join(output, '.local-document-runtime-'))
  fs.mkdirSync(path.join(compiled, 'main'))
  fs.symlinkSync(path.join(output, 'renderer'), path.join(compiled, 'renderer'), 'junction')
  const names = [
    'localDocumentIsolation', 'localDocumentIsolationPolicy', 'workspaceSessionBoundary',
    'localDocumentSession', 'localDocumentAccess', 'localDocumentFormats',
    'localDocumentArchive', 'localDocumentContent', 'localHtmlRenderer'
  ]
  for (const name of names) {
    const source = fs.readFileSync(path.join(appDir, 'src/main', name + '.ts'), 'utf8')
    const result = ts.transpileModule(source, {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022,
        esModuleInterop: true }
    })
    fs.writeFileSync(path.join(compiled, 'main', name + '.js'), result.outputText)
  }
  return (name) => require(path.join(compiled, 'main', name + '.js'))
}

async function eventually(contents, expression) {
  const deadline = Date.now() + 12000
  while (Date.now() < deadline) {
    if (await contents.executeJavaScript(expression).catch(() => false)) return
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
  throw new Error('Expected viewer state not reached: ' + expression)
}

function makePdf() {
  const stream = 'BT /F1 12 Tf 20 80 Td (Local PDF) Tj ET'
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 100] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    '<< /Length ' + Buffer.byteLength(stream) + ' >>\nstream\n' + stream + '\nendstream'
  ]
  let pdf = '%PDF-1.4\n'
  const offsets = [0]
  for (let i = 0; i < objects.length; i++) {
    offsets.push(Buffer.byteLength(pdf))
    pdf += (i + 1) + ' 0 obj\n' + objects[i] + '\nendobj\n'
  }
  const start = Buffer.byteLength(pdf)
  pdf += 'xref\n0 ' + offsets.length + '\n0000000000 65535 f \n'
  for (const offset of offsets.slice(1)) pdf += String(offset).padStart(10, '0') + ' 00000 n \n'
  return pdf + 'trailer\n<< /Size ' + offsets.length + ' /Root 1 0 R >>\nstartxref\n' + start + '\n%%EOF\n'
}

app.whenReady().then(async () => {
  const get = compileHelpers()
  const { createLocalDocumentIsolation, guardLocalDocumentContents } = get('localDocumentIsolation')
  const { bindLocalDocument, releaseLocalDocument } = get('localDocumentSession')
  const { openIsolatedHtml } = get('localHtmlRenderer')
  window = new BrowserWindow({ show: true, width: 800, height: 600,
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false } })
  const create = (mode) => {
    const isolation = createLocalDocumentIsolation(mode)
    sessions.push(isolation)
    const view = new WebContentsView({
      webPreferences: {
        session: isolation.session,
        sandbox: true,
        nodeIntegration: false,
        contextIsolation: true,
        webSecurity: true,
        webviewTag: false,
        preload: mode === 'viewer' ? path.join(appDir, 'out/preload/localDocument.js') : undefined
      }
    })
    window.contentView.addChildView(view)
    view.setBounds({ x: 0, y: 0, width: 800, height: 600 })
    guardLocalDocumentContents(view.webContents, isolation)
    views.push(view)
    return { isolation, contents: view.webContents }
  }
  const html = create('html')
  const htmlPath = path.join(scratch, 'test.html')
  fs.writeFileSync(htmlPath, '<!doctype html><h1>Local HTML</h1><script>document.title="HTML script ran"</script>')
  await openIsolatedHtml(html.contents, htmlPath, html.isolation)
  await eventually(html.contents, 'document.title === "HTML script ran"')
  assert.equal(await html.contents.executeJavaScript(
    'typeof require === "undefined" && typeof process === "undefined" && typeof window.api === "undefined" && typeof window.localDocument === "undefined"'
  ), true)
  assert.ok(html.contents.getURL().startsWith('nitorel-local-view://'))
  assert.ok(!html.contents.getURL().includes('Local HTML'))
  assert.equal(await html.contents.executeJavaScript(
    'fetch("https://example.invalid/").then(() => false, () => true)'
  ), true)
  assert.equal(await html.contents.executeJavaScript('window.open("https://example.invalid/") === null'), true)
  await html.contents.executeJavaScript('location.href = "surf://surf/notebook"').catch(() => {})
  assert.equal(html.contents.getURL(), html.isolation.entryUrl)
  console.log('HTML: script, opaque URL, no preload/Node, denied fetch/popup/navigation — PASS')

  const markdown = create('viewer')
  const mdPath = path.join(scratch, 'test.md')
  fs.writeFileSync(mdPath, '# Local markdown')
  await bindLocalDocument(markdown.contents, mdPath, markdown.isolation, () => '<h1>Local markdown</h1>')
  await markdown.contents.loadURL(markdown.isolation.entryUrl)
  await eventually(markdown.contents, 'document.querySelector("#document-content h1")?.textContent === "Local markdown"')
  assert.notEqual(html.contents.session, markdown.contents.session)
  const reloaded = new Promise((resolve) => markdown.contents.once('did-finish-load', resolve))
  markdown.contents.reload()
  await reloaded
  await eventually(markdown.contents, 'document.querySelector("#document-content h1")?.textContent === "Local markdown"')
  releaseLocalDocument(markdown.contents)
  assert.equal(await markdown.contents.executeJavaScript('window.localDocument.load().then(() => false, () => true)'), true)
  console.log('Markdown: private bridge, separate session, reload/revocation — PASS')

  const pdf = create('viewer')
  const pdfPath = path.join(scratch, 'test.pdf')
  fs.writeFileSync(pdfPath, makePdf())
  await bindLocalDocument(pdf.contents, pdfPath, pdf.isolation, (value) => value)
  await pdf.contents.loadURL(pdf.isolation.entryUrl)
  await eventually(pdf.contents, 'document.querySelector("canvas.pdf-page")?.getAttribute("aria-label") === "PDF sayfası 1"')
  console.log('PDF: packaged renderer + PDF worker + canvas — PASS')
  console.log('LOCAL DOCUMENT RUNTIME: PASS')
}).then(() => finish(0), (error) => {
  console.error(error)
  finish(1)
})

function finish(code) {
  clearTimeout(timeout)
  for (const session of sessions) session.dispose()
  for (const view of views) {
    if (!view.webContents.isDestroyed()) view.webContents.close()
  }
  if (window && !window.isDestroyed()) window.destroy()
  if (compiled) fs.rmSync(compiled, { recursive: true, force: true })
  // Chromium may still have open handles in this private temp profile at exit.
  try {
    fs.rmSync(scratch, { recursive: true, force: true })
  } catch {
    // Ignore busy handles during private temp profile teardown.
  }
  app.exit(code)
}
