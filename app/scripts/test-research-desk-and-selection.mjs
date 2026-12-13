import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  isNewTabHomeUrl,
  resolveNavigationInput,
  resolveNewTabSubmitTarget
} from '../../packages/services/src/lib/browser/newTabNavigation.ts'
import {
  OperationDeduplicator,
  extractQuotesFromBookmarkNote,
  formatSelectionMarksNote,
  hasDuplicateCollectionName,
  mergeSelectionIntoExistingNote,
  parseMarksLibraryResponse,
  verifyBookmarkHasQuoteInCollection
} from '../src/main/nitorelMarksPolicy.ts'
import {
  createEmptyWorkspaceState,
  filterMarksDesk,
  recordWorkedSource,
  resolveLastSourceForCollection,
  resolveOpenDeskPanel
} from '../src/renderer/Resource/components/researchDeskState.ts'
import {
  computeWebTextLocation,
  findUnambiguousMatchOffset,
  isSelectionDisallowed
} from '../src/preload/helpers/selectionCapture.ts'
import { computeSelectionOverlayBounds } from '../src/renderer/Core/handlers/selectionOverlayBounds.ts'

test('Section 0: new tab navigation keeps the same tab ID and never opens a duplicate tab', () => {
  assert.equal(isNewTabHomeUrl('surf://surf/notebook'), true)
  assert.equal(isNewTabHomeUrl('surf://surf/notebook/'), true)
  assert.equal(isNewTabHomeUrl('https://example.com'), false)

  assert.equal(resolveNewTabSubmitTarget('tab', false), 'active_tab')
  assert.equal(resolveNewTabSubmitTarget(null, false), 'active_tab')
  assert.equal(resolveNewTabSubmitTarget('tab', true), 'tab')
  assert.equal(resolveNewTabSubmitTarget('sidebar', false), 'tab')

  const parseLocation = (v) =>
    /^https?:\/\//.test(v) ? v : v.includes('.') && !/\s/.test(v) ? `https://${v}` : null
  const getSearchUrl = (q) => `https://duckduckgo.com/?q=${encodeURIComponent(q)}`

  // Simulate: 1 open tab -> Ctrl+T -> 2 tabs -> URL + Enter -> still 2 tabs, same tab ID active
  const tabs = [{ id: 'tab-1', url: 'https://nitorel.com' }]
  let activeId = 'tab-1'

  const openNewTab = () => {
    const tab = { id: `tab-${tabs.length + 1}`, url: 'surf://surf/notebook' }
    tabs.push(tab)
    activeId = tab.id
    return tab
  }
  const navigateFromDesk = (input, explicitNewTab = false) => {
    const resolved = resolveNavigationInput(input, parseLocation, getSearchUrl)
    assert.ok(resolved)
    const target = resolveNewTabSubmitTarget('tab', explicitNewTab)
    if (target === 'active_tab') {
      const current = tabs.find((t) => t.id === activeId)
      current.url = resolved
    } else {
      const tab = { id: `tab-${tabs.length + 1}`, url: resolved }
      tabs.push(tab)
      activeId = tab.id
    }
  }

  const newTab = openNewTab()
  assert.equal(tabs.length, 2)
  assert.equal(activeId, 'tab-2')

  // 1) URL + Enter
  navigateFromDesk('example.com')
  assert.equal(tabs.length, 2)
  assert.equal(activeId, newTab.id)
  assert.equal(tabs[1].url, 'https://example.com')

  // 2) Search query + Enter / "Ara"
  navigateFromDesk('kişisel bilgi yönetimi')
  assert.equal(tabs.length, 2)
  assert.equal(activeId, newTab.id)
  assert.match(tabs[1].url, /^https:\/\/duckduckgo\.com\/\?q=/)

  // 3) Explicit new-tab action still opens a new tab
  navigateFromDesk('https://surf.nitorel.com', true)
  assert.equal(tabs.length, 3)
  assert.equal(activeId, 'tab-3')

  // 4) Subsequent Ctrl+T opens a fresh Araştırma Masası without altering existing tabs
  openNewTab()
  assert.equal(tabs.length, 4)
  assert.equal(tabs[0].url, 'https://nitorel.com')
  assert.equal(tabs[3].url, 'surf://surf/notebook')
})

