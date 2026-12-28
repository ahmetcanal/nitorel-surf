import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { test } from 'node:test'

const { normalizeSurfState } = await import('../src/main/surfStatePolicy.ts')
const repoRoot = resolve(import.meta.dirname, '..', '..')

test('normalizeSurfState preserves optional mobileTabs and strips credentials/queries', () => {
  const base = {
    version: 1,
    format: 'nitorel-surf-sidebar',
    workspaces: [{ id: 'w1', name: 'Genel', color: 'amber' }],
    activeWorkspaceId: 'w1',
    tabs: [
      {
        id: 't1',
        workspaceId: 'w1',
        url: 'https://nitorel.surf/',
        title: 'Nitorel Surf',
        customTitle: '',
        pinned: false
      }
    ],
    collections: { version: 1, collections: [], items: [], selectedCollectionId: null },
    groups: [],
    archive: { minutes: 0, ids: [] },
    routing: { enabled: false, rules: [] },
    sidebar: {
      width: 280,
      pinnedGridColumns: 5,
      expandedCollectionIds: [],
      collectionsSectionCollapsed: false,
      localNotebooksCollapsed: false
    },
    githubRepos: []
  }

  const withoutMobile = normalizeSurfState(base)
  assert.equal('mobileTabs' in withoutMobile, false)

  const withMobile = normalizeSurfState({
    ...base,
    mobileTabs: [
      {
        id: 'mob-1',
        url: 'https://example.com/article?utm_source=phone#top',
        title: 'Telefondan Gelen',
        sentAt: '2026-12-28T17:00:00Z'
      }
    ]
  })
  assert.equal(withMobile.mobileTabs?.length, 1)
  assert.equal(withMobile.mobileTabs?.[0].url, 'https://example.com/article')

  assert.throws(() =>
    normalizeSurfState({
      ...base,
      mobileTabs: [{ id: 'mob-2', url: 'javascript:alert(1)', title: 'Bad', sentAt: '2026-12-28' }]
    })
  )
})

test('Phase 8 desktop and Android wiring is intact', () => {
  const normalWin = readFileSync(resolve(repoRoot, 'app/src/main/normalWindow.ts'), 'utf8')
  assert.match(normalWin, /assertOrdinarySessionPartition\(NORMAL_PARTITION\)/)
  assert.match(normalWin, /createNormalBrowserWindow/)

  const appMenu = readFileSync(resolve(repoRoot, 'app/src/main/appMenu.ts'), 'utf8')
  assert.match(appMenu, /Yeni Pencere/)
  assert.match(appMenu, /CmdOrCtrl\+N/)

  const navBar = readFileSync(
    resolve(repoRoot, 'app/src/renderer/Core/components/NavigationBar/NavigationBar.svelte'),
    'utf8'
  )
  assert.match(navBar, /data-site-info-panel/)
  assert.match(navBar, /site_zoom_levels/)
  assert.match(navBar, /clearSiteDataForOrigin/)

  const resourceMenu = readFileSync(
    resolve(repoRoot, 'app/src/renderer/Core/components/NavigationBar/ResourceMenu.svelte'),
    'utf8'
  )
  assert.match(resourceMenu, /Son Kapatılan Sekmeler/)
  assert.match(resourceMenu, /Yeni Pencere/)

  const tabSearch = readFileSync(
    resolve(repoRoot, 'app/src/renderer/Core/components/NavigationBar/TabSearchModal.svelte'),
    'utf8'
  )
  assert.match(tabSearch, /searchReadingList/)
  assert.match(tabSearch, /listMobileTabs/)
  assert.match(tabSearch, /reopenClosedTabAt/)

  const pdfToolbar = readFileSync(
    resolve(repoRoot, 'app/src/renderer/PDF/components/Toolbar/Toolbar.svelte'),
    'utf8'
  )
  assert.match(pdfToolbar, /copyPdfSelectionQuote/)

  const androidManifest = readFileSync(
    resolve(repoRoot, 'android/app/src/main/AndroidManifest.xml'),
    'utf8'
  )
  assert.match(androidManifest, /SurfWidgetProvider/)

  const androidMain = readFileSync(
    resolve(repoRoot, 'android/app/src/main/java/com/nitorel/surf/MainActivity.kt'),
    'utf8'
  )
  assert.match(androidMain, /sendTabToDesktop/)
  assert.match(androidMain, /askCustomSearchEngine/)
  assert.match(androidMain, /R\.string\.action_undo/)
})
