import type { Context as ClientContext } from '@deepseek-ai/cordis'
import { MobileNavToggle } from './components/MobileNavToggle.tsx'
import { ShellOverlay } from './components/ShellOverlay.tsx'
import { MOBILE_CSS } from './styles/index.ts'

import { installFrameController, installOverlayInteractions, installPhoneChrome, installReconciler, registerReconcileTasks, installIosZoomGuard, addReconcilerTask } from './effects/phone-chrome.ts'
import { createBackLayersTask } from './effects/back-layers.ts'
import { createPanelExit, installPanelRowExit } from './effects/panel-exit.ts'
import { mountPluginStylesheet } from './effects/plugin-stylesheet.ts'
import { installSelectionScope } from './effects/selection-scope.ts'
import { installSidebarSwipe } from './effects/sidebar-swipe.ts'
import { installOverlayMenuTapGuard } from './effects/overlay-menu-tap-guard.ts'
import { installComposerKeyboardTouch } from './effects/composer-keyboard-touch.ts'
import { installComposerKeyboardLift } from './effects/composer-keyboard-lift.ts'
import { installComposerPlusToggle } from './effects/composer-plus-toggle.ts'
import { installComposerFocusRelease } from './effects/composer-focus-release.ts'
import { installComposerMultilineInsert } from './effects/composer-multiline-insert.ts'
import { installQuestionFullscreen } from './effects/question-fullscreen.ts'
import { installSessionMenuDelete } from './effects/session-menu.ts'
import { installSettingsTabsEdges } from './effects/settings-tabs-edges.ts'
import { installDebugBadge } from './debug.ts'
import { NS, en, zh } from './i18n/locales.ts'
import type { MobileNavKey } from './i18n/locales.ts'

// DSH 0.2.3-alpha.3 turned ui-slots into an `immediately` dynamic plugin package whose
// package root is an empty Host entry: the slot contracts live in the `/client` entry, and
// every shipped client package now augments `'@deepseek-ai/dsh-client-ui-slots/client'`.
// An augmentation of the bare package name no longer reaches the SlotMap, so this module
// declares into the same specifier the host uses.
declare module '@deepseek-ai/dsh-client-ui-slots/client' {
  interface LocaleNamespaceMap {
    /** Directory-drawer controls copy. */
    'dshMaestroMobileNav': MobileNavKey
  }
}

/** Required services (cordis fiber inject — the loader passes all module exports as an object plugin). */
export const inject = ['slots', 'layout', 'locale', 'sessions', 'workspaces']

/**
 * Mobile-adaptive shell, browser half: injects the mobile stylesheet, then
 * contributes the directory toggle to the session header and the backdrop +
 * floating button to the shell overlay.
 * @param ctx - client root context.
 */
