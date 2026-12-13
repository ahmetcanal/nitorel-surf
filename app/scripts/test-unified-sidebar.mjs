import assert from 'node:assert/strict'
import test from 'node:test'

import {
  buildMarksCollectionTree,
  hasDuplicateCollectionName,
  normalizeMarksCollectionColor
} from '../src/main/nitorelMarksPolicy.ts'
import {
  assignTabToFolder,
  buildMarksSidebarTree,
  buildTabFolderTree,
  createEmptySidebarFoldersState,
  createTabFolder,
  deleteTabFolder,
  ensureMarksFolderExpanded,
  loadSidebarFoldersState,
  pruneClosedTabs,
  renameTabFolder,
  saveSidebarFoldersState,
  toggleMarksFolderExpanded,
  toggleTabFolderCollapsed
} from '../src/renderer/Core/components/Tabs/sidebarFoldersState.ts'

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
  assert.equal(root.children[0].depth, 1)
  assert.equal(root.children[0].children[0].collection.id, 'c-sub2')
  assert.equal(root.children[0].children[0].depth, 2)
  assert.equal(root.children[0].children[0].bookmarks.length, 1, 'Archived items excluded')
  assert.equal(root.totalCount, 2, 'Total count aggregates nested subfolders')

  // Cycle nodes are safely promoted to root instead of hanging or disappearing.
  assert.ok(tree.some((n) => n.collection.id === 'c-cyc-a'))
  assert.ok(tree.some((n) => n.collection.id === 'c-cyc-b'))

  // Renderer helper builds identical structure.
  const rendererTree = buildMarksSidebarTree(collections, items)
  assert.equal(rendererTree.length, tree.length)
  assert.equal(rendererTree[0].totalCount, 2)
})

test('Marks collection policy: sibling duplicate guard and color normalization match Marks API', () => {
  const cols = [
    { id: 'c1', name: 'Portfolyo', parentId: null },
    { id: 'c2', name: 'Notlar', parentId: 'c1' }
  ]
  assert.equal(hasDuplicateCollectionName(cols, 'portfolyo', null), true)
  assert.equal(hasDuplicateCollectionName(cols, 'Portfolyo', 'c1'), false, 'Different parent allowed')
  assert.equal(hasDuplicateCollectionName(cols, 'notlar', 'c1'), true)
  assert.equal(hasDuplicateCollectionName(cols, 'Notlar', 'c1', 'c2'), false, 'Self rename allowed')

  assert.equal(normalizeMarksCollectionColor('teal'), 'teal')
  assert.equal(normalizeMarksCollectionColor('#e8b9be'), 'rose')
  assert.equal(normalizeMarksCollectionColor('#8fb8cf'), 'teal')
  assert.equal(normalizeMarksCollectionColor('unknown'), 'amber')
})

test('Tab folders: create root & nested subfolders, enforce duplicate/max-depth, assign tabs', () => {
  let state = createEmptySidebarFoldersState()

  const r1 = createTabFolder(state, { id: 'f-work', name: 'Araştırma', color: 'teal' })
  assert.equal(r1.ok, true)
  if (!r1.ok) return
  state = r1.state

  // Reject Turkish case-insensitive duplicate sibling
  const dup = createTabFolder(state, { name: 'araştırma', parentId: null })
  assert.equal(dup.ok, false)
  if (!dup.ok) assert.equal(dup.reason, 'duplicate_name')

  // Nested subfolders up to MAX_TAB_FOLDER_DEPTH (4 levels: depth 0,1,2,3)
  const s1 = createTabFolder(state, { id: 'f-sub1', name: 'Kaynaklar', parentId: 'f-work' })
  assert.equal(s1.ok, true)
  if (!s1.ok) return
  state = s1.state

  const s2 = createTabFolder(state, { id: 'f-sub2', name: 'Makaleler', parentId: 'f-sub1' })
  assert.equal(s2.ok, true)
  if (!s2.ok) return
  state = s2.state

  const s3 = createTabFolder(state, { id: 'f-sub3', name: 'Derin', parentId: 'f-sub2' })
  assert.equal(s3.ok, true)
  if (!s3.ok) return
  state = s3.state

  // 5th level rejected cleanly
  const tooDeep = createTabFolder(state, { name: 'Çok Derin', parentId: 'f-sub3' })
  assert.equal(tooDeep.ok, false)
  if (!tooDeep.ok) assert.equal(tooDeep.reason, 'max_depth')

  // Assign open tabs into folder & subfolder
  state = assignTabToFolder(state, 't1', 'f-work')
  state = assignTabToFolder(state, 't2', 'f-sub1')

  const openTabs = [{ id: 't1' }, { id: 't2' }, { id: 't3' }]
  const built = buildTabFolderTree(state.folders, openTabs, state.tabAssignments)
  assert.equal(built.roots.length, 1)
  assert.equal(built.roots[0].totalTabCount, 2)
  assert.equal(built.roots[0].tabs.map((t) => t.id).join(','), 't1')
  assert.equal(built.roots[0].children[0].tabs.map((t) => t.id).join(','), 't2')
  assert.equal(built.ungroupedTabs.map((t) => t.id).join(','), 't3')
})

test('Tab folders: rename, collapse, delete without losing tabs, prune closed tabs, persist storage', () => {
  const storage = createMemoryStorage()
  let state = createEmptySidebarFoldersState()
  const r1 = createTabFolder(state, { id: 'f1', name: 'Proje' })
  assert.equal(r1.ok, true)
  if (!r1.ok) return
  state = r1.state
  const r2 = createTabFolder(state, { id: 'f2', name: 'Alt', parentId: 'f1' })
  assert.equal(r2.ok, true)
  if (!r2.ok) return
  state = r2.state

  state = assignTabToFolder(state, 't1', 'f1')
  state = assignTabToFolder(state, 't2', 'f2')

  const renamed = renameTabFolder(state, 'f2', 'Alt Klasör')
  assert.equal(renamed.ok, true)
  if (!renamed.ok) return
  state = renamed.state
  assert.equal(state.folders.find((f) => f.id === 'f2')?.name, 'Alt Klasör')

  state = toggleTabFolderCollapsed(state, 'f1')
  assert.equal(state.folders.find((f) => f.id === 'f1')?.collapsed, true)

  // Deleting parent folder promotes child folder to root and keeps t1 ungrouped (never lost)
  state = deleteTabFolder(state, 'f1')
  assert.equal(state.folders.length, 1)
  assert.equal(state.folders[0].id, 'f2')
  assert.equal(state.folders[0].parentId, null)
  assert.equal(state.tabAssignments.t1, undefined)
  assert.equal(state.tabAssignments.t2, 'f2')

  // Prune closed tabs
  state = pruneClosedTabs(state, new Set(['t1']))
  assert.equal(state.tabAssignments.t2, undefined)

  // Marks expansion helpers + storage roundtrip
  state = ensureMarksFolderExpanded(state, 'col-portfolyo')
  assert.equal(state.expandedMarksIds.includes('col-portfolyo'), true)
  state = toggleMarksFolderExpanded(state, 'col-portfolyo')
  assert.equal(state.expandedMarksIds.includes('col-portfolyo'), false)
  state = ensureMarksFolderExpanded(state, 'col-portfolyo')

  saveSidebarFoldersState(state, storage)
  const reloaded = loadSidebarFoldersState(storage)
  assert.deepEqual(reloaded.folders, state.folders)
  assert.deepEqual(reloaded.expandedMarksIds, ['col-portfolyo'])
  assert.equal(reloaded.localNotebooksCollapsed, true)
})
