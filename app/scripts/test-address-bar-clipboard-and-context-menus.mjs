import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { test } from 'node:test'

import {
  isEditableContextTarget,
  shouldAllowNativeContextMenu
} from '../../packages/ui/src/lib/components/ContextMenu/nativeGuard.ts'
import {
  buildChromeEditMenu,
  buildIsolatedPageMenu,
  buildLocalDocumentMenu,
  isSelectablePageMenuId
} from '../src/main/pageMenuPolicy.ts'

const ROOT = resolve(import.meta.dirname, '../..')
const read = (rel) => readFileSync(resolve(ROOT, rel), 'utf8')

const ids = (entries) =>
  entries.flatMap((e) =>
    e.type === 'item' ? [e.id] : e.type === 'submenu' ? [`>${e.label}`] : ['-']
  )

test('native context-menu guard allows text inputs, textareas, contenteditable and selections', () => {
  assert.equal(isEditableContextTarget({ tagName: 'INPUT', type: 'text' }), true)
  assert.equal(isEditableContextTarget({ tagName: 'INPUT', type: 'url' }), true)
  assert.equal(isEditableContextTarget({ tagName: 'INPUT', type: 'password' }), true)
  assert.equal(isEditableContextTarget({ tagName: 'TEXTAREA' }), true)
  assert.equal(
    isEditableContextTarget({
      tagName: 'SPAN',
      parentElement: { tagName: 'DIV', isContentEditable: true }
    }),
    true
  )
  assert.equal(isEditableContextTarget({ tagName: 'INPUT', type: 'checkbox' }), false)
  assert.equal(isEditableContextTarget({ tagName: 'BUTTON' }), false)

  assert.equal(shouldAllowNativeContextMenu({ tagName: 'INPUT', type: 'text' }, ''), true)
  assert.equal(shouldAllowNativeContextMenu({ tagName: 'DIV' }, '  selected text  '), true)
  assert.equal(shouldAllowNativeContextMenu({ tagName: 'DIV' }, '   '), false)
  assert.equal(shouldAllowNativeContextMenu(null, ''), false)
})

test('buildChromeEditMenu stays silent on empty chrome and offers edit actions in inputs', () => {
  const base = {
    isEditable: false,
    selection: '',
    misspelledWord: '',
    suggestions: [],
    canUndo: false,
    canRedo: false,
    canCut: false,
    canCopy: false,
    canPaste: false,
    canDelete: false,
    canSelectAll: false
  }
  assert.deepEqual(buildChromeEditMenu(base), [])

  const selectedChromeText = buildChromeEditMenu({
    ...base,
    selection: 'https://nitorel.surf',
    canCopy: true
  })
  assert.deepEqual(ids(selectedChromeText), ['copy'])
  assert.equal(isSelectablePageMenuId(selectedChromeText, 'copy'), true)

  const addressInput = buildChromeEditMenu({
    ...base,
    isEditable: true,
    selection: 'https://www.paperora.com/item',
    canUndo: true,
    canCut: true,
    canCopy: true,
    canPaste: true,
    canDelete: true,
    canSelectAll: true
  })
  assert.deepEqual(ids(addressInput), [
    'undo',
    'redo',
    '-',
    'cut',
    'copy',
    'paste',
    'delete',
    '-',
    'select-all'
  ])
  assert.equal(isSelectablePageMenuId(addressInput, 'copy'), true)
  assert.equal(isSelectablePageMenuId(addressInput, 'paste'), true)
  assert.equal(isSelectablePageMenuId(addressInput, 'redo'), false)
})

test('buildIsolatedPageMenu never exposes main-profile actions', () => {
  const entries = buildIsolatedPageMenu({
    isWebPage: true,
    isEditable: false,
    selection: 'secret text',
    linkURL: 'https://example.com/private',
    mediaType: 'none',
    misspelledWord: '',
    suggestions: [],
    canUndo: false,
    canRedo: false,
    canCut: false,
    canCopy: true,
    canPaste: false,
    canDelete: false,
    canSelectAll: true,
    canGoBack: true,
    canGoForward: false,
    canOpenLink: true
  })
  const offered = ids(entries)
  assert.deepEqual(offered, ['copy', '-', 'open-link', 'copy-link', '-', 'inspect'])
  for (const forbidden of [
    'selection-to-dump',
    'link-to-marks',
    'save-link',
    'page-to-marks',
    'reading-list',
    'highlight',
    'open-link-sidebar'
  ]) {
    assert.ok(!offered.includes(forbidden), `isolated menu must not include ${forbidden}`)
  }
})