export function apply(ctx: ClientContext): void {
  ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'dsh-maestro-mobile: dictionaries')

  ctx.effect(
    () => mountPluginStylesheet(MOBILE_CSS),
    'dsh-maestro-mobile: styles',
  )

  // Opt-in diagnostics (?dsh-maestro-mobile-debug=1): live state overlay plus
  // the captured-event trace used to diagnose touch behaviour on a platform
  // that cannot be emulated locally. Registered before every other effect so
  // its document listeners observe each event ahead of any that might stop it.
  installDebugBadge(ctx)

  // Shared mobile infrastructure: frame marker ownership and the single
  // full-tree reconciler. Installed inside one effect so a plugin reload in
  // the same JS environment tears the whole reconciler down and rebuilds it.
  ctx.effect(() => {
    const stops = [
      installFrameController(),
      installReconciler(ctx),
      registerReconcileTasks(),
    ]
    return () => {
      for (const stop of stops) stop()
    }
  }, 'dsh-maestro-mobile: reconciler infrastructure')

  // Sidebar panel exit: a panel REPLACES the conversation and the host ships no
  // way back, so one shared exit action serves the system back key, a re-tap of
  // the already-selected panel row, and the FAB's exit-panel face.
  const panelExit = createPanelExit(ctx.layout)
  // System back key: closes the top open layer, one per press. Registered after
  // the reconciler so its task is active.
  ctx.effect(() => addReconcilerTask(createBackLayersTask({
    panelOpen: panelExit.panelViewOpen,
    exitPanel: panelExit.exit,
    toggleSidebar: () => ctx.layout.toggleSidebar(),
  })), 'dsh-maestro-mobile: system back closes layers')
  installPanelRowExit(ctx, panelExit.exit)



  // Drawer close interactions: Escape and navigation taps inside the drawer.
  installOverlayInteractions(ctx)

  // Sidebar drawer swipe gestures (edge swipe-in / content swipe-out with B-hybrid follow)
  installSidebarSwipe(ctx)
  installOverlayMenuTapGuard(ctx)

  // No status-bar or viewport bridge here beyond installPhoneChrome: the host's
  // ThemePresenter owns the status-bar metadata and follows the computed body
  // background itself. See tests/host-covered-features.test.ts.
  // Selection-handle drag scope: the session header exits hit-testing while
  // a conversation selection exists (complements the drag-yield mark, which
  // covers drawer-swipe versus widget drags on a different axis).
  installSelectionScope(ctx)

  installPhoneChrome(ctx)

  // iOS focus-zoom guard marker: ungated (every width/pointer) so the 16px
  // floor in misc.css.ts holds on iPad viewports that never match the phone
  // breakpoint. Non-iOS engines never carry the marker.
  installIosZoomGuard(ctx)

  // Composer toolbar soft-keyboard guard: upstream keepFocus forces focus on
  // the contenteditable for every toolbar mousedown, which pops the soft
  // keyboard on each phone tap of Commands / Stop / Send.
  installComposerKeyboardTouch(ctx)

  // iOS form-assistant bar mitigation: the host Lexical selection-scroll
  // helper mixes layout and visual coordinates once the iOS keyboard forces a
  // nonzero window scroll, dropping the composer seat behind the assistant
  // bar on every keystroke. Screen-space lift, fail-open, iOS only.
  installComposerKeyboardLift(ctx)

  // Composer "+" command menu: the host's second-tap close is unreachable
  // because focusing the editor re-tracks and clears the menu launcher. This
  // finishes the tap through the host's own Escape path.
  installComposerPlusToggle(ctx)

  // iOS keeps the soft keyboard following the FOCUSED editable, so an editor
  // left focused with the keyboard dismissed makes the next tap raise it again
  // (the first tap on "+" after putting the phone down). Release that focus
  // while the keyboard is hidden - never during the tap, which is the blur that
  // bounced the composer row.
  installComposerFocusRelease(ctx)

  // Multi-line text that arrives as an insertion (Android long-press Paste,
  // keyboard clipboard chips) keeps only its first line once an IME has typed.
  installComposerMultilineInsert(ctx)

  // Ask-card manual fullscreen + answer scroll-back (upstream v3.2.2 port):
  // the host card cap shrinks with the keyboard while the answer field is the
  // last block of the scrollable body.
  installQuestionFullscreen(ctx)

  // Session deletion on touch-primary devices (every width): injects a delete
  // item into the host's per-session row menu and drives a confirmation-first
  // dialog against the host route. The host menu knows rename / fork / archive
  // only; archive hides a row without removing its log.
  installSessionMenuDelete(ctx)

  // DSH-native overlay: backdrop + FAB via AppFrame's overlayLayer (z20).
  // The slot is the only writer of the overlay layer.
  ctx.slots.inject('shell.overlay', () => ctx.slots.register({
    name: 'shell.overlay',
    id: 'mobile-shell-overlay',
    locale: NS,
    inject: () => ({
      exitPanel: () => panelExit.exit(),
    }),
  }, ShellOverlay))

  // The directory toggle is positioned out of the band and pinned to the
  // header's left gutter by CSS, so the band order only decides DOM order. Keep
  // the historical value; see tests/header-cluster-clip.test.ts for why the
  // cluster's mask must stay off while the control juts outside it.
  ctx.slots.inject('conversation.session.header.actions', () => ctx.slots.register({
    name: 'conversation.session.header.actions',
    id: 'mobile-nav-toggle',
    order: 10,
    locale: NS,
    inject: () => ({
      toggleSidebar: () => ctx.layout.toggleSidebar(),
    }),
  }, MobileNavToggle))


  // Settings tab strip: mark which ends are cut so the stylesheet fades exactly
  // those edges (the strip is 1186px of tabs in a 356px viewport here, and its
  // scrollbar is hidden).
  installSettingsTabsEdges(ctx)
}

// Type-only augmentation imports: pull the layout / conversation / sidebar /
// settings SlotMap merges, the renderer slots service, the session/workspace
// service typings and the session global-standard props (useSessions) into
// this program without any runtime import.
import type {} from '@deepseek-ai/dsh-api-session-controller/client'
import type {} from '@deepseek-ai/dsh-api-workspace-controller/client'
import type {} from '@deepseek-ai/dsh-client-ui-layout/client'
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type {} from '@deepseek-ai/dsh-client-ui-session/client'
import type {} from '@deepseek-ai/dsh-client-ui-sidebar/client'
import type {} from '@deepseek-ai/dsh-client-ui-settings/client'
import type {} from '@deepseek-ai/dsh-client-locale/client'
