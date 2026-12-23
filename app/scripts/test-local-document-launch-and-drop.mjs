import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { pathToFileURL } from 'node:url'

const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (
      specifier.startsWith('./') &&
      context.parentURL?.includes('/src/main/') &&
      !specifier.endsWith('.ts')
    ) {
      return nextResolve(specifier + '.ts', context)
    }
    return nextResolve(specifier, context)
  }
})
const { extractLocalDocumentPaths } = await import('../src/main/localDocumentLaunch.ts')
hooks.deregister()

const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8')

test('extractLocalDocumentPaths handles absolute, file URL, and relative paths with workingDirectory', () => {
  const fileUrl = pathToFileURL('/tmp/space path/report.pdf').href
  const result = extractLocalDocumentPaths(
    [
      'nitorel-surf',
      '--ozone-platform-hint=auto',
      'https://nitorel.surf/notes.md',
      'surf://surf/notebook',
      '/tmp/index.html',
      fileUrl,
      './notes.md',
      'nested/sheet.xlsx',
      './ignore.exe',
      'app'
    ],
    '/home/user/docs'
  )

  assert.deepEqual(result, [
    '/tmp/index.html',
    '/tmp/space path/report.pdf',
    '/home/user/docs/notes.md',
    '/home/user/docs/nested/sheet.xlsx'
  ])

  assert.deepEqual(extractLocalDocumentPaths(['nitorel-surf', './notes.md']), [])
})

test('web page preload lets websites handle file drops with real trusted events before opening local documents', () => {
  const preload = read('../src/preload/webcontents.ts')
  assert.doesNotMatch(
    preload,
    /window\.addEventListener\(\s*'drop'[\s\S]{0,600}documentIPC\.send\('local-document:drop'/,
    'capture-phase drop listener must not hijack drops before page handlers run'
  )
  assert.match(preload, /window\.addEventListener\('drop', handleLocalFileDropBubble, \{ capture: false \}\)/)
  assert.match(preload, /if \(e\.defaultPrevented \|\| isNativeFileDropTarget\(e\.target\)\) return/)
  assert.match(preload, /if \(!isSurfResourceDrag\(e\)\) return/)
  assert.match(preload, /documentIPC\.send\('local-document:drop', droppedLocalPaths\)/)
})

test('main process guards local document registration, readiness reset, and shutdown cleanup', () => {
  const indexSource = read('../src/main/index.ts')
  assert.match(indexSource, /second-instance',\s*\(_event,\s*commandLine,\s*workingDirectory\)/)
  assert.match(indexSource, /extractLocalDocumentPaths\(commandLine,\s*workingDirectory\)/)
  assert.match(indexSource, /did-start-loading'[\s\S]{0,120}localDocumentRendererReady = false/)
  assert.match(indexSource, /will-quit',\s*\(event\)\s*=>\s*\{[\s\S]{0,120}event\.preventDefault\(\)/)
  assert.match(indexSource, /window\.isDestroyed\(\)\s*\|\|\s*window\.webContents\.isDestroyed\(\)/)

  const mainWindowSource = read('../src/main/mainWindow.ts')
  assert.match(mainWindowSource, /once\('closed'[\s\S]{0,80}mainWindow = undefined/)

  const appMenuSource = read('../src/main/appMenu.ts')
  const registerCalls = appMenuSource.match(/try\s*\{\s*const url = registerDocument\(filePath\)/g)
  assert.equal(registerCalls?.length, 2, 'both menu and drop handlers must catch registerDocument errors')
})

test('site version.json matches PKGBUILD package version', () => {
  const pkgbuild = read('../../packaging/arch/PKGBUILD')
  const pkgver = pkgbuild.match(/^pkgver=(.+)$/m)?.[1]?.trim()
  const pkgrel = pkgbuild.match(/^pkgrel=(.+)$/m)?.[1]?.trim()
  assert.ok(pkgver && pkgrel, 'PKGBUILD must declare pkgver and pkgrel')

  const versionJson = JSON.parse(read('../../site/public/version.json'))
  assert.equal(versionJson.version, `${pkgver}-${pkgrel}`)
})
