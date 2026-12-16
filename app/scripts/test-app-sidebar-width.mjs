import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import {
  APP_SIDEBAR_WIDTH_MAX,
  APP_SIDEBAR_WIDTH_MIN,
  clampAppSidebarWidth,
  getMaxAppSidebarWidth
} from '../src/renderer/Core/components/Layout/appSidebarWidth.ts'
import {
  MARKS_WRITINGS_URL,
  isMarksWritingsUrl
} from '../src/renderer/Core/stores/marksWritingsPanel.ts'

test('sidebar apps open at 600px max width on desktop viewports', () => {
  assert.equal(getMaxAppSidebarWidth(1280), 600)
  assert.equal(getMaxAppSidebarWidth(1920), 600)
  assert.equal(getMaxAppSidebarWidth(2560), 600)
  assert.equal(getMaxAppSidebarWidth(Number.NaN), APP_SIDEBAR_WIDTH_MAX)
})

test('sidebar app width clamps cleanly on narrow viewports while preserving manual resize bounds', () => {
  assert.equal(getMaxAppSidebarWidth(1000), 500)
  assert.equal(getMaxAppSidebarWidth(800), APP_SIDEBAR_WIDTH_MIN)
  assert.equal(clampAppSidebarWidth(420, 1920), 420)
  assert.equal(clampAppSidebarWidth(900, 1920), 600)
  assert.equal(clampAppSidebarWidth(200, 1920), 360)
  assert.equal(clampAppSidebarWidth(600, 980), 480)
})

test('AppSidebar initializes appMode width to the maximum app width and clamps on resize', () => {
  const src = readFileSync(
    new URL('../src/renderer/Core/components/Layout/AppSidebar.svelte', import.meta.url),
    'utf8'
  )
  assert.match(src, /let appWidth = \$state\(getMaxAppSidebarWidth\(viewportWidth\)\)/)
  assert.match(src, /clampAppSidebarWidth\(appWidth, viewportWidth\)/)
  assert.match(src, /isNitorelPage\(\$activeSidebarLocation\) \|\| feedcrumbMode/)
})

test('Marks writings sidebar button targets Marks new writing editor and matches only exact HTTPS origin', () => {
  assert.equal(MARKS_WRITINGS_URL, 'https://marks.nitorel.com/app?view=folio&yaz=1')
  assert.equal(isMarksWritingsUrl('https://marks.nitorel.com/app?view=folio&yaz=1'), true)
  assert.equal(isMarksWritingsUrl('https://marks.nitorel.com/app?view=folio'), true)
  assert.equal(isMarksWritingsUrl('https://marks.nitorel.com/app?view=folio&belge=abc'), true)
  for (const other of [
    'https://marks.nitorel.com/app',
    'https://marks.nitorel.com/app?view=library',
    'http://marks.nitorel.com/app?view=folio',
    'https://marks.nitorel.com.evil.test/app?view=folio',
    null,
    ''
  ]) {
    assert.equal(isMarksWritingsUrl(other), false, String(other))
  }

  const nav = readFileSync(
    new URL('../src/renderer/Core/components/NavigationBar/NavigationBar.svelte', import.meta.url),
    'utf8'
  )
  assert.match(nav, /data-marks-writings-sidebar/)
  assert.match(nav, /navigateToUrl\(MARKS_WRITINGS_URL, \{ target: 'sidebar' \}\)/)
  assert.match(nav, /@container navbar \(max-width: 520px\)/)
  assert.match(nav, /@container navbar \(max-width: 440px\)/)

  const loc = readFileSync(
    new URL('../src/renderer/Core/components/NavigationBar/LocationBar.svelte', import.meta.url),
    'utf8'
  )
  assert.match(loc, /:global\(\.location-bar\)\s*\{[^}]*overflow:\s*hidden/s)
  assert.match(loc, /text-overflow:\s*ellipsis/)
})
