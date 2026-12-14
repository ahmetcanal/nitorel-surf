import assert from 'node:assert/strict'
import test from 'node:test'

import {
  buildMarksCollectionTree,
  hasDuplicateCollectionName,
  normalizeMarksCollectionColor
} from '../src/main/nitorelMarksPolicy.ts'
import {
  applySurfCollectionsMutation,
  defaultSurfCollectionsSnapshot,
  normalizeCollectionUrl,
  sanitizeSurfCollectionsSnapshot
} from '../src/main/surfCollectionsPolicy.ts'
import {
  buildSidebarCollectionsTree,
  collectSubtreeLinks,
  ensureCollectionExpanded,
  filterSidebarCollectionsTree,
  loadSidebarUiState,
  saveSidebarUiState,
  toggleCollectionExpanded
} from '../src/renderer/Core/components/Tabs/sidebarCollectionsTree.ts'
import {
  extractHostnamePrefixForHistory,
  formatCandidateDisplay,
  rankAddressCompletions
} from '../src/renderer/Core/components/NavigationBar/addressAutocomplete.ts'

function createMemoryStorage() {
  const map = new Map()
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v))
  }
}

test('Marks collection hierarchy: builds recursive folder/subfolder tree and prevents cycles', () => {
  const collections = [
    { id: 'c-root', name: 'Portfolyo', parentId: null, color: 'amber' },
    { id: 'c-sub1', name: 'Vaka Çalışmaları', parentId: 'c-root', color: 'amber' },
    { id: 'c-sub2', name: '2026', parentId: 'c-sub1', color: 'teal' },
    { id: 'c-cyc-a', name: 'Döngü A', parentId: 'c-cyc-b', color: 'rose' },
    { id: 'c-cyc-b', name: 'Döngü B', parentId: 'c-cyc-a', color: 'violet' }
  ]
  const items = [
    {
      id: 'b1',
      url: 'https://example.org/a',
      title: 'A',
      note: '',
      collectionId: 'c-root',
      tags: [],
      favorite: false,
      read: false,
      readLater: false,
      archived: false
    },
    {
      id: 'b2',
      url: 'https://example.org/b',
      title: 'B',
      note: '',
      collectionId: 'c-sub2',
      tags: [],
      favorite: false,
      read: false,
      readLater: false,
      archived: false
    },
    {
      id: 'b3',
      url: 'https://example.org/c',
      title: 'Archived',
      note: '',
      collectionId: 'c-sub2',
      tags: [],
      favorite: false,
      read: false,
      readLater: false,
      archived: true
    }
  ]

  const tree = buildMarksCollectionTree(collections, items)
  const root = tree.find((n) => n.collection.id === 'c-root')
  assert.ok(root)
  assert.equal(root.depth, 0)
  assert.equal(root.bookmarks.length, 1)
  assert.equal(root.children.length, 1)
  assert.equal(root.children[0].collection.id, 'c-sub1')
  assert.equal(root.children[0].children[0].bookmarks.length, 1, 'Archived items excluded')
  assert.equal(root.totalCount, 2, 'Total count aggregates nested subfolders')
  assert.ok(tree.some((n) => n.collection.id === 'c-cyc-a'))
  assert.ok(tree.some((n) => n.collection.id === 'c-cyc-b'))
})

test('Marks collection policy: sibling duplicate guard and color normalization match Marks API', () => {
  const cols = [
    { id: 'c1', name: 'Portfolyo', parentId: null },
    { id: 'c2', name: 'Notlar', parentId: 'c1' }
  ]
  assert.equal(hasDuplicateCollectionName(cols, 'portfolyo', null), true)
  assert.equal(hasDuplicateCollectionName(cols, 'Portfolyo', 'c1'), false)
  assert.equal(hasDuplicateCollectionName(cols, 'notlar', 'c1'), true)
  assert.equal(hasDuplicateCollectionName(cols, 'Notlar', 'c1', 'c2'), false)
  assert.equal(normalizeMarksCollectionColor('teal'), 'teal')
  assert.equal(normalizeMarksCollectionColor('#e8b9be'), 'rose')
  assert.equal(normalizeMarksCollectionColor('unknown'), 'amber')
})

