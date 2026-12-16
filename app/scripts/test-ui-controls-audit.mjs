import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8')

test('clickOutside removes the exact webview click listener reference without leaking', () => {
  const src = read('../../packages/utils/src/dom/directives.ts')
  assert.match(
    src,
    /window\.addEventListener\(WEBVIEW_MOUSE_CLICK_WINDOW_EVENT,\s*handleWebviewClick/
  )
  assert.match(
    src,
    /window\.removeEventListener\(WEBVIEW_MOUSE_CLICK_WINDOW_EVENT,\s*handleWebviewClick/
  )
})

test('SaveState and OverlayPopover avoid nested buttons, drag-region clicks, null crashes and leaked overlays', () => {
  const save = read('../src/renderer/Core/components/NavigationBar/SaveState.svelte')
  const popover = read('../src/renderer/Core/components/Overlays/OverlayPopover.svelte')
  const overlay = read('../src/renderer/Core/components/Overlays/Overlay.svelte')

  assert.doesNotMatch(save, /<Button\b/)
  assert.match(save, /\{#if resource\?\.url\}/)
  assert.match(popover, /app-region:\s*no-drag/)
  assert.match(popover, /e\.stopPropagation\(\)/)
  assert.match(popover, /type="button"/)
  assert.match(popover, /e\.key === 'Escape'/)
  assert.match(overlay, /if \(destroyed\) \{\s*overlayManager\.destroy\(created\.id\)/s)
})

test('Context menus fit Turkish labels and toolbar menu triggers ignore clickOutside for clean toggling', () => {
  const ctxItems = read('../../packages/ui/src/lib/components/ContextMenu/ContextMenuItems.svelte')
  const resourceMenu = read('../src/renderer/Core/components/NavigationBar/ResourceMenu.svelte')
  const accountBtn = read('../src/renderer/Core/nitorel/NitorelAccountButton.svelte')

  assert.doesNotMatch(ctxItems, /max-width:\s*20ch/)
  assert.match(ctxItems, /max-width:\s*38ch/)
  assert.match(resourceMenu, /class="page-actions-trigger ignore-click-outside"/)
  assert.match(accountBtn, /class="avatar ignore-click-outside"/)
})

test('Per-site CSS clears live on open tabs without requiring reload', () => {
  const siteMain = read('../src/main/siteCustomization.ts')
  const ipc = read('../src/main/ipcHandlers.ts')
  assert.match(
    siteMain,
    /contents\.send\(SITE_STYLE_CHANNEL,\s*\{\s*origin,\s*clear:\s*true\s*\}\)/
  )
  assert.match(ipc, /applySiteCustomization\(view\.webContents,\s*updatedSettings\)/)
})
