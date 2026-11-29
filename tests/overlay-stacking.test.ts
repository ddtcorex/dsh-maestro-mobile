import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

/**
 * Stacking order inside AppFrame's overlay layer (`[data-shell-overlay]`, the
 * element that already carries `z-index: 20`).
 *
 * What this file used to guard was the plugin's own backdrop: it once sat at
 * `z-index: 30` and covered toasts and dialogs registered into the same slot.
 * That element is gone (tests/host-covered-features.test.ts): the host paints
 * `div[data-sidebar-mask]` at z 70 and owns the dimming, so the only plugin
 * occupant left in the layer is the exit FAB.
 *
 * The contract that still matters: whatever lives in the z-20 layer stays below
 * the drawer, which the layout raises to 150.
 */

const layout = readFileSync(new URL('../src/client/styles/layout.css.ts', import.meta.url), 'utf8')

test('the drawer stays above the overlay layer', () => {
  assert.match(
    layout,
    /\[data-mobile-nav="frame"\][^{]*> \[class\*="_sidebarCol"\]\s*\{[^}]*z-index:\s*150 !important/,
    'drawer must stay at z 150',
  )
  const layerZ = /\[data-shell-overlay\][^{]*\{[^}]*z-index:\s*(\d+)/.exec(layout)?.[1]
  assert.ok(
    layerZ === undefined || Number(layerZ) < 150,
    'the overlay layer must stay below the drawer',
  )
})

test('no plugin element dims the page any more', () => {
  assert.equal(layout.includes('data-mobile-nav="backdrop"'), false)
})
