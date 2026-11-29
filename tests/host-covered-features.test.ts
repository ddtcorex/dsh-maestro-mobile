import assert from 'node:assert/strict'
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'

const root = new URL('../', import.meta.url)
const read = (path) => readFileSync(new URL(path, root), 'utf8')

/**
 * The compensations DSH 0.2.3-alpha.3 makes unreachable, and the reason each
 * stays deleted.
 *
 * Every entry below was measured against the host that ships this release, not
 * inferred from a version number. The rule for the next reader: a feature comes
 * back only together with a host reading that says the defect returned, which
 * means a probe that fails first, not a selector that looks right again.
 *
 *   1. jobs chip compaction: `dsh-client-ui-jobs` registers into
 *      `conversation.session.panel.section` and `.indicator`, never into
 *      `conversation.session.header.actions`, so the trigger selector cannot
 *      match. `_triggerDot` exists in no host package.
 *   2. lineage chip badge and its touch shim: the host control is
 *      `div[data-subagent-action] > button._switcherTrigger[aria-expanded]`,
 *      and `_switcherTrigger` does not contain the `_trigger` substring the
 *      selector needs. The host's own hover path ignores touch pointers and the
 *      control carries its own onClick, so the two defects the shim patched are
 *      gone at the source.
 *   3. composer clearance: the marker was resolved with
 *      `[data-slot="conversation.session.header"] > header`, but the host
 *      renders `<header>` AROUND the slot, so the lookup was always null and
 *      `data-mobile-nav-composer-tight` never landed.
 *   4. the drawer backdrop: the host paints `div[data-sidebar-mask]` at z 70
 *      with click-to-close, while this plugin's copy lives at z 0 inside the
 *      shell overlay layer (z 20), so it was never painted over the host mask
 *      nor hit by a tap. Measured: `elementFromPoint` outside the open drawer
 *      answers the host mask.
 *   5. the theme-color metadata: the host's ThemePresenter owns
 *      `meta[name="theme-color"]` and follows the computed body background.
 *      Two plugin writers left three conflicting tags in the head.
 *   6. the installed-plugins inline styles: the market list no longer renders
 *      `irow` classes anywhere, and no test ever pinned them.
 *   7. the drawer close tap paths: they resolved the drawer as
 *      `[data-mobile-nav="frame"] > :first-child`, which in drawer mode is the
 *      host's mask, so every tap check answered false. `drawer-dom.ts` is the
 *      resolver that works and is what the swipe layer uses.
 */

const GONE = [
  'src/client/effects/jobs-indicator.ts',
  'src/client/effects/lineage-badge.ts',
  'src/client/effects/subagent-chip-touch.ts',
  'src/client/effects/composer-clearance.ts',
  'src/client/core/composer-clearance.ts',
  'src/client/effects/backdrop-fade.ts',
  'src/client/effects/drawer-navigation.ts',
  'src/client/effects/viewport.ts',
]

const INSTALLERS = [
  'createJobsIndicatorTask',
  'createLineageBadgeTask',
  'installSubagentChipTouch',
  'installComposerClearance',
  'fadeDrawerBackdrop',
  'installViewportBridge',
]

const MARKERS = [
  'data-mobile-nav="jobs"',
  'data-mobile-nav="lineage"',
  'data-mobile-nav="backdrop"',
  'data-mobile-nav-composer-tight',
  'data-jobs-count',
  'data-lineage-count',
  'data-subagent-count',
  'data-maestro-trigger',
  'DRAWER_NAV_TAP_SELECTOR',
]

function sources(dir = 'src'): string {
  const out = []
  for (const entry of readdirSync(new URL(dir, root))) {
    const rel = `${dir}/${entry}`
    if (statSync(new URL(rel, root)).isDirectory()) out.push(sources(rel))
    else if (/\.tsx?$/.test(entry)) out.push(read(rel))
  }
  return out.join('\n')
}

const client = sources('src/client')

test('the modules the host makes unreachable stay deleted', () => {
  for (const path of GONE) {
    assert.equal(existsSync(new URL(path, root)), false, `${path} must stay deleted`)
  }
})

test('the client installs none of them', () => {
  const index = read('src/client/index.tsx')
  const chrome = read('src/client/effects/phone-chrome.ts')
  for (const name of INSTALLERS) {
    assert.equal(index.includes(name), false, `${name} must leave the effect registry`)
    assert.equal(chrome.includes(name), false, `${name} must leave the reconciler registry`)
  }
})

test('no marker outlives the feature that owned it', () => {
  for (const marker of MARKERS) {
    assert.equal(client.includes(marker), false, `${marker} must leave src/client`)
  }
})

test('the installed-plugins inline styles stay gone', () => {
  const index = read('src/client/index.tsx')
  assert.equal(index.includes('irow'), false, 'the market list renders no irow class any more')
})

test('the drawer is resolved by its column, never by frame order', () => {
  const chrome = read('src/client/effects/phone-chrome.ts')
  const swipe = read('src/client/effects/sidebar-swipe.ts')
  assert.equal(
    chrome.includes('> :first-child'),
    false,
    'the first child of the frame in drawer mode is the host mask, not the drawer',
  )
  assert.match(swipe, /pickDrawerColumn/, 'drawer-dom.ts owns the resolver the swipe layer uses')
})

test('the theme-color metadata is the host ThemePresenter\'s alone', () => {
  assert.equal(client.includes('theme-color'), false, 'the host follows the computed body background itself')
})

test('only the host dims the page under an open drawer', () => {
  const base = read('src/client/styles/base.css.ts')
  const misc = read('src/client/styles/misc.css.ts')
  assert.equal(base.includes('data-mobile-nav="backdrop"'), false, 'the host mask is the only dim layer')
  assert.equal(misc.includes('data-mobile-nav="backdrop"'), false, 'no desktop hide rule is left for a node that is gone')
})
