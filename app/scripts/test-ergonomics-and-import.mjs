import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import test from 'node:test'

import { applyBookmarkImport, parseBookmarksHtml } from '../src/main/bookmarkHtmlImport.ts'
import {
  applySurfCollectionsMutation,
  defaultSurfCollectionsSnapshot,
  normalizeCollectionUrl
} from '../src/main/surfCollectionsPolicy.ts'

const ROOT = resolve(import.meta.dirname, '..', '..')

test('parseBookmarksHtml parses nested Chrome/Firefox bookmark HTML and skips unsafe schemes', () => {
  const sample = `<!DOCTYPE NETSCAPE-Bookmark-file-1>
  <META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">
  <TITLE>Bookmarks</TITLE>
  <H1>Bookmarks</H1>
  <DL><p>
    <DT><A HREF="https://nitorel.surf">Nitorel Surf &amp; Notes &amp;lt;safe&amp;gt;</A>
    <DT><A HREF="javascript:alert(1)">XSS</A>
    <DT><A HREF="file:///etc/passwd">Local File</A>
    <DT><H3>Araştırma</H3>
    <DL><p>
      <DT><A HREF="https://nitorel.com/yazilar">Nitorel Yazılar</A>
      <DT><H3>PKM</H3>
      <DL><p>
        <DT><A HREF="https://obsidian.md">Obsidian</A>
      </DL><p>
    </DL><p>
  </DL><p>`

  const parsed = parseBookmarksHtml(sample, normalizeCollectionUrl)
  assert.equal(parsed.links.length, 1)
  assert.equal(parsed.links[0].url, 'https://nitorel.surf/')
  assert.equal(parsed.links[0].title, 'Nitorel Surf & Notes &lt;safe&gt;')
  assert.equal(parsed.children.length, 1)
  assert.equal(parsed.children[0].name, 'Araştırma')
  assert.equal(parsed.children[0].links[0].url, 'https://nitorel.com/yazilar')
  assert.equal(parsed.children[0].children[0].name, 'PKM')
  assert.equal(parsed.children[0].children[0].links[0].url, 'https://obsidian.md/')

  const first = applyBookmarkImport(
    defaultSurfCollectionsSnapshot(),
    parsed,
    applySurfCollectionsMutation
  )
  assert.equal(first.foldersCreated, 2)
  assert.equal(first.linksAdded, 3)
  assert.equal(first.duplicatesSkipped, 0)
  assert.equal(
    first.snapshot.items.some((it) => it.collectionId === null && it.url === 'https://nitorel.surf/'),
    true
  )

  // Re-importing the exact same file deduplicates cleanly without creating duplicates
  const second = applyBookmarkImport(first.snapshot, parsed, applySurfCollectionsMutation)
  assert.equal(second.foldersCreated, 0)
  assert.equal(second.linksAdded, 0)
  assert.equal(second.duplicatesSkipped, 3)
})

test('shortcuts.ts resolves Ctrl+Shift+D conflict and registers Ctrl+P and Ctrl+Y', () => {
  const src = readFileSync(
    resolve(ROOT, 'packages/services/src/lib/shortcuts/shortcuts.ts'),
    'utf8'
  )
  assert.doesNotMatch(src, /TOGGLE_DEBUG_MODE[\s\S]*defaultCombo:\s*'CmdOrCtrl\+Shift\+D'/)
  assert.match(src, /PRINT_PAGE[\s\S]*defaultCombo:\s*'CmdOrCtrl\+P'/)
  assert.match(src, /OPEN_HISTORY[\s\S]*defaultCombo:\s*'CmdOrCtrl\+Y'/)
})

test('tab audio mute, zoom pill, print, and history modal are wired across main and renderer', () => {
  const tabItem = readFileSync(
    resolve(ROOT, 'app/src/renderer/Core/components/Tabs/VerticalBaseTabItem.svelte'),
    'utf8'
  )
  const pinnedTab = readFileSync(
    resolve(ROOT, 'app/src/renderer/Core/components/Tabs/VerticalPinnedTab.svelte'),
    'utf8'
  )
  const navBar = readFileSync(
    resolve(ROOT, 'app/src/renderer/Core/components/NavigationBar/NavigationBar.svelte'),
    'utf8'
  )
  const viewMgr = readFileSync(resolve(ROOT, 'app/src/main/viewManager.ts'), 'utf8')
  const appMenu = readFileSync(resolve(ROOT, 'app/src/main/appMenu.ts'), 'utf8')

  assert.match(tabItem, /data-tab-audio-toggle/)
  assert.match(tabItem, /Sekmeyi Sessize Al/)
  assert.match(pinnedTab, /data-pinned-audio-toggle/)
  assert.match(pinnedTab, /Sekmeyi Sessize Al/)
  assert.match(navBar, /data-zoom-pill/)
  assert.match(viewMgr, /WebContentsViewActionType\.PRINT/)
  assert.match(viewMgr, /IPC_EVENTS_MAIN\.pageZoom/)
  assert.match(viewMgr, /IPC_EVENTS_MAIN\.openHistory/)
  assert.match(appMenu, /CmdOrCtrl\+P/)
  assert.match(appMenu, /CmdOrCtrl\+Y/)
  assert.match(appMenu, /importBookmarksHtmlDialog/)
})