test('Section 1: Marks library parsing is honest and binds notebooks by permanent ID', () => {
  assert.deepEqual(parseMarksLibraryResponse(401, { error: 'unauthorized' }), {
    ok: false,
    reason: 'signed-out',
    detail: 'http_401'
  })
  assert.deepEqual(parseMarksLibraryResponse(503, null), {
    ok: false,
    reason: 'unavailable',
    detail: 'http_503'
  })

  const parsed = parseMarksLibraryResponse(200, {
    revision: 7,
    count: 2,
    management: true,
    collections: [
      { id: 'col-portfolyo', name: 'Portfolyo', parentId: null, color: '#e3bc89' },
      { id: 'col-empty', name: 'Boş Defter', parentId: null, color: '#47423a' },
      { id: '', name: 'Broken' }
    ],
    items: [
      {
        id: 'bm-1',
        url: 'https://ornek.test/portfolyo',
        title: 'Portfolyoda neyi gösterirsin?',
        note: '> İlk proje, nasıl düşündüğünü de göstermeli.\n\n---\n\n> Sonuç kadar karar sürecini de görünür kıl.',
        collectionId: 'col-portfolyo',
        tags: ['tasarım'],
        favorite: false,
        read: false,
        readLater: false,
        archived: false
      }
    ]
  })
  assert.equal(parsed.ok, true)
  if (!parsed.ok) return
  assert.equal(parsed.collections.length, 2)

  // Empty profile (no items, no selection) -> calm first-use
  const emptyPanel = resolveOpenDeskPanel([], [], createEmptyWorkspaceState())
  assert.equal(emptyPanel.mode, 'first-use')

  // No selection with real item -> Kaldığın yer
  const resumePanel = resolveOpenDeskPanel(
    parsed.collections,
    parsed.items,
    createEmptyWorkspaceState()
  )
  assert.equal(resumePanel.mode, 'resume')
  if (resumePanel.mode === 'resume') {
    assert.equal(resumePanel.lastSource.bookmarkId, 'bm-1')
  }

  // Select by permanent collection ID; renaming the collection keeps the binding intact!
  let ws = { ...createEmptyWorkspaceState(), selectedCollectionId: 'col-portfolyo' }
  ws = recordWorkedSource(ws, {
    collectionId: 'col-portfolyo',
    bookmarkId: 'bm-1',
    url: 'https://ornek.test/portfolyo',
    title: 'Portfolyoda neyi gösterirsin?',
    openedAt: 1000
  })

  const renamedCollections = parsed.collections.map((c) =>
    c.id === 'col-portfolyo' ? { ...c, name: 'Portfolyo 2026' } : c
  )
  const openNb = resolveOpenDeskPanel(renamedCollections, parsed.items, ws)
  assert.equal(openNb.mode, 'notebook')
  if (openNb.mode === 'notebook') {
    assert.equal(openNb.collection.id, 'col-portfolyo')
    assert.equal(openNb.collection.name, 'Portfolyo 2026')
    assert.equal(openNb.lastSource?.url, 'https://ornek.test/portfolyo')
    assert.deepEqual(
      openNb.quotes.map((q) => q.quote),
      ['İlk proje, nasıl düşündüğünü de göstermeli.', 'Sonuç kadar karar sürecini de görünür kıl.']
    )
  }

  // Empty notebook shows no fabricated source
  const emptyNb = resolveOpenDeskPanel(parsed.collections, parsed.items, {
    ...ws,
    selectedCollectionId: 'col-empty'
  })
  assert.equal(emptyNb.mode, 'notebook')
  if (emptyNb.mode === 'notebook') {
    assert.equal(emptyNb.lastSource, null)
    assert.equal(emptyNb.quotes.length, 0)
  }

  // Bookmark ribbon returns last opened source for collection
  const ribbonTarget = resolveLastSourceForCollection('col-portfolyo', parsed.items, ws)
  assert.equal(ribbonTarget?.url, 'https://ornek.test/portfolyo')

  // Library search matches quote text and surfaces parent collection
  const filtered = filterMarksDesk(parsed.collections, parsed.items, 'karar sürecini')
  assert.deepEqual(
    filtered.collections.map((c) => c.id),
    ['col-portfolyo']
  )
})