test('Local Surf collections URL normalization defaults bare domains to HTTPS and keeps localhost/IP HTTP', () => {
  assert.equal(normalizeCollectionUrl('x.com'), 'https://x.com/')
  assert.equal(
    normalizeCollectionUrl('github.com/chaoticbrainst-stack/nitorel-surf'),
    'https://github.com/chaoticbrainst-stack/nitorel-surf'
  )
  assert.equal(normalizeCollectionUrl('http://example.com/legacy'), 'http://example.com/legacy')
  assert.equal(normalizeCollectionUrl('localhost:3000/dev'), 'http://localhost:3000/dev')
  assert.equal(normalizeCollectionUrl('127.0.0.1:8080/health'), 'http://127.0.0.1:8080/health')
  assert.equal(normalizeCollectionUrl('192.168.1.50'), 'http://192.168.1.50/')
  assert.equal(normalizeCollectionUrl('javascript:alert(1)'), null)
  assert.equal(normalizeCollectionUrl('surf://surf/notebook'), null)
  assert.equal(normalizeCollectionUrl('not a url'), null)
  assert.equal(normalizeCollectionUrl('v1.23'), null)
})

test('Local Surf collections CRUD: nested folders, deduped links, cycle guard, and delete promotes children', () => {
  let snap = defaultSurfCollectionsSnapshot()

  const r1 = applySurfCollectionsMutation(snap, {
    type: 'create-collection',
    name: 'Sosyal Medya',
    color: 'amber'
  })
  assert.equal(r1.ok, true)
  snap = r1.snapshot
  const rootId = r1.collectionId
  assert.ok(rootId)

  const r2 = applySurfCollectionsMutation(snap, {
    type: 'create-collection',
    name: 'X Hesapları',
    parentId: rootId,
    color: 'teal'
  })
  assert.equal(r2.ok, true)
  snap = r2.snapshot
  const subId = r2.collectionId
  assert.ok(subId)

  // Adding bare domain normalizes to HTTPS and deduplicates trailing slash variations.
  const a1 = applySurfCollectionsMutation(snap, {
    type: 'add-links',
    collectionId: rootId,
    links: [
      { url: 'x.com', title: 'X' },
      { url: 'https://x.com/', title: 'X duplicate' }
    ]
  })
  assert.equal(a1.ok, true)
  assert.equal(a1.addedCount, 1)
  assert.equal(a1.duplicateCount, 1)
  snap = a1.snapshot
  assert.equal(snap.items[0].url, 'https://x.com/')

  // Adding a second link to subfolder.
  const a2 = applySurfCollectionsMutation(snap, {
    type: 'add-links',
    collectionId: subId,
    links: [{ url: 'github.com', title: 'GitHub' }]
  })
  assert.equal(a2.ok, true)
  snap = a2.snapshot

  // Tree aggregates nested counts & collects subtree links.
  const tree = buildSidebarCollectionsTree(snap.collections, snap.items)
  assert.equal(tree.length, 1)
  assert.equal(tree[0].totalCount, 2)
  assert.equal(collectSubtreeLinks(tree[0]).length, 2)

  // Search filter keeps matching nested link.
  const filtered = filterSidebarCollectionsTree(tree, 'github')
  assert.equal(filtered.length, 1)
  assert.equal(filtered[0].children.length, 1)

  // Prevent moving root into its own child (cycle guard).
  const badEdit = applySurfCollectionsMutation(snap, {
    type: 'edit-collection',
    id: rootId,
    parentId: subId
  })
  assert.equal(badEdit.ok, false)

  // Deleting root promotes subfolder to top level and removes only root's direct items.
  const del = applySurfCollectionsMutation(snap, {
    type: 'delete-collection',
    id: rootId
  })
  assert.equal(del.ok, true)
  snap = del.snapshot
  assert.equal(snap.collections.length, 1)
  assert.equal(snap.collections[0].id, subId)
  assert.equal(snap.collections[0].parentId, null)
  assert.equal(snap.items.length, 1)
  assert.equal(snap.items[0].url, 'https://github.com/')

  // Sanitizer recovers cleanly from corrupted input.
  const clean = sanitizeSurfCollectionsSnapshot({
    collections: [{ id: 'a', name: 'A', parentId: 'a', color: 'bad' }],
    items: [{ id: 'i1', collectionId: 'a', url: 'javascript:evil()', title: 'x' }]
  })
  assert.equal(clean.collections[0].parentId, null)
  assert.equal(clean.items.length, 0)
})

test('Sidebar UI state persists expanded collection IDs cleanly', () => {
  const storage = createMemoryStorage()
  let state = loadSidebarUiState(storage)
  assert.equal(state.localNotebooksCollapsed, true)
  assert.equal(state.pinnedGridColumns, 5)
  state = toggleCollectionExpanded(state, 'col_1')
  assert.deepEqual(state.expandedCollectionIds, ['col_1'])
  state = ensureCollectionExpanded(state, 'col_1')
  assert.deepEqual(state.expandedCollectionIds, ['col_1'])
  state = { ...state, pinnedGridColumns: 6 }
  saveSidebarUiState(state, storage)
  const reloaded = loadSidebarUiState(storage)
  assert.deepEqual(reloaded.expandedCollectionIds, ['col_1'])
  assert.equal(reloaded.pinnedGridColumns, 6)

  // Invalid column values fall back to 5
  storage.setItem(
    'nitorel-surf-sidebar-ui-v2',
    JSON.stringify({ expandedCollectionIds: [], pinnedGridColumns: 99 })
  )
  assert.equal(loadSidebarUiState(storage).pinnedGridColumns, 5)
})

