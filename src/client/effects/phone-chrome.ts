import type { Context as ClientContext } from '@deepseek-ai/cordis'
import { createReconcilerCore, mutationDirtyKey } from '../core/reconciler-core.ts'
import type { ReconcilerTask } from '../core/reconciler-core.ts'
import { createPreviewCloseTask, createSheetRiseTask } from './aionui-compat.ts'
import { createStatsLineTask } from './stats-line.ts'
import { createPreviewFullscreenTask } from './preview-fullscreen.ts'
import { createGitChipTask } from './git-chip-reparent.ts'
import { createSettingsToolbarTask } from './settings-toolbar-reparent.ts'
import { findBlockingModal, SHELL_DRAWER_DIALOG_SELECTOR } from './modal-scope.ts'

// The custom client bundler cannot resolve `../` requires from src/client/effects,
// so this mirrors the namespace id from src/client/i18n/locales.ts. Keep in sync.
// Prefixed (dshMaestroMobileNav) so a co-installed copy (e.g. an embedded
// duplicate inside another plugin, cf. dsh-web-mobile v3.0.6 #165/PR #167 where
// a shared generic namespace made locale.register throw and bricked boot)
// can never collide with this plugin's dictionaries.
const NS = 'dshMaestroMobileNav'

/** Same width bound as the shell's SIDEBAR_AUTO_COLLAPSE (viewport < 1024),
 *  ANDed with a touch-primary pointer guard. Width alone cannot tell a phone
 *  from a desktop window: split views and OS display scaling push a PC's CSS
 *  viewport below 1024px too, and the whole mobile shell (drawer, header
 *  toggle, gestures) would mount there. (pointer: coarse) keeps the
 *  adaptation on touch-primary devices while any mouse-driven window stays
 *  desktop at every width.
 *
 *  Probe consequence: headless Chrome reports (pointer: none) — not coarse —
 *  unless touch emulation is enabled, so a CDP probe must call
 *  Emulation.setTouchEmulationEnabled (or set hasTouch) before asserting any
 *  mobile UI, or every assertion silently becomes a desktop assertion. */
export const MOBILE_QUERY = '(max-width: 1023px) and (pointer: coarse)'

/** Desktop no-op boundary, kept next to the mobile query for one source of truth.
 *  Informational only: the authoritative desktop guard is the complement media
 *  query in styles/misc.css.ts, because slot-rendered controls exist at every
 *  width. */
export const DESKTOP_QUERY = '(min-width: 1024px)'

/** Pointer-only guard for the features that have no desktop equivalent
 *  (session-menu deletion and friends): armed on touch-primary devices at
 *  EVERY width, so a large tablet in landscape keeps the desktop layout but
 *  still gets them. Mouse-driven or pointer-less windows never arm. */
export const TOUCH_QUERY = '(pointer: coarse)'

/**
 * Re-arm a mobile-only DOM effect on every query change. Replaces the
 * repeated matchMedia + change-listener scaffold so all breakpoint strings
 * live in one place. `query` defaults to MOBILE_QUERY; an effect that arms on
 * a different condition passes its own string instead of building a private
 * matchMedia scaffold.
 */
export function installMobileEffect(
  ctx: ClientContext,
  label: string,
  install: (narrow: MediaQueryList) => (() => void) | undefined,
  query: string = MOBILE_QUERY,
): void {
  ctx.effect(() => {
    const narrow = window.matchMedia(query)
    let cleanup: (() => void) | undefined
    const arm = (): void => {
      cleanup?.()
      cleanup = narrow.matches ? install(narrow) : undefined
    }
    arm()
    narrow.addEventListener('change', arm)
    return () => {
      narrow.removeEventListener('change', arm)
      cleanup?.()
    }
  }, label)
}

/** The AppFrame element: direct parent of the shell overlay layer. */
export function findFrame(): HTMLElement | null {
  return document.querySelector('[data-shell-overlay]')?.parentElement ?? null
}

/** Resolve the plugin-owned frame marker, falling back to the raw shell frame. */
export function getFrame(): HTMLElement | null {
  return document.querySelector('[data-mobile-nav="frame"]') ?? findFrame()
}

/**
 * Frame marker controller: owns `data-mobile-nav="frame"` and every plugin
 * marker that can survive on the shell-owned frame. Installed once at apply
 * time so effects no longer each need to find/set/clear the frame. Returns a
 * disposer that unregisters the task and resets the installed flag, so a
 * same-environment plugin reload can rebuild the reconciler from scratch.
 */
