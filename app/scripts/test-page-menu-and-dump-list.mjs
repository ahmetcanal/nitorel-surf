import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  buildPageMenu,
  isSelectablePageMenuId,
  marksResearchUrl,
  shortenSelection,
  tidySeparators
} from '../src/main/pageMenuPolicy.ts'
import {
  isDumpSharedId,
  isUnchangedDumpAnswer,
  parseDumpNotes,
  parseDumpSharedLists,
  stripDumpListLink
} from '../src/main/nitorelDumpPolicy.ts'
import { nextDumpPollDelay } from '../src/renderer/Resource/components/pinnedDumpPoll.ts'
import {
  createEmptyWorkspaceState,
  FOLDER_TAB,
  loadWorkspaceState,
  pinDump,
  renamePinnedDump,
  resolveCover,
  resolveCoverPalette,
  resolveDeskTab,
  saveWorkspaceState,
  unpinDump
} from '../src/renderer/Resource/components/researchDeskState.ts'

const context = (overrides = {}) => ({
  isWebPage: true,
  isEditable: false,
  selection: '',
  linkURL: '',
  mediaType: 'none',
  misspelledWord: '',
  suggestions: [],
  canCut: true,
  canCopy: true,
  canPaste: true,
  canGoBack: false,
  canGoForward: false,
  canLookUp: false,
  spaces: [],
  ...overrides
})
const ids = (entries) =>
  entries.flatMap((e) =>
    e.type === 'item' ? [e.id] : e.type === 'submenu' ? [`>${e.label}`] : ['-']
  )

test('an empty spot on a page offers navigation and page actions', () => {
  assert.deepEqual(ids(buildPageMenu(context())), [
    'back',
    'forward',
    'reload',
    '-',
    'page-to-marks',
    'reading-list',
    'summarize-page',
    '-',
    'select-all',
    '-',
    'inspect'
  ])
})

test('a selection puts copy first and folds the page actions away', () => {
  const entries = buildPageMenu(context({ selection: ' rakipleri ' }))
  assert.deepEqual(ids(entries), [
    'copy',
    '-',
    'selection-to-dump',
    'highlight',
    '>Kaynakça olarak kopyala',
    'translate',
    'search-google',
    'search-perplexity',
    'selection-to-research',
    '-',
    '>Sayfa',
    '-',
    'inspect'
  ])
  assert.ok(
    ids(buildPageMenu(context({ selection: 'a'.repeat(60) }))).includes('summarize-selection')
  )
})

test('the paper search carries the selection after the hash, out of every server log', () => {
  const url = new URL(marksResearchUrl('  Uyku\n ve bellek & #1 '))
  assert.equal(
    url.origin + url.pathname + url.search,
    'https://marks.nitorel.com/app?view=research&bolum=kesfet'
  )
  assert.equal(new URLSearchParams(url.hash.slice(1)).get('soru'), 'Uyku ve bellek & #1')
  const long = new URL(marksResearchUrl('😀'.repeat(400)))
  assert.equal(new URLSearchParams(long.hash.slice(1)).get('soru'), '😀'.repeat(300))
  assert.doesNotThrow(() => marksResearchUrl('a\ud83d'))
})

test('links, media and text fields each get their own actions', () => {
  const link = ids(buildPageMenu(context({ linkURL: 'https://nitorel.com' })))
  for (const id of [
    'open-link',
    'open-link-sidebar',
    'glance',
    'copy-link',
    'link-to-marks',
    'save-link'
  ])
    assert.ok(link.includes(id), id)
  const mail = ids(buildPageMenu(context({ linkURL: 'mailto:a@example.com' })))
  assert.ok(mail.includes('copy-link'))
  assert.ok(!mail.includes('glance') && !mail.includes('link-to-marks'))

  const image = ids(buildPageMenu(context({ mediaType: 'image' })))
  assert.ok(image.includes('copy-image') && image.includes('save-media'))
  const video = ids(buildPageMenu(context({ mediaType: 'video' })))
  assert.ok(video.includes('save-media') && !video.includes('copy-image'))

  const field = buildPageMenu(context({ isWebPage: false, isEditable: true }))
  assert.deepEqual(ids(field), ['cut', 'copy', 'paste', 'select-all', '-', 'inspect'])
  assert.equal(field[0].disabled, true)
  assert.equal(field[2].disabled ?? false, false)
})