test('Local collections support renaming and moving links while preventing invalid or duplicate entries', () => {
  let snap = defaultSurfCollectionsSnapshot()
  const c1 = applySurfCollectionsMutation(snap, {
    type: 'create-collection',
    name: 'Sosyal Medya'
  })
  assert.equal(c1.ok, true)
  snap = c1.snapshot
  const c2 = applySurfCollectionsMutation(snap, {
    type: 'create-collection',
    name: 'Vibe Coding'
  })
  assert.equal(c2.ok, true)
  snap = c2.snapshot

  const added = applySurfCollectionsMutation(snap, {
    type: 'add-links',
    collectionId: c1.collectionId,
    links: [{ url: 'https://github.com', title: 'GitHub: Where the world builds software' }]
  })
  assert.equal(added.ok, true)
  snap = added.snapshot
  const itemId = snap.items[0].id

  // Rename link title
  const renamed = applySurfCollectionsMutation(snap, {
    type: 'edit-link',
    itemId,
    title: 'GitHub'
  })
  assert.equal(renamed.ok, true)
  snap = renamed.snapshot
  assert.equal(snap.items[0].title, 'GitHub')
  assert.equal(snap.items[0].url, 'https://github.com/')

  // Empty title rejected
  const emptyTitle = applySurfCollectionsMutation(snap, {
    type: 'edit-link',
    itemId,
    title: '   '
  })
  assert.equal(emptyTitle.ok, false)

  // Invalid URL rejected
  const badUrl = applySurfCollectionsMutation(snap, {
    type: 'edit-link',
    itemId,
    url: 'javascript:alert(1)'
  })
  assert.equal(badUrl.ok, false)

  // Move to another collection & block duplicate
  const dupTarget = applySurfCollectionsMutation(snap, {
    type: 'add-links',
    collectionId: c2.collectionId,
    links: [{ url: 'https://github.com', title: 'GH' }]
  })
  assert.equal(dupTarget.ok, true)
  const blockedMove = applySurfCollectionsMutation(dupTarget.snapshot, {
    type: 'edit-link',
    itemId,
    collectionId: c2.collectionId
  })
  assert.equal(blockedMove.ok, false)

  const okMove = applySurfCollectionsMutation(snap, {
    type: 'edit-link',
    itemId,
    collectionId: c2.collectionId
  })
  assert.equal(okMove.ok, true)
  assert.equal(okMove.snapshot.items[0].collectionId, c2.collectionId)
})

test('Address bar inline autocomplete ranks local collections, open tabs, history, and built-ins', () => {
  assert.equal(formatCandidateDisplay('https://www.github.com/'), 'github.com')
  assert.equal(extractHostnamePrefixForHistory('https://www.nitorel.com/profil'), 'nitorel.com')

  // Built-in prefix match
  const gh = rankAddressCompletions('gi')
  assert.ok(gh.length > 0)
  assert.equal(gh[0].inlineText, 'github.com')
  assert.equal(gh[0].url, 'https://github.com/')

  // Explicit scheme preserved
  const withScheme = rankAddressCompletions('https://ni')
  assert.ok(withScheme.length > 0)
  assert.equal(withScheme[0].inlineText, 'https://nitorel.com')

  // Local collection URL outranks built-in suggestions
  const custom = rankAddressCompletions('co', {
    collectionUrls: ['https://codex.nitorel.com/docs']
  })
  assert.ok(custom.length > 0)
  assert.equal(custom[0].display, 'codex.nitorel.com')
  assert.equal(custom[0].inlineText, 'codex.nitorel.com')

  // History hostname string entries work seamlessly
  const hist = rankAddressCompletions('arc', {
    historyEntries: ['archlinux.org', { url: 'https://archive.org/details/books' }]
  })
  assert.equal(hist[0].inlineText, 'archive.org')
  assert.ok(hist.some((c) => c.inlineText === 'archlinux.org'))

  // Multi-word searches and internal surf URLs do not autocomplete
  assert.deepEqual(rankAddressCompletions('nitorel surf'), [])
  assert.deepEqual(rankAddressCompletions('surf://surf'), [])
})