export function installFrameController(): () => void {
  if (frameControllerInstalled) return () => {}
  frameControllerInstalled = true
  let frame: HTMLElement | null = null
  const narrow = window.matchMedia(MOBILE_QUERY)
  const clearMarker = (el: HTMLElement | null): void => {
    if (el === null) return
    el.removeAttribute('data-mobile-nav')
    el.removeAttribute('data-mobile-preview-full')
    el.removeAttribute('data-aionui-explorer-open')
    el.removeAttribute('data-aionui-preview-open')
  }
  const removeTask = addReconcilerTask({
    name: 'frame-marker',
    scopes: ['*'],
    ensure: () => {
      if (!narrow.matches) {
        // Desktop: the plugin is a complete no-op — never leave the marker.
        clearMarker(frame ?? findFrame())
        frame = null
        return
      }
      frame = findFrame()
      if (frame !== null && !frame.hasAttribute('data-mobile-nav')) {
        frame.setAttribute('data-mobile-nav', 'frame')
      }
    },
    dispose: () => {
      clearMarker(frame)
      frame = null
    },
  })
  // Width crossing does not always mutate the DOM enough to retrigger the
  // reconciler, so re-apply the narrow/wide rule deterministically here.
  const onChange = (): void => {
    if (!narrow.matches) {
      clearMarker(frame ?? findFrame())
      frame = null
    }
  }
  narrow.addEventListener('change', onChange)
  return () => {
    narrow.removeEventListener('change', onChange)
    removeTask()
    frameControllerInstalled = false
  }
}

/**
 * One unit of DOM reconciliation driven by the shared full-tree observer.
 * Defined in the DOM-free core so registration / dirty routing / coalescing
 * are unit-testable; kept reachable from here so the third-party task modules
 * (aionui-compat, stats-line) keep importing it via `./phone-chrome.ts`.
 */
export type { ReconcilerTask } from '../core/reconciler-core.ts'

let frameControllerInstalled = false
let reconcileTasksRegistered = false
let reconcilerInstalled = false

// The DOM-free core owns the task registry, dirty-key routing, and coalesced
// flush scheduling; this module is the thin browser adapter that feeds it
// MutationObserver records and drives its lifecycle from the mobile effect.
const core = createReconcilerCore({
  requestFrame: (flush) => {
    let id = 0
    const run = (): void => {
      id = 0
      flush()
    }
    id = requestAnimationFrame(run)
    return () => {
      if (id !== 0) cancelAnimationFrame(id)
    }
  },
})

/**
 * One full-tree MutationObserver for every mobile DOM reconciler. Tasks can be
 * registered from React or plain effects; they only run while the mobile
 * breakpoint is active and are re-armed automatically on width changes.
 */
export function installReconciler(ctx: ClientContext): () => void {
  if (reconcilerInstalled) return () => {}
  reconcilerInstalled = true
  installMobileEffect(ctx, 'dsh-maestro-mobile: DOM reconciler', () => {
    // Coalesce every mutation burst (typing, animations, per-token TPS
    // re-renders) into one dirty-key pass per animation frame. Each task
    // declares scopes so only intersecting tasks run on a given flush.
    const observer = new MutationObserver((records) => {
      const keys = new Set<string>()
      for (const record of records) {
        keys.add(mutationDirtyKey(record))
      }
      core.note(keys)
    })
    observer.observe(document.documentElement, {
      childList: true,
      subtree: true,
      attributes: true,
      // Text rewrites in place (React updating the TPS readout without
      // rebuilding its node) arrive as characterData records — without this
      // flag no text reader ever wakes (dsh-web-mobile v3.1.0 C08).
      characterData: true,
      attributeFilter: [
        'style',
        'class',
        'data-phase',
        'data-sidebar-collapsed',
        'data-aionui-explorer-open',
        'data-aionui-preview-open',
        'data-mobile-preview-full',
      ],
    })
    core.activate()
    return () => {
      observer.disconnect()
      core.deactivate()
    }
  })
  return () => {
    reconcilerInstalled = false
  }
}

/**
 * Whether the page runs on iOS / iPadOS WebKit, where focusing a text field
 * whose computed font-size is below 16px zooms the whole visual viewport.
 * Every other engine ignores field font-size, so the 16px floor in
 * styles/misc.css.ts is gated on this marker instead of applying to every
 * phone — Android would only get bigger fields for no benefit.
 *
 * Pure and injectable so the decision table is unit-testable:
 * - The feature probe is the reliable signal: `font: -apple-system-body` is
 *   Safari-only and `-webkit-touch-callout` is an iOS property, so the pair is
 *   true on iOS WebKit (including Chrome / Edge / Opera on iOS, which are
 *   WebKit and zoom identically) and false on Chromium. macOS Safari also
 *   implements both halves, so the probe alone cannot tell a desktop Mac
 *   from an iPhone: the touch-point count is what separates them (a Mac
 *   reports 0, every iOS device reports > 0).
 * - The UA fallback covers engines whose CSS.supports is missing or which
 *   parse the probe differently: iPhone / iPad / iPod UAs, plus iPadOS 13+
 *   which reports a Macintosh UA and is told apart by its touch points.
 * @param nav - the navigator fields the decision reads.
 * @param supports - `CSS.supports`, or null when unavailable.
 * @returns true when the page must hold every text field at >= 16px.
 */
