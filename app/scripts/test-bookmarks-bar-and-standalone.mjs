import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

import {
  applySurfCollectionsMutation,
  defaultSurfCollectionsSnapshot,
  sanitizeSurfCollectionsSnapshot
} from '../src/main/surfCollectionsPolicy.ts'
import { applyBookmarkImport, parseBookmarksHtml } from '../src/main/bookmarkHtmlImport.ts'
import { exportBookmarksHtml } from '../src/main/bookmarkHtmlExport.ts'
import { normalizeSurfState } from '../src/main/surfStatePolicy.ts'
import { mergeCloudCollections } from '../src/main/surfCloudRestorePolicy.ts'
import { makePortableBackup, parsePortableBackup } from '../src/main/portableBackupPolicy.ts'
import { normalizeCollectionUrl } from '../src/main/surfCollectionsPolicy.ts'
import {
  normalizeBookmarksBarMode,
  normalizeDeskCustomization,
  shouldShowBookmarksBar
} from '../src/shared/deskCustomization.ts'
import {
  getRootBookmarkItems,
  isUrlBookmarkedInTarget
} from '../src/renderer/Core/components/Tabs/sidebarCollectionsTree.ts'

const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8')

test('Standalone bookmarks (collectionId: null): CRUD, dedup, move root <-> folder, and sanitize', () => {
  let snap = defaultSurfCollectionsSnapshot()

  // Add standalone link directly at root without any folder
  const addRoot = applySurfCollectionsMutation(snap, {
    type: 'add-links',
    collectionId: null,
    links: [
      { url: 'nitorel.com', title: 'Nitorel' },
      { url: 'https://nitorel.com/', title: 'Duplicate' }
    ]
  })
  assert.equal(addRoot.ok, true)
  assert.equal(addRoot.addedCount, 1)
  assert.equal(addRoot.duplicateCount, 1)
  snap = addRoot.snapshot
  assert.equal(snap.items[0].collectionId, null)
  assert.equal(snap.items[0].url, 'https://nitorel.com/')
  assert.equal(getRootBookmarkItems(snap.items).length, 1)
  assert.ok(isUrlBookmarkedInTarget(snap.items, 'https://nitorel.com/', null))

  // Create folder and move root link into folder, then back to root
  const folder = applySurfCollectionsMutation(snap, {
    type: 'create-collection',
    name: 'Okuma'
  })
  assert.equal(folder.ok, true)
  snap = folder.snapshot
  const itemId = snap.items[0].id

  const toFolder = applySurfCollectionsMutation(snap, {
    type: 'edit-link',
    itemId,
    collectionId: folder.collectionId
  })
  assert.equal(toFolder.ok, true)
  snap = toFolder.snapshot
  assert.equal(snap.items[0].collectionId, folder.collectionId)
  assert.equal(getRootBookmarkItems(snap.items).length, 0)

  const backToRoot = applySurfCollectionsMutation(snap, {
    type: 'edit-link',
    itemId,
    collectionId: null
  })
  assert.equal(backToRoot.ok, true)
  snap = backToRoot.snapshot
  assert.equal(snap.items[0].collectionId, null)

  // Deleting folder keeps standalone root links intact
  const del = applySurfCollectionsMutation(snap, {
    type: 'delete-collection',
    id: folder.collectionId
  })
  assert.equal(del.ok, true)
  assert.equal(del.snapshot.items.length, 1)
  assert.equal(del.snapshot.items[0].collectionId, null)

  // Sanitize preserves collectionId: null and drops invalid non-null folder IDs
  const clean = sanitizeSurfCollectionsSnapshot({
    collections: [],
    items: [
      { id: 'r1', collectionId: null, url: 'https://example.com', title: 'Root' },
      { id: 'b1', collectionId: 'missing', url: 'https://example.org', title: 'Orphan' }
    ]
  })
  assert.equal(clean.items.length, 1)
  assert.equal(clean.items[0].id, 'r1')
  assert.equal(clean.items[0].collectionId, null)
})

