import type { ReconcilerTask } from '../core/reconciler-core.ts'

/**
 * The two seats the Settings sheet's toolbar is moved between.
 *
 * The nav is the `<nav>` ELEMENT, not a class fragment: the panel's first
 * `[class*="_nav"]` match is its title row (`_navTitle`), which comes first in
 * the DOM and satisfies the substring, so the header was being appended to the
 * title instead of the navigation. The selector for the header still has to
 * exclude the actions row, which carries the same fragment.
 */
export const SETTINGS_NAV_SELECTOR = ':scope > nav'
export const SETTINGS_HEADER_SELECTOR = '[class*="_header"]:not([class*="_headerActions"])'

/** Minimal structural slice of an element this module needs (node:test friendly). */
export interface QueryRoot {
  querySelector(selectors: string): Element | null
}

/** The settings sheet's nav and header, or nulls when the dialog is not the sheet. */
export interface SettingsParts {
  readonly nav: Element | null
  readonly header: Element | null
}

/**
 * Resolve the settings sheet's nav and header seats.
 * @param dialog - the open `[aria-modal="true"]` dialog, or null.
 * @returns the two seats, each null when it is not present.
 */
export function settingsParts(dialog: QueryRoot | null): SettingsParts {
  if (dialog === null) return { nav: null, header: null }
  return {
    nav: dialog.querySelector(SETTINGS_NAV_SELECTOR),
    header: dialog.querySelector(SETTINGS_HEADER_SELECTOR),
  }
}

/**
 * Move the settings sheet's header (its action row plus close button) into its
 * navigation, and put it back on disposal.
 * @returns the reconciler task owning the move.
 */
export function createSettingsToolbarTask(): ReconcilerTask {
  let origin: { parent: Node; next: Node | null } | null = null
  return {
    name: 'settings-toolbar-reparent',
    scopes: ['*'],
    ensure: () => {
      const dialog = document.querySelector('[aria-modal="true"]')
      if (dialog === null) return
      const { nav, header } = settingsParts(dialog)
      if (nav === null || header === null) return
      if (header.parentElement === nav) return
      // The dialog DOM can be rebuilt by React between mutations: refresh
      // the origin every time we actually move the header, so disposal
      // restores it where it currently belongs, not where it was first seen.
      if (header.parentElement !== null) {
        origin = { parent: header.parentElement, next: header.nextSibling }
      }
      nav.appendChild(header)
    },
    dispose: () => {
      if (origin === null) return
      const header = document.querySelector(`[aria-modal="true"] ${SETTINGS_HEADER_SELECTOR}`)
      if (header !== null && origin.parent.isConnected) {
        origin.parent.insertBefore(header, origin.next)
      }
      origin = null
    },
  }
}
