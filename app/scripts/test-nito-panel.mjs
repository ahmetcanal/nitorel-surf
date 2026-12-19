import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { NITO_PANEL_URL, isNitoPanelUrl } from '../src/renderer/Core/stores/nitoPanel.ts'
import { normalizeDeskCustomization, resetDeskCustomization } from '../src/shared/deskCustomization.ts'

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8')

test('Surf assistant uses a fixed first-party HTTPS URL without active-tab context', () => {
  assert.equal(NITO_PANEL_URL, 'https://nitorel.surf/sor')
  assert.equal(isNitoPanelUrl(NITO_PANEL_URL), true)
  for (const url of [
    null, 'http://nitorel.surf/sor',
    'https://nitorel.surf.evil.test/sor',
    'https://u:p@nitorel.surf/sor',
    'https://nitorel.surf:444/sor',
    'https://nitorel.com/nito.html?surface=surf', 'https://nitorel.surf/sor?context=private', 'https://nitorel.surf/sor#private', 'https://nitorel.surf/other'
  ]) assert.equal(isNitoPanelUrl(url), false)
})

test('Surf assistant toolbar is enabled by default, configurable and resettable', () => {
  assert.equal(normalizeDeskCustomization(undefined).toolbar_nito, true)
  assert.equal(normalizeDeskCustomization({ toolbar_nito: false }).toolbar_nito, false)
  assert.equal(resetDeskCustomization().toolbar_nito, true)
  assert.match(read('../src/renderer/Resource/components/NitorelStrip.svelte'), /data-cust-toggle-nito/)
})

test('Sor toggles the existing sidebar and does not create a new IPC/provider integration', () => {
  const nav = read('../src/renderer/Core/components/NavigationBar/NavigationBar.svelte')
  const handler = nav.match(/function handleOpenNito\(\) \{[\s\S]*?\n  \}/)?.[0]
  assert.ok(handler)
  assert.match(handler, /if \(nitoOpen\) viewManager\.setSidebarState\(\{ open: false \}\)/)
  assert.match(handler, /browser\.navigateToUrl\(NITO_PANEL_URL, \{ target: 'sidebar' \}\)/)
  assert.doesNotMatch(handler, /fetch|executeJavaScript|ipc|activeTab|apiKey|selection/)
  assert.match(nav, /\{#if deskConfig\.toolbar_nito\}/)
  assert.match(nav, /data-nito-sidebar/)
  assert.match(nav, /aria-pressed=\{nitoOpen\}/)
  const sidebar = read('../src/renderer/Core/components/Layout/AppSidebar.svelte')
  assert.match(sidebar, /location=\{ViewLocation\.Sidebar\}/)
  assert.match(sidebar, /data-sidebar-app-open-tab/)
  assert.match(sidebar, /data-sidebar-app-refresh/)
})