test('HTML export/import, cloud state/restore, and portable backup preserve standalone bookmarks', () => {
  let snap = defaultSurfCollectionsSnapshot()
  snap = applySurfCollectionsMutation(snap, {
    type: 'add-links',
    collectionId: null,
    links: [{ url: 'https://nitorel.surf', title: 'Nitorel Surf' }]
  }).snapshot

  const html = exportBookmarksHtml(snap, 1700000000)
  assert.match(html, /<DT><A HREF="https:\/\/nitorel\.surf\/"/)
  const parsed = parseBookmarksHtml(html, normalizeCollectionUrl)
  assert.equal(parsed.links.length, 1)
  const imported = applyBookmarkImport(
    defaultSurfCollectionsSnapshot(),
    parsed,
    applySurfCollectionsMutation
  )
  assert.equal(imported.foldersCreated, 0)
  assert.equal(imported.linksAdded, 1)
  assert.equal(imported.snapshot.items[0].collectionId, null)

  const state = normalizeSurfState({
    version: 1,
    format: 'nitorel-surf-sidebar',
    workspaces: [{ id: 'w1', name: 'Genel', color: 'amber' }],
    activeWorkspaceId: 'w1',
    tabs: [],
    collections: snap,
    groups: [],
    archive: { minutes: 0, ids: [] },
    routing: { enabled: false, rules: [] },
    sidebar: {
      width: 276,
      pinnedGridColumns: 5,
      expandedCollectionIds: [],
      collectionsSectionCollapsed: false,
      localNotebooksCollapsed: true
    },
    githubRepos: []
  })
  assert.equal(state.collections.items[0].collectionId, null)
  const merged = mergeCloudCollections(defaultSurfCollectionsSnapshot(), state.collections)
  assert.equal(merged.linkCount, 1)
  assert.equal(merged.snapshot.items[0].collectionId, null)

  const backup = parsePortableBackup(makePortableBackup(snap, []))
  assert.equal(backup.links.length, 1)
  assert.equal(backup.links[0].folderId, null)
})

test('Bookmarks bar visibility policy defaults to horizontal tabs and honors overrides', () => {
  assert.equal(normalizeBookmarksBarMode(undefined), 'horizontal')
  assert.equal(normalizeDeskCustomization(undefined).bookmarks_bar_mode, 'horizontal')
  assert.equal(shouldShowBookmarksBar('horizontal', 'horizontal', false), true)
  assert.equal(shouldShowBookmarksBar('horizontal', 'vertical', false), false)
  assert.equal(shouldShowBookmarksBar('always', 'vertical', false), true)
  assert.equal(shouldShowBookmarksBar('off', 'horizontal', false), false)
  assert.equal(shouldShowBookmarksBar('always', 'horizontal', true), false)
})

test('Defter UI replaced with Yer İmleri across sidebar, resource panel, SaveState, and BookmarksBar', () => {
  const vertical = read('../src/renderer/Core/components/Tabs/VerticalTabsList.svelte')
  assert.doesNotMatch(vertical, /name:\s*'Yerel Defter'/)
  assert.match(vertical, /name:\s*'Yer İmleri'/)
  assert.match(vertical, /data-local-bookmarks-popover/)

  const resource = read('../src/renderer/Resource/Resource.svelte')
  assert.doesNotMatch(resource, /<NotebookTreeView/)
  assert.match(resource, /<ResourceBookmarksPanel/)

  const save = read('../src/renderer/Core/components/NavigationBar/SaveState.svelte')
  assert.doesNotMatch(save, /notebookManager/)
  assert.match(save, /surfCollectionsMutate/)
  assert.match(save, /Yer imlerine sabitle/)

  const core = read('../src/renderer/Core/Core.svelte')
  assert.match(core, /<BookmarksBar/)
  assert.match(core, /bookmarks-bar-toggle/)

  const bar = read('../src/renderer/Core/components/NavigationBar/BookmarksBar.svelte')
  assert.match(bar, /data-bookmarks-bar/)
  assert.match(bar, /data-bar-pin-active/)
  assert.match(bar, /<Overlay\b/)
})
