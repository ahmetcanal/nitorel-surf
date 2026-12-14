import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import test from 'node:test'

import {
  boundsEqual,
  computeContextMenuOverlayBounds,
  computeContextMenuPosition,
  CONTEXT_MENU_OVERLAY_PADDING
} from '../../packages/ui/src/lib/components/ContextMenu/position.ts'

const ROOT = resolve(import.meta.dirname, '..', '..')

test('computeContextMenuPosition keeps menus inside viewport and flips near right/bottom edges', () => {
  // Normal sidebar button placement: fits without flipping
  assert.deepEqual(
    computeContextMenuPosition({
      x: 240,
      y: 180,
      menuWidth: 210,
      menuHeight: 220,
      viewportWidth: 1440,
      viewportHeight: 900
    }),
    { x: 240, y: 180 }
  )

  // Bottom-of-sidebar collection link: flips upward so menu stays completely visible
  assert.deepEqual(
    computeContextMenuPosition({
      x: 240,
      y: 840,
      menuWidth: 210,
      menuHeight: 220,
      viewportWidth: 1440,
      viewportHeight: 900
    }),
    { x: 240, y: 620 }
  )

  // Right-edge trigger: flips left inside viewport
  assert.deepEqual(
    computeContextMenuPosition({
      x: 1410,
      y: 120,
      menuWidth: 220,
      menuHeight: 200,
      viewportWidth: 1440,
      viewportHeight: 900
    }),
    { x: 1190, y: 120 }
  )

  // Very small viewport clamps cleanly to padding margin
  assert.deepEqual(
    computeContextMenuPosition({
      x: 10,
      y: 10,
      menuWidth: 260,
      menuHeight: 300,
      viewportWidth: 240,
      viewportHeight: 260
    }),
    { x: CONTEXT_MENU_OVERLAY_PADDING, y: CONTEXT_MENU_OVERLAY_PADDING }
  )
})

test('computeContextMenuOverlayBounds positions overlay above WebContentsView without clipping', () => {
  // Initial pre-mount bounds for sidebar three-dot button
  const initial = computeContextMenuOverlayBounds({
    x: 240,
    y: 180,
    viewportWidth: 1440,
    viewportHeight: 900
  })
  assert.deepEqual(initial, { x: 228, y: 168, width: 300, height: 600 })

  // Post-measure bounds for bottom-of-sidebar item flip upward inside window
  const flipped = computeContextMenuOverlayBounds({
    x: 240,
    y: 840,
    menuWidth: 210,
    menuHeight: 220,
    viewportWidth: 1440,
    viewportHeight: 900
  })
  assert.equal(flipped.x, 228)
  assert.equal(flipped.y, 608)
  assert.ok(flipped.y + 12 + 220 <= 900 - 12)
  assert.ok(flipped.y + flipped.height <= 900)
  assert.equal(boundsEqual(initial, flipped), false)
  assert.equal(boundsEqual(flipped, { ...flipped }), true)
})

test('ContextMenu defaults programmatic openContextMenu calls to prepareContextMenu overlay mode', () => {
  const ctxSource = readFileSync(
    resolve(ROOT, 'packages/ui/src/lib/components/ContextMenu/ContextMenu.svelte'),
    'utf8'
  )
  assert.match(ctxSource, /defaultUseOverlay = useOverlay/)
  assert.match(ctxSource, /const useOverlay = props\.useOverlay \?\? defaultUseOverlay/)
  assert.match(ctxSource, /overlay\.saveBounds\(nextBounds\)/)
})

test('SidebarCollectionsNode opens folder and link three-dot menus in an overlay with toggle support', () => {
  const sidebarSource = readFileSync(
    resolve(ROOT, 'app/src/renderer/Core/components/Tabs/SidebarCollectionsNode.svelte'),
    'utf8'
  )
  assert.match(sidebarSource, /useOverlay:\s*true/)
  assert.match(sidebarSource, /if \(\$CONTEXT_MENU_KEY === key\)/)
  assert.match(sidebarSource, /class="row-act ignore-click-outside"[\s\S]*data-col-menu=/)
  assert.match(sidebarSource, /class="link-act ignore-click-outside"[\s\S]*data-col-link-menu=/)
})