test('buildLocalDocumentMenu is strictly read-only (copy and select-all only)', () => {
  assert.deepEqual(ids(buildLocalDocumentMenu({ selection: '', canCopy: false })), ['select-all'])
  assert.deepEqual(ids(buildLocalDocumentMenu({ selection: 'excerpt', canCopy: true })), [
    'copy',
    'select-all'
  ])
})

test('address bar, context menus, clipboard helpers and Android copy wiring stay intact', () => {
  const ctxMenu = read('packages/ui/src/lib/components/ContextMenu/ContextMenu.svelte')
  assert.match(ctxMenu, /shouldAllowNativeContextMenu\(e\.target,\s*selectionText\)/)

  const locBar = read('app/src/renderer/Core/components/NavigationBar/LocationBar.svelte')
  assert.match(locBar, /asDiv=\{isEditingUrl\}/)
  assert.match(locBar, /user-select:\s*text/)
  assert.match(locBar, /data-location-copy-btn/)
  assert.match(locBar, /focusMainRenderer/)

  const breadcrumb = read('app/src/renderer/Core/components/NavigationBar/Breadcrumb.svelte')
  assert.match(breadcrumb, /app-region:\s*no-drag/)
  assert.match(breadcrumb, /\{#if asDiv\}/)

  const mainWin = read('app/src/main/mainWindow.ts')
  assert.match(mainWin, /attachChromeContextMenu\(contents\)/)
  assert.match(mainWin, /attachLocalDocumentContextMenu\(view\.wcv\.webContents\)/)
  assert.match(mainWin, /attachIsolatedContextMenu\(popupContents\)/)

  const settingsWin = read('app/src/main/settingsWindow.ts')
  assert.match(settingsWin, /attachChromeContextMenu\(settingsWindow\.webContents\)/)

  const incWin = read('app/src/main/incognitoWindow.ts')
  assert.match(incWin, /attachChromeContextMenu\(win\.webContents\)/)
  assert.match(incWin, /attachIsolatedContextMenu\(view\.webContents/)
  assert.match(incWin, /attachIsolatedContextMenu\(contents\)/)

  const clip = read('packages/utils/src/browser/clipboard.ts')
  assert.match(clip, /window\.api\?\.copyToClipboard/)

  const translate = read('app/src/main/translateSelection.ts')
  assert.match(translate, /document\.execCommand\('copy'\)/)

  const summarizer = read('app/src/main/pageSummarizer.ts')
  assert.match(summarizer, /document\.execCommand\('copy'\)/)

  const androidMain = read('android/app/src/main/java/com/nitorel/surf/MainActivity.kt')
  assert.match(androidMain, /binding\.copyAddress\.setOnClickListener/)
  assert.match(androidMain, /binding\.address\.post\s*\{/)
  assert.match(androidMain, /binding\.miniHost\.setOnLongClickListener/)
  assert.match(androidMain, /SRC_IMAGE_ANCHOR_TYPE/)
})

// Electron 44 removed the clipboard module from renderers, preload scripts included.
test('preload scripts reach the clipboard only through the main process', () => {
  for (const name of ['core', 'resource', 'overlay', 'incognito', 'localDocument', 'webcontents']) {
    const preload = read(`app/src/preload/${name}.ts`)
    assert.doesNotMatch(preload, /import \{[^}]*\bclipboard\b[^}]*\} from 'electron'/, name)
  }
  const handlers = read('app/src/main/ipcHandlers.ts')
  const readHandler = handlers.slice(handlers.indexOf('IPC_EVENTS_MAIN.clipboardReadText.handle('))
  assert.match(readHandler.slice(0, 220), /!validateIPCSender\(event\) \|\| !isCoreDocument\(/)
})