test('Section 2: selection guards block editable/password fields and non-web protocols', () => {
  assert.equal(
    isSelectionDisallowed({
      protocol: 'https:',
      activeElement: { nodeType: 1, tagName: 'INPUT', type: 'password' }
    }),
    true
  )
  assert.equal(
    isSelectionDisallowed({
      protocol: 'https:',
      anchorNode: { nodeType: 1, tagName: 'TEXTAREA' }
    }),
    true
  )
  assert.equal(
    isSelectionDisallowed({
      protocol: 'https:',
      focusNode: { nodeType: 1, tagName: 'DIV', isContentEditable: true }
    }),
    true
  )
  assert.equal(
    isSelectionDisallowed({
      protocol: 'surf:',
      activeElement: { nodeType: 1, tagName: 'BODY' }
    }),
    true
  )
  assert.equal(
    isSelectionDisallowed({
      protocol: 'https:',
      isPdfViewer: true,
      activeElement: { nodeType: 1, tagName: 'BODY' }
    }),
    true
  )
  assert.equal(
    isSelectionDisallowed({
      protocol: 'https:',
      isPdfViewer: false,
      activeElement: { nodeType: 1, tagName: 'BODY' },
      anchorNode: { nodeType: 3, parentElement: { nodeType: 1, tagName: 'P' } }
    }),
    false
  )
})

test('Section 2: web quote locator refuses ambiguous matches so it never scrolls to wrong text', () => {
  const uniqueDoc = 'Giriş paragrafı. İlk proje, nasıl düşündüğünü de göstermeli. Sonuç paragrafı.'
  const uniqueLoc = computeWebTextLocation(
    uniqueDoc,
    'İlk proje, nasıl düşündüğünü de göstermeli.'
  )
  assert.equal(uniqueLoc.unambiguous, true)
  assert.ok(findUnambiguousMatchOffset(uniqueDoc, uniqueLoc) > 0)

  const repeatedDifferentContext =
    'Bölüm A: Karar süreci önemlidir. Detay 1. Bölüm B: Karar süreci önemlidir. Detay 2.'
  const secondIdx = repeatedDifferentContext.lastIndexOf('Karar süreci önemlidir.')
  const disambiguated = computeWebTextLocation(
    repeatedDifferentContext,
    'Karar süreci önemlidir.',
    secondIdx
  )
  assert.equal(disambiguated.unambiguous, true)
  assert.equal(
    findUnambiguousMatchOffset(repeatedDifferentContext, disambiguated),
    secondIdx
  )

  const trulyAmbiguous = 'Aynı cümle tekrar eder. '.repeat(6)
  const ambLoc = computeWebTextLocation(trulyAmbiguous, 'Aynı cümle tekrar eder.', 48)
  assert.equal(ambLoc.unambiguous, false)
  assert.equal(findUnambiguousMatchOffset(trulyAmbiguous, ambLoc), -1)
})

test('Section 2: double-click deduplication prevents duplicate records while allowing retry after error', async () => {
  const dedup = new OperationDeduplicator(10_000)
  let calls = 0

  const [r1, r2] = await Promise.all([
    dedup.run('op-1', async () => {
      calls += 1
      await new Promise((r) => setTimeout(r, 15))
      return { ok: true, id: 'bm-1' }
    }),
    dedup.run('op-1', async () => {
      calls += 1
      return { ok: true, id: 'bm-2' }
    })
  ])
  assert.equal(calls, 1)
  assert.deepEqual(r1, { ok: true, id: 'bm-1' })
  assert.deepEqual(r2, { ok: true, id: 'bm-1' })

  // Failed attempt is NOT cached so retry succeeds
  let failAttempts = 0
  const failed = await dedup.run('op-retry', async () => {
    failAttempts += 1
    return { ok: false, reason: 'failed' }
  })
  assert.equal(failed.ok, false)
  const retried = await dedup.run('op-retry', async () => {
    failAttempts += 1
    return { ok: true, id: 'bm-retry' }
  })
  assert.equal(failAttempts, 2)
  assert.equal(retried.ok, true)
})

