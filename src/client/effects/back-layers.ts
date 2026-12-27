import { createBackStack } from '../core/back-stack.ts'
import type { BackStack } from '../core/back-stack.ts'
import type { ReconcilerTask } from '../core/reconciler-core.ts'
import { TRIGGER_MENU_SELECTOR, escapeEditor } from './composer-plus-toggle.ts'
import { BLOCKING_MODAL_SELECTOR } from './modal-scope.ts'
import { getFrame } from './phone-chrome.ts'

/**
 * The layers the system back key closes, bottom to top: a sidebar panel, its
 * detail page, the drawer, then dialogs and menus.
 *
 * The host never touches browser history, so without these entries a back press
 * with the drawer or Settings open left the app (measured on DSH 0.4.0-rc.1).
 */

/** Dialogs and menus. The shell's own drawer dialog is excluded by the modal query. */
const OVERLAY_SELECTOR = `${BLOCKING_MODAL_SELECTOR}, [role="menu"], ${TRIGGER_MENU_SELECTOR}`

/**
 * The host's own "back" control on a plugin detail page. The page is component
 * state inside the panel with no service face, so its control is the only way up.
 * The installed list draws it as `_back`, the other detail pages as `_crumb`.
 */
export const PANEL_DETAIL_BACK_SELECTOR =
  '[data-plugin-panel] button[class*="_back"], [data-plugin-panel] button[class*="_crumb"]'

/** The shell actions a back press falls through to. */
export interface BackLayerActions {
  /** Whether a panel owns the main column and is not already leaving. */
  readonly panelOpen: () => boolean
  readonly exitPanel: () => void
  readonly toggleSidebar: () => void
}

/** The matches on screen: hosts keep closed menus and panes mounted. */
function visible(selector: string): HTMLElement[] {
  return [...document.querySelectorAll<HTMLElement>(selector)].filter((element) => element.getClientRects().length > 0)
}

const overlays = (): HTMLElement[] => visible(OVERLAY_SELECTOR)

function drawerOpen(): boolean {
  const frame = getFrame()
  return frame !== null && !frame.hasAttribute('data-sidebar-collapsed')
}

const detailBack = (): HTMLElement | undefined => visible(PANEL_DETAIL_BACK_SELECTOR)[0]

/** Close an overlay through its own Escape path. */
function closeOverlay(overlay: HTMLElement): void {
  if (overlay.matches(TRIGGER_MENU_SELECTOR)) {
    escapeEditor()
    return
  }
  const target = document.activeElement ?? document.body
  target.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true }))
}

/**
 * Build the reconciler task that owns the system back key.
 * @param actions - what a back press does once no overlay is left.
 * @returns the task; it holds entries only while the mobile branch is active.
 */
export function createBackLayersTask(actions: BackLayerActions): ReconcilerTask {
  let stack: BackStack | null = null

  const depth = (): number => {
    const panel = actions.panelOpen() ? (detailBack() === undefined ? 1 : 2) : 0
    return panel + (drawerOpen() ? 1 : 0) + overlays().length
  }

  const closeTop = (): void => {
    const overlay = overlays().at(-1)
    if (overlay !== undefined) closeOverlay(overlay)
    else if (drawerOpen()) actions.toggleSidebar()
    else {
      const back = detailBack()
      if (back === undefined) actions.exitPanel()
      else back.click()
    }
  }

  const onPopState = (event: PopStateEvent): void => stack?.onPop(event.state)

  return {
    name: 'back-layers',
    scopes: ['*', 'data-sidebar-collapsed'],
    ensure: () => {
      if (stack === null) {
        stack = createBackStack({
          depth,
          closeTop,
          history: window.history,
          setTimer: (run, ms) => window.setTimeout(run, ms),
          clearTimer: (id) => window.clearTimeout(id),
        })
        window.addEventListener('popstate', onPopState)
      }
      stack.sync()
    },
    dispose: () => {
      window.removeEventListener('popstate', onPopState)
      stack?.dispose()
      stack = null
    },
  }
}