export function detectIosWebKit(
  nav: { userAgent: string; maxTouchPoints: number },
  supports: ((condition: string) => boolean) | null,
): boolean {
  if (supports !== null) {
    try {
      if (nav.maxTouchPoints > 0 && supports('(font: -apple-system-body) and (-webkit-touch-callout: none)')) return true
    } catch {
      // A UA that rejects the condition string falls through to the UA test.
    }
  }
  const ua = nav.userAgent
  if (/iP(hone|ad|od)/.test(ua)) return true
  return /Macintosh/.test(ua) && nav.maxTouchPoints > 1
}

/** Marker the iOS-only zoom-guard CSS is scoped to (set on documentElement). */
export const IOS_MARKER = 'data-mobile-nav-ios'

/**
 * iOS focus-zoom guard marker. Runs UNGATED (every width, every pointer):
 * iOS WebKit zooms a <16px field on focus even on viewports that never match
 * the phone breakpoint (iPad landscape, Stage Manager, desktop-mode iPadOS),
 * so gating the marker on the mobile branch would leave those viewports with
 * the marker missing and the 16px floor inert. Non-iOS engines never carry
 * the marker, so their compact fields are untouched.
 * @param ctx - client root context.
 */
export function installIosZoomGuard(ctx: ClientContext): void {
  ctx.effect(() => {
    const cssSupports = typeof CSS !== 'undefined' && typeof CSS.supports === 'function'
      ? (condition: string): boolean => CSS.supports(condition)
      : null
    if (detectIosWebKit(navigator, cssSupports)) {
      document.documentElement.setAttribute(IOS_MARKER, '')
    }
    return () => {
      document.documentElement.removeAttribute(IOS_MARKER)
    }
  }, 'dsh-maestro-mobile: iOS zoom guard marker')
}

/** Register a reconciler task. The returned disposer removes it immediately. */
export function addReconcilerTask(task: ReconcilerTask): () => void {
  return core.register(task)
}

/**
 * Viewport content the plugin owns while the mobile branch is armed.
 * Deliberately zoom-free: iOS 10+ ignores maximum-scale/user-scalable for user
 * pinch but other engines honour them, so writing them would only take zoom
 * away from Android; the iOS focus-zoom fix is the >=16px field floor
 * (data-mobile-nav-ios), not a zoom ban.
 * `interactive-widget=resizes-content` opts Chrome for Android into the
 * WebView keyboard model (layout viewport shrinks instead of the browser
 * panning the whole document); engines that do not recognise it ignore it
 * (dsh-web-mobile v3.2.0 #226).
 */
export const VIEWPORT_CONTENT =
  'width=device-width, initial-scale=1, viewport-fit=cover, interactive-widget=resizes-content'

/**
 * The viewport content the plugin writes, for any host value observed at arm
 * time. Pure so the "no zoom tokens" rule is testable without a DOM.
 * @param existing - the host's own viewport content (unused today; kept in the
 * signature so a future host token that must be carried forward has one place
 * to live).
 * @returns the plugin-owned content.
 */
export function viewportContentFor(existing: string): string {
  void existing
  return VIEWPORT_CONTENT
}

const findViewportMeta = (): HTMLMetaElement | null =>
  document.querySelector<HTMLMetaElement>('meta[name="viewport"]')

/**
 * Phone chrome: KEEP the system status bar (no fullscreen) and make it
 * blend into the page. On narrow screens:
 * - The viewport meta is OWNED by the plugin while armed:
 *   width=device-width, initial-scale=1, viewport-fit=cover, re-asserted on
 *   every host rewrite, node replacement, or late injection, so
 *   env(safe-area-inset-top) stays the real status-bar / notch height instead
 *   of silently going stale when the host touches the meta.
 * - The status-bar color is NOT this plugin's: the host ThemePresenter owns the
 *   status-bar metadata and follows the computed body background, so a second
 *   writer here only produced a conflicting tag.
 * - gesturestart is suppressed as the legacy-iOS fallback for double-tap
 *   zoom; modern browsers are covered by the stylesheet's
 *   touch-action: manipulation (which keeps pan and pinch zoom).
 */
