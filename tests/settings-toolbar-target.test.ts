import assert from 'node:assert/strict'
import test from 'node:test'

import {
  SETTINGS_HEADER_SELECTOR,
  SETTINGS_NAV_SELECTOR,
  settingsParts,
} from '../src/client/effects/settings-toolbar-reparent.ts'

/**
 * The settings sheet's seats, and the trap that made the toolbar land wrong.
 *
 * The panel renders `div._navTitle` before `<nav class="_nav">`, so a
 * `[class*="_nav"]` fragment matched the TITLE ROW first: the header was
 * appended inside the title, not into the navigation, and the task then ran
 * against a node React owns. The nav is addressed as an element now.
 */
test('the nav is addressed as an element, never as a class fragment', () => {
  assert.equal(SETTINGS_NAV_SELECTOR, ':scope > nav')
  // `_navTitle` contains `_nav`; an attribute-substring selector would match it first.
  assert.doesNotMatch(SETTINGS_NAV_SELECTOR, /_nav(?!\w)/)
})

test('the header selector still excludes the actions row', () => {
  assert.match(SETTINGS_HEADER_SELECTOR, /class\*="_header"/)
  assert.match(SETTINGS_HEADER_SELECTOR, /:not\(\[class\*="_headerActions"\]\)/)
})

test('both seats resolve off the dialog, and a missing dialog yields nulls', () => {
  const nav = { tag: 'nav' }
  const header = { tag: 'header' }
  const asked = []
  const dialog = {
    querySelector(selector) {
      asked.push(selector)
      if (selector === SETTINGS_NAV_SELECTOR) return nav
      if (selector === SETTINGS_HEADER_SELECTOR) return header
      return null
    },
  }
  assert.deepEqual(settingsParts(dialog), { nav, header })
  assert.deepEqual(asked, [SETTINGS_NAV_SELECTOR, SETTINGS_HEADER_SELECTOR])
  assert.deepEqual(settingsParts(null), { nav: null, header: null })
})
