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
  const handler = nav.match(/function handleOpenNito\(\) \{[\s\S]*?\n {2}\}/)?.[0]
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

test('Surf assistant stays in the sidebar and cannot be opened as a tab via sidebar tools', () => {
  const sidebar = read('../src/renderer/Core/components/Layout/AppSidebar.svelte')
  assert.match(sidebar, /const surfAssistantMode = \$derived\(isNitoPanelUrl\(\$activeSidebarLocation\)\)/)
  assert.match(sidebar, /if \(isNitoPanelUrl\(targetUrl\) \|\|/)
  assert.match(sidebar, /\{#if !surfAssistantMode\}\s*<button[\s\S]*?data-sidebar-app-open-tab[\s\S]*?<\/button>\s*\{\/if\}/)
  assert.match(sidebar, /data-sidebar-app-refresh/)
  const menu = read('../src/renderer/Core/components/NavigationBar/ResourceMenu.svelte')
  assert.match(menu, /conditionalArrayItem<CtxItem>\(\s*tab !== undefined\s*\|\|\s*!isNitoPanelUrl\(\$activeLocation\)/)
  assert.match(menu, /if \(!isNitoPanelUrl\(\$activeLocation\)\) browser\.moveSidebarViewToTab\(\)/)
})

test('context is staged only through trusted main renderer and fixed sidebar', () => {
  const sidebar = read('../src/renderer/Core/components/Layout/AppSidebar.svelte')
  assert.match(sidebar, /\{#if surfAssistantMode\}\s*<div\s+class="assistant-sidebar-tools"/)
  assert.match(sidebar, /attachAssistantContext\('page'\)/)
  assert.match(sidebar, /attachAssistantContext\('selection'\)/)
  assert.match(sidebar, /const source = tabsService\.activeTabValue\?\.view/)
  assert.match(sidebar, /surfAssistantAttach\(id, source\.id, kind\)/)
  const main = read('../src/main/ipcHandlers.ts')
  const handler = main.slice(main.indexOf("ipcMain.handle('surf-assistant:attach'"), main.indexOf('// "Marks\'a ekle" from the navigation bar:'))
  assert.match(handler, /validateIPCSender\(event\)/)
  assert.match(handler, /event.sender.id !== mainWindow.webContents.id/)
  assert.match(handler, /getSurfAssistantSidebarContents\(targetId\)/)
  assert.match(handler, /getSurfAssistantSourceContents\(sourceId\)/)
  assert.match(handler, /await extractPage\(source\)/)
  assert.match(handler, /window\.getSelection\(\)/)
  assert.match(handler, /source === target/)
  assert.match(handler, /source.getURL\(\) !== sourceUrl/)
  assert.match(handler, /slice\(0, 12000\)/)
  assert.doesNotMatch(handler, /fetch\(|clipboard|\.cookies/)
  const window = read('../src/main/mainWindow.ts')
  assert.match(window, /!view.opts.permanentlyActive/)
  assert.match(window, /!view\.attached/)
  assert.match(window, /getSurfAssistantSourceContents\(id: string\)/)
  assert.match(window, /getURL\(\) === 'https:\/\/nitorel.surf\/sor'/)
})