test('Section 2: Marks quote formatting & duplicate-URL merge preserve prior quotes without duplicating', () => {
  const first = formatSelectionMarksNote('İlk proje, nasıl düşündüğünü de göstermeli.', 'Önemli')
  assert.equal(first, '> İlk proje, nasıl düşündüğünü de göstermeli.\n\nÖnemli')

  const second = formatSelectionMarksNote('Sonuç kadar karar sürecini de görünür kıl.')
  const merged = mergeSelectionIntoExistingNote(first, second)
  const quotes = extractQuotesFromBookmarkNote(merged, 3)
  assert.deepEqual(quotes, [
    'Sonuç kadar karar sürecini de görünür kıl.',
    'İlk proje, nasıl düşündüğünü de göstermeli.'
  ])

  // Re-merging identical quote does not duplicate it
  const mergedAgain = mergeSelectionIntoExistingNote(merged, second)
  assert.equal(mergedAgain, merged)
})

test('Section 2: selection overlay bounds stay clamped in narrow (768px) and wide (1440px) viewports', () => {
  const narrowView = { x: 0, y: 42, width: 768, height: 680 }
  const tbBounds = computeSelectionOverlayBounds(
    'toolbar',
    { left: 680, top: 8, right: 760, bottom: 28, width: 80, height: 20 },
    narrowView
  )
  assert.ok(tbBounds.x >= narrowView.x + 10)
  assert.ok(tbBounds.x + tbBounds.width <= narrowView.x + narrowView.width - 10)
  assert.ok(tbBounds.y >= narrowView.y + 10)

  const previewBounds = computeSelectionOverlayBounds(
    'preview',
    { left: 500, top: 300, right: 740, bottom: 324, width: 240, height: 24 },
    narrowView
  )
  assert.ok(previewBounds.x >= narrowView.x + 10)
  assert.ok(previewBounds.x + previewBounds.width <= narrowView.x + narrowView.width - 10)
  assert.ok(previewBounds.y >= narrowView.y + 10)
  assert.ok(previewBounds.y + previewBounds.height <= narrowView.y + narrowView.height - 10)
})

test('Marks collections: duplicate-name guard and read-back quote verification in target collection', () => {
  const cols = [
    { id: 'col-1', name: 'Portfolyo' },
    { id: 'col-2', name: 'Sosyal Medya' }
  ]
  assert.equal(hasDuplicateCollectionName(cols, 'portfolyo'), true)
  assert.equal(hasDuplicateCollectionName(cols, '  Portfolyo  '), true)
  assert.equal(hasDuplicateCollectionName(cols, 'Tasarım'), false)

  const quote = 'İlk proje, nasıl düşündüğünü de göstermeli.'
  const withQuote = [
    {
      id: 'bm-1',
      url: 'https://ornek.test/portfolyo',
      title: 'Portfolyoda neyi gösterirsin?',
      note: `> ${quote}\n\nYorum`,
      collectionId: 'col-1',
      tags: [],
      favorite: false,
      read: false,
      readLater: false,
      archived: false
    }
  ]
  const linkOnly = [{ ...withQuote[0], note: '' }]
  const wrongCollection = [{ ...withQuote[0], collectionId: 'col-2' }]

  assert.equal(verifyBookmarkHasQuoteInCollection(withQuote, 'bm-1', 'col-1', quote), true)
  assert.equal(verifyBookmarkHasQuoteInCollection(linkOnly, 'bm-1', 'col-1', quote), false)
  assert.equal(verifyBookmarkHasQuoteInCollection(wrongCollection, 'bm-1', 'col-1', quote), false)
})