test('spelling suggestions and notebooks keep their identity', () => {
  const typo = buildPageMenu(
    context({
      isEditable: true,
      selection: 'mrhaba',
      misspelledWord: 'mrhaba',
      suggestions: ['merhaba']
    })
  )
  assert.deepEqual(ids(typo).slice(0, 3), ['suggestion:0', 'learn-spelling', '-'])

  const spaces = [
    { id: 'a', name: 'A', pinned: false, linked: false },
    { id: 'b', name: 'B', pinned: true, linked: false },
    { id: 'c', name: 'C', pinned: false, linked: true }
  ]
  const menu = buildPageMenu(context({ linkURL: 'https://nitorel.com', spaces }))
  const notebooks = menu.find((e) => e.type === 'submenu' && e.label === 'Deftere kaydet')
  assert.deepEqual(ids(notebooks.items), ['save-link-to:b', '-', 'save-link-to:a'])
})

test('only an enabled entry that was really offered can be run', () => {
  const entries = buildPageMenu(context({ selection: 'metin' }))
  assert.equal(isSelectablePageMenuId(entries, 'copy'), true)
  assert.equal(isSelectablePageMenuId(entries, 'summarize-page'), true)
  assert.equal(isSelectablePageMenuId(entries, 'paste'), false)
  assert.equal(isSelectablePageMenuId(buildPageMenu(context()), 'back'), false)
})

test('labels are shortened by character and separators never double up', () => {
  assert.equal(shortenSelection('kısa   metin'), 'kısa metin')
  assert.equal([...shortenSelection('😀'.repeat(40))].length, 25)
  const sep = { type: 'separator' }
  const x = { type: 'item', id: 'x', label: 'x' }
  assert.deepEqual(tidySeparators([sep, x, sep, sep, x, sep]), [x, sep, x])
})

test('Dump notes: own list tag is hidden, snoozed notes wait, broken answers are not "empty"', () => {
  assert.equal(stripDumpListLink('Süt al\n[[Alışveriş]]', 'alışveriş'), 'Süt al')
  assert.equal(stripDumpListLink('Süt [[Ev]] [[Alışveriş]]', 'Alışveriş'), 'Süt [[Ev]]')
  assert.equal(stripDumpListLink('Süt [[Ev]]', ''), 'Süt [[Ev]]')

  const note = { id: '1', text: 'Süt [[Ev]]', createdAt: 5, done: false }
  assert.deepEqual(
    parseDumpNotes(
      { revision: 'r1', count: 2, items: [note, { ...note, id: '2', snoozedUntil: 200 }] },
      'Ev',
      100
    ),
    { revision: 'r1', count: 2, notes: [{ id: '1', text: 'Süt', createdAt: 5, done: false }] }
  )
  assert.equal(parseDumpNotes({ error: 'x' }, ''), null)
  assert.equal(parseDumpNotes({ revision: 'r', count: 1, items: [{ id: 1 }] }, ''), null)
})

test('booklet covers and the pinned lists survive a reload; bad values do not', () => {
  const store = new Map()
  const storage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) }
  saveWorkspaceState(
    {
      ...createEmptyWorkspaceState(),
      covers: {
        a: { icon: '🎮', pattern: 'grid' },
        b: { icon: '<img>', pattern: 'evil' }
      },
      pinnedDumpLists: ['', { id: 'a', name: 'Ev' }],
      deskTab: 'shared:a'
    },
    storage
  )
  const state = loadWorkspaceState(storage)
  assert.deepEqual(state.covers, { a: { icon: '🎮', pattern: 'grid' } })
  assert.deepEqual(state.pinnedDumpLists, ['', { id: 'a', name: 'Ev' }])
  assert.equal(resolveDeskTab(state), 'shared:a')
  assert.deepEqual(resolveCover(state, 'constructor'), { icon: '', pattern: 'plain' })
  assert.deepEqual(createEmptyWorkspaceState().pinnedDumpLists, [])
})