export function installPhoneChrome(ctx: ClientContext): void {
  installMobileEffect(ctx, 'dsh-maestro-mobile: viewport + zoom guard', () => {
    let originalViewport: string | null = null
    let observedMeta: HTMLMetaElement | null = null
    // Our own write retriggers the observers; the equality check in
    // assertViewport turns that pass into a no-op, and `applying` guards the
    // write itself against re-entrant observer callbacks on exotic engines.
    let applying = false

    // The plugin owns the meta while armed, so a host rewrite, a node
    // replacement, or a meta that arrives after this effect arms cannot
    // silently drop viewport-fit=cover; attachMetaObserver re-binds to the
    // current node so a replacement keeps being watched.
    const assertViewport = (): void => {
      const viewport = findViewportMeta()
      if (viewport === null) return
      if (originalViewport === null) originalViewport = viewport.content
      if (applying || viewport.content === VIEWPORT_CONTENT) return
      applying = true
      viewport.content = viewportContentFor(viewport.content)
      applying = false
    }
    const metaObserver = new MutationObserver(assertViewport)
    const attachMetaObserver = (): void => {
      const viewport = findViewportMeta()
      if (viewport === observedMeta) return
      if (observedMeta !== null) metaObserver.disconnect()
      observedMeta = viewport
      if (viewport !== null) {
        metaObserver.observe(viewport, { attributes: true, attributeFilter: ['content'] })
      }
    }
    const headObserver = new MutationObserver((): void => {
      attachMetaObserver()
      assertViewport()
    })
    headObserver.observe(document.head, { childList: true })
    attachMetaObserver()
    assertViewport()

    const onGestureStart = (event: Event) => event.preventDefault()
    document.addEventListener('gesturestart', onGestureStart)
    // The iOS zoom-guard marker lives in installIosZoomGuard (ungated): this
    // effect only arms on the phone breakpoint, so it must neither set nor
    // clear a marker it does not own — clearing here would drop the floor on
    // a wide iPad the moment this branch disarms.
    return () => {
      metaObserver.disconnect()
      headObserver.disconnect()
      document.removeEventListener('gesturestart', onGestureStart)
      const viewport = findViewportMeta()
      // Hand the meta back only if it still holds OUR content; a host value
      // written while we were armed wins on dispose.
      if (viewport !== null && originalViewport !== null && viewport.content === VIEWPORT_CONTENT) {
        viewport.content = originalViewport
      }
    }
  })
}

/**
 * Escape closes the drawer where the host does not own it.
 *
 * Below 768px the host turns the sidebar into a drawer and hands the open one a
 * real modal layer (`useModalLayer(column, drawer && !collapsed, toggleSidebar)` in
 * dsh-client-ui-sidebar/SidebarRoot): Escape, the focus trap and focus restore are the
 * host's. Above that width the host runs no drawer and installs no layer, while this
 * plugin still draws one, so this keydown is the tablet's only Escape and it stays.
 *
 * The tap-to-close paths that used to live here are gone, not fixed: they resolved the
 * drawer as the frame's first element child, which in drawer mode is the host's
 * `div[data-sidebar-mask]`, so every tap check answered false and the observer watched
 * the mask for a selection that lives in the column. `drawer-dom.ts` is the resolver
 * that works and the swipe layer uses it; an open drawer closes through the host mask,
 * the host opener or navigation, and nothing here has to guess which node is the drawer.
 */
export function installOverlayInteractions(ctx: ClientContext): void {
  installMobileEffect(ctx, 'dsh-maestro-mobile: drawer close (Escape)', () => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return
      // The host drawer owns its own Escape while it is open; its dialog marker is what
      // says so, and acting again would toggle the drawer straight back open.
      if (document.querySelector(SHELL_DRAWER_DIALOG_SELECTOR) !== null) return
      if (findBlockingModal() !== null) return
      const frame = getFrame()
      if (frame === null || frame.hasAttribute('data-sidebar-collapsed')) return
      ctx.layout.toggleSidebar()
    }
    document.addEventListener('keydown', onKeyDown, true)
    return () => document.removeEventListener('keydown', onKeyDown, true)
  })
}

/**
 * Register the shared DOM reconciler tasks. Returns a disposer that
 * unregisters every task and resets the flag, so a same-environment plugin
 * reload can rebuild the reconciler from scratch.
 */
export function registerReconcileTasks(ctx: ClientContext): () => void {
  if (reconcileTasksRegistered) return () => {}
  reconcileTasksRegistered = true
  const t = ctx.locale.bind(NS)
  const removeTasks = [
    addReconcilerTask(createPreviewFullscreenTask(t)),
    addReconcilerTask(createGitChipTask()),
    addReconcilerTask(createSettingsToolbarTask()),
    addReconcilerTask(createPreviewCloseTask()),
    addReconcilerTask(createSheetRiseTask()),
    addReconcilerTask(createStatsLineTask()),
    // Legacy overlay task migrated to shell.overlay slot (ShellOverlay.tsx) — DSH-native
  ]
  return () => {
    for (const remove of removeTasks) remove()
    reconcileTasksRegistered = false
  }
}