test('the one list pinned in 0.2.0-59 becomes the first tab; broken pins are dropped', () => {
  const load = (stored) => loadWorkspaceState({ getItem: () => JSON.stringify(stored) })
  const old = load({ pinnedDumpList: { id: 'a', name: 'Ev', extra: 1 } })
  assert.deepEqual(old.pinnedDumpLists, [{ id: 'a', name: 'Ev' }])
  assert.equal(resolveDeskTab(old), 'shared:a')
  assert.deepEqual(load({ pinnedDumpList: '' }).pinnedDumpLists, [''])
  assert.deepEqual(load({ pinnedDumpList: null }).pinnedDumpLists, [])
  assert.deepEqual(load({}).pinnedDumpLists, [])
  // Unpinning everything stays that way, even with the old value still around.
  assert.deepEqual(load({ pinnedDumpLists: [], pinnedDumpList: 'x' }).pinnedDumpLists, [])
  assert.deepEqual(load({ pinnedDumpLists: 'x' }).pinnedDumpLists, [])
  assert.deepEqual(
    load({ pinnedDumpLists: ['a', { id: 1, name: 'x' }, 'a', 5, 'b', 'c', 'd'] }).pinnedDumpLists,
    ['a', 'b', 'c']
  )
})

test('up to three lists get a tab, and the open tab always exists', () => {
  let state = createEmptyWorkspaceState()
  assert.equal(resolveDeskTab(state), FOLDER_TAB)
  const home = { id: 'a', name: 'Ev' }
  for (const pin of ['', 'Etsy', home]) state = pinDump(state, pin)
  assert.equal(resolveDeskTab(state), 'shared:a')
  assert.equal(pinDump(state, 'dördüncü'), state)
  // Pinning a list again only opens it.
  assert.equal(resolveDeskTab(pinDump(state, 'Etsy')), 'list:Etsy')
  assert.equal(pinDump(state, 'Etsy').pinnedDumpLists.length, 3)

  state = renamePinnedDump(state, { id: 'a', name: 'Yeni ad' })
  assert.deepEqual(state.pinnedDumpLists[2], { id: 'a', name: 'Yeni ad' })
  assert.equal(resolveDeskTab(state), 'shared:a')

  state = unpinDump(state, 'shared:a')
  assert.equal(resolveDeskTab(state), 'list:')
  // Removing a list in the background leaves the folder open.
  state = unpinDump({ ...state, deskTab: FOLDER_TAB }, 'list:Etsy')
  assert.equal(resolveDeskTab(state), FOLDER_TAB)
  assert.deepEqual(state.pinnedDumpLists, [''])
})

test('shared Dump lists: only well-formed ids and names reach the card', () => {
  const id = '11111111-1111-4111-8111-111111111111'
  assert.deepEqual(
    parseDumpSharedLists({
      lists: [{ id, name: ' Ev ' }, { id: '../x', name: 'Kötü' }, { id, name: ' ' }, null]
    }),
    [{ id, name: 'Ev' }]
  )
  assert.deepEqual(parseDumpSharedLists({ error: 'x' }), [])
  assert.deepEqual(parseDumpSharedLists(null), [])
  assert.equal(isDumpSharedId(`${id}/..`), false)
})

test('the pinned list keeps asking Dump for changes and backs off on failures', () => {
  assert.equal(nextDumpPollDelay(0), 15_000)
  assert.equal(nextDumpPollDelay(2), 60_000)
  assert.equal(nextDumpPollDelay(50), 300_000)
  assert.equal(isUnchangedDumpAnswer({ unchanged: true, revision: 'r' }, 'r'), true)
  assert.equal(isUnchangedDumpAnswer({ unchanged: true, revision: 'r' }, 'eski'), false)
  // An older server ignores `known` and sends the notes.
  assert.equal(isUnchangedDumpAnswer({ revision: 'r', items: [] }, 'r'), false)
  assert.equal(isUnchangedDumpAnswer({ unchanged: true, revision: undefined }, undefined), false)
})

test('every folder color has its own cover, whatever its place on the shelf', () => {
  const backgrounds = ['amber', 'teal', 'violet', 'rose', 'ink'].map((c) => {
    assert.deepEqual(resolveCoverPalette(c, 0), resolveCoverPalette(c, 3))
    return resolveCoverPalette(c, 0).bg
  })
  assert.equal(new Set(backgrounds).size, 5)
})
