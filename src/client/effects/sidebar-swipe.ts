import type { Context as ClientContext } from '@deepseek-ai/cordis'
import { installMobileEffect, getFrame } from './phone-chrome.ts'
import { markGestureConsumed, consumeIfGestured, markStrokeLocked, clearStrokeLocked } from './gesture-guard.ts'
import { dragMarkYields, floatingWidgetYields, isClosestLike } from './drag-yield.ts'
import { findBlockingModal } from './modal-scope.ts'
import { pickDrawerColumn } from './drawer-dom.ts'
import { followTarget } from '../core/follow-target.ts'

/**
 * Sidebar drawer swipe gestures (B 档 hybrid follow, per the 2026-08-29
 * controlled upgrade of docs/specs/2026-08-27-sidebar-swipe-gestures.md).
 *
 * Three gestures:
 * - edge swipe-in: the pointer goes down within the start zone (45% of the
 *   left edge) and the drawer is closed → the host state is flipped AT
 *   AXIS-LOCK (early commit) while the drawer is pinned in its closed slot,
 *   so the REAL open subtree mounts off-screen and then follows the finger
 *   out of the slot (see startFollow for why the flip has to come first);
 * - content swipe-toward-slot: the pointer goes down inside the open drawer
 *   and drags LEFT (LTR) → the drawer FOLLOWS the finger (inline translateX,
 *   transition:none) and releases into the host's transition;
 * - content swipe-out (legacy): drag RIGHT inside the open drawer → no
 *   follow (A 档 semantics preserved verbatim), release classifies.
 *
 * The release decision is UNCHANGED from A 档: classifySwipe (distance ratio
 * OR recent-window velocity) — after a follow stroke, dx IS the followed
 * position, so the same function decides complete vs spring-back. The commit
 * is still just `ctx.layout.toggleSidebar()`. The follow mechanics ride the
 * host transition instead of fighting it: during the stroke the drawer gets
 * inline `transition: none` + translateX; on release the inline styles are
 * dropped and the commit retargets the host transition IN THE SAME TASK (no
 * paint in between), so the drawer animates from the finger position to the
 * final state with zero custom animation code.
 *
 * Review constraints honored (spec 2026-08-27 second review): the backdrop
 * stays binary (appears at commit — never opacity-followed, 缺陷 2); a modal
 * rising mid-stroke reverts the drawer every move event (缺陷 1's per-frame
 * guard); the OPEN final state must end with transform:none (the containing
 * block invariant for fixed descendants) — a transitionend-free cleanup pair
 * (inline clear + host value) guarantees it because the host open rule is
 * transform:none. No gesture-layer DOM, no setPointerCapture. Zero transform
 * writes remain true for the LEGACY rightward-close path.
 *
 * Coexistence with the host's overlay interactions (document capture click /
 * pointerup) is two-layered via gesture-guard.ts: (1) tryLock publishes an
 * axis-lock flag the instant the stroke locks horizontal — during
 * pointermove, strictly before any pointerup — and the host handlers yield
 * on it first, because they are registered EARLIER and the post-release
 * consume marks do not exist yet on the stroke's own release event (audit
 * S0: the host toggled first and the gesture toggled back, net zero);
 * (2) a classified swipe additionally marks its target chain consumed so
 * the synthetic click after the stroke can never toggle twice or navigate
 * a row.
 */

/**
 * Start-zone width as a FRACTION of the viewport width: the pointer counts
 * as "from the left edge" anywhere inside the left (RTL: right) strip this
 * wide. Fifth tuning pass (2026-08-29, user preference "识别区再扩宽到约占
 * 总宽的 45%"): the fixed 96px strip still missed landings beyond it, and
 * the user wants the sloppy, anywhere-in-the-left-half feel of native apps.
 * History of the constant: 24px (hotspot era) → 48px (third pass, fixed
 * "识别成对话内容滚动") → 96px (fourth pass — at that point the zone also
 * finally cleared Chrome Android's EDGE_WIDTH_DP=48dp history-navigation
 * trigger strip, whose strokes the browser claims and pointercancels; the
 * browser gesture itself is suppressed by the root overscroll-behavior-x:
 * none rule in layout.css.ts) → 0.45×viewport (fifth pass, this value).
 * Safety at this width: the release classification (0.16×w travel OR
 * 0.45px/ms velocity) still gates the commit, so widening cannot open on a
 * tap; vertical strokes reset at axis lock (≤8px of prevented movement) and
 * hand scrolling back; strokes beginning inside genuinely horizontally
 * scrollable containers are excluded from the zone entirely — see
 * findHorizontalScroller (at 45% the stats line / message code blocks sit
 * well inside the strip, so that guard is load-bearing).
 */
const START_ZONE_RATIO = 0.45

/**
 * The zone in pixels for a given viewport width (pure, exported for the
 * decision-table tests). Rounded so the probe boundary assertions stay
 * integral (390px → Math.round(175.5) = 176).
 */
function startZonePxFor(viewportWidthPx: number, ratio: number = START_ZONE_RATIO): number {
  return Math.round(viewportWidthPx * ratio)
}
/**
 * Axis-lock threshold: once the stroke's dominant axis has moved this far,
 * the axis is decided. Horizontal-dominant (|dx| > |dy|) locks the stroke
 * to X (a swipe); vertical-dominant abandons it to native scrolling.
 * Replaces the old 4px slop + 1.5× direction-bias pair — a 1.5× bias
 * rejected natural ~45° diagonal swipes (the other half of the
 * "识别成滚动" report). MUI uses a 3px uncertainty threshold; 8px is a
 * comfortable margin against tap jitter while still deciding in the first
 * ~16ms of movement.
 */
const LOCK_PX = 8
/** Distance thresholds as a fraction of the viewport width.
 *  Second tuning pass (2026-08-27, "识别成滚动" feedback): 0.16 open = ~62px
 *  on a 390px phone, 0.13 close = ~51px. Keep the open threshold above the
 *  close threshold so an accidental reverse swipe cannot re-open. */
const OPEN_DISTANCE_RATIO = 0.16
const CLOSE_DISTANCE_RATIO = 0.13
/** Velocity window: most-recent-60ms instantaneous speed (end-segment slope). */
const VELOCITY_WINDOW_MS = 60
/** px/ms speed thresholds for open / close (MUI uses 0.45). */
const OPEN_VELOCITY = 0.45
const CLOSE_VELOCITY = 0.45
/** Covers the .28s CSS transition; prevents reverse-gesture double-toggles. */
const COOLDOWN_MS = 350
/** How long a consumed gesture mark stays live (covers the synthetic click).
 * Short by design: browsers dispatch the synthetic click within tens of ms,
 * while iOS shells suppress it entirely — a long window with no delivery
 * would let the marks swallow the user's next genuine tap (dead-tap bug).
 * When upTo is absent from the release chain (edge swipe-in releases over
 * the main content) the mark walk reaches the document root, so this short
 * window is also the bound on how long any tap can be suppressed. */
const CONSUME_WINDOW_MS = 300
/**
 * Rightward travel (from the stroke start) that arms the OPEN follow, i.e.
 * flips the host state early so the real drawer subtree mounts. The arm sits at
 * the AXIS LOCK itself: tryLock already demanded horizontal dominance, and
 * every pixel between lock and arm was dead drag (user report 2026-08-29
 * 「右滑的过程中最开始有真空期,有一段卡的地方」). The release verdict still
 * decides the outcome, so arming early cannot commit a false open.
 */
const OPEN_FOLLOW_ARM_PX = 8
/**
 * Horizontal dominance the stroke must still show at ARM time. The axis lock
 * only demands `|dx| > |dy|` for the ONE sample that crosses the lock
 * threshold, and arming flips the host state immediately, so a scroll flick
 * whose first few pixels drifted sideways mounted the drawer mid-scroll
 * (dsh-web-mobile v3.3.6 #297/#298 reports the same shape). A genuine
 * horizontal swipe keeps |dy| near zero and still arms at OPEN_FOLLOW_ARM_PX, so
 * the no-dead-zone behaviour above survives. The margin (1.2 rather than 1.0)
 * keeps a stroke that merely ties from arming on one lucky sample.
 */
const OPEN_ARM_DOMINANCE = 1.2

/**
 * May an OPEN stroke arm yet?
 *
 * @param travelPx - rightward-logical travel from the stroke start (already
 *   mirrored for RTL by the caller, positive = toward the drawer's edge).
 * @param dy - raw vertical travel from the stroke start (sign ignored).
 * @returns true when the stroke has travelled far enough AND is still
 *   horizontal-dominant by OPEN_ARM_DOMINANCE.
 */
export function openArmReady(travelPx: number, dy: number): boolean {
  if (travelPx < OPEN_FOLLOW_ARM_PX) return false
  return travelPx >= Math.abs(dy) * OPEN_ARM_DOMINANCE
}
/**
 * The host's closed-slot offset as a PERCENTAGE of the drawer's own width
 * (`transform: translateX(-110%)` — the 10% overshoot hides the drawer's
 * shadow). Percentages are load-bearing for the open follow: the element
 * width changes mid-stroke when React swaps the collapsed rail for the real
 * drawer, and a percentage re-resolves against the current width while a
 * cached px value would not.
 */
const CLOSED_SLOT_PCT = 110
/** Duration of the self-run terminal close animation. Matches the host's
 * .28s drawer transition so the handoff feels identical. */
const COMMIT_ANIM_MS = 280
/** Percentage baseline of the OPEN-direction follow. The host's closed slot
 * is -110%, but following from -110% hides the first 28px of travel (the
 * 10% overshoot of the 280px drawer): the drawer stayed invisible until
 * ~dx=28 — user report 「刚开始会卡一下，之后才会拖出来」(measured: first
 * paint at dx=12 was left=-296, edge reached the viewport only at dx=28).
 * 101% keeps a small hidden margin (subpixel safety, would-be sliver at
 * exactly -100%) so the drawer edge answers the finger right after the
 * axis lock: at the 8px arm the edge is already ~5px on-screen (-102% left
 * only 2.4px and read as a vacuum; -110% hid the first 28px entirely).
 * The closed slot itself is only ever needed at TERMINAL states,
 * where CLOSED_SLOT_PCT is used verbatim. */
const OPEN_FOLLOW_BASE_PCT = 101

/** Pointer id we are tracking (multi-touch is ignored). */
let trackingPointer = 0
/** True once the stroke is axis-locked (direction bias passed). */
let tracking = false
/** Stroke samples (x + timestamp) for the recent-window velocity. */
let samples: Array<{ t: number; x: number }> = []
/** Stroke origin (for the direction-bias check). */
let startX = 0
let startY = 0
/** Last observed pointer position. `pointercancel` carries no coordinates
 * (measured: clientX/clientY are 0), so the cancel verdict reads these. */
let lastX = 0
let lastY = 0
/** Drawer visibility at lock time. */
let lockDrawerOpen = false
/** Expiry of the post-release cooldown (performance.now()). */
let cooldownUntil = 0
/** Element whose stroke was marked consumed (null = no live mark). */
let consumedEl: Element | null = null

/** B 档 follow state — one cache per stroke, set once at lock time so the
 * per-move writes never read layout (the spec review's rAF-contention
 * constraint). followDrawer stays bound for the whole stroke so a
 * released-then-re-engaged stroke (direction wobble) reuses the cache. */
let followDrawer: HTMLElement | null = null
let followEngaged = false
let strokeClosedTx = 0
let strokeRtl = false
/** True while an OPEN stroke has early-committed the host state (the drawer
 * subtree is mounted but pinned in its slot, following the finger). The
 * release must then either keep it open or toggle it back. */
let openFollowArmed = false

/**
 * Per-stroke counters a probe can read.
 *
 * The gesture is driven by timed pointer sequences, and a stroke that never
 * armed because the previous commit's cooldown had not lapsed looks exactly
 * like a follow that painted nothing: both end with the drawer at rest and no
 * inline transform. This object separates the two, so `probe:swipe` can retry a
 * stroke that never engaged instead of reporting a follow regression, and still
 * fail on one that armed and painted nothing. Counters only, no behaviour.
 */
export interface SwipeTelemetry {
  armed: number
  applied: number
  released: number
}

const swipeTelemetry: SwipeTelemetry = { armed: 0, applied: 0, released: 0 }

/** Publish the counters for the probe (no-op outside a browser). */
function publishTelemetry(): void {
  ;(globalThis as unknown as { __dshMaestroSwipe?: SwipeTelemetry }).__dshMaestroSwipe = swipeTelemetry
}

/** True once an open stroke has decided NOT to arm the follow (aborted arm:
 * a modal/takeover veto, a missing drawer) so it never retries mid-stroke. */
let openFollowRefused = false

interface SwipeThresholds {
  openDistanceRatio: number
  closeDistanceRatio: number
  velocityWindowMs: number
  openVelocity: number
  closeVelocity: number
  lockPx: number
  cooldownMs: number
  startZonePx: number
}

/**
 * Pure decision: what does this stroke do, given the drawer state?
 * `dx`/`dy` are raw pointer deltas (RTL mirrors X through `rtl`), `velX` is
 * the raw recent-window X velocity. The stroke must be locked horizontal
 * (|dx| > |dy| and past the lock slop) and direction-consistent; then
 * distance OR velocity wins, with the drawer-state-specific threshold.
 */
function classifySwipe(
  t: SwipeThresholds & { viewportWidthPx: number; drawerOpen: boolean },
  m: { dx: number; dy: number; velX: number },
  rtl: boolean,
): 'open' | 'close' | 'none' {
  // RTL mirrors the X axis: a rightward stroke (positive dx in LTR) is
  // leftward in RTL. Normalize to the logical direction before judging.
  const dx = rtl ? -m.dx : m.dx
  if (Math.abs(dx) <= t.lockPx) return 'none'
  if (Math.abs(dx) <= Math.abs(m.dy)) return 'none'
  if (t.drawerOpen) {
    // BOTH horizontal directions close (2026-08-29 sixth round, user report
    // 「根本没法左滑关闭」). Leftward is the natural "push it back into its
    // slot" gesture — and the only one the follow animation actually paints
    // (followTranslate's close branch follows leftward), so refusing it made
    // the drawer track the finger and then spring back, i.e. the animation
    // promised a close the classifier would not honor. Rightward stays
    // accepted verbatim: four tuning rounds of muscle memory ride on it and
    // failure scenarios B0/B1/B2 assert it. Nothing else competes for a
    // horizontal stroke while the drawer is open, so accepting both costs no
    // ambiguity.
    const travel = Math.abs(dx)
    if (travel / t.viewportWidthPx >= t.closeDistanceRatio) return 'close'
    const velX = rtl ? -m.velX : m.velX
    // A fling only counts when it agrees with the stroke's own direction
    // (same contradiction guard the open branch applies).
    if (velX > 0 !== dx > 0) return 'none'
    return Math.abs(velX) >= t.closeVelocity ? 'close' : 'none'
  }
  if (dx <= 0) return 'none'
  if (dx / t.viewportWidthPx >= t.openDistanceRatio) return 'open'
  const velX = rtl ? -m.velX : m.velX
  return velX >= t.openVelocity ? 'open' : 'none'
}

/**
 * Whether an ARMED open stroke survives the browser taking the gesture away.
 *
 * `pointercancel` means the browser claimed the interaction: a native scroll
 * it decided to run, a system gesture, a second finger, the OS interrupting.
 * The event carries no coordinates (measured in Chromium: `clientX`/`clientY`
 * are both 0), so the verdict has to be computed from the last observed
 * sample, and it must be the SAME verdict a release at that point would get —
 * the open follow already flipped the host state, so reverting a completed
 * swipe is what reads as "the drawer opens and immediately closes".
 *
 * Pure and exported for the decision-table tests; the runtime passes the last
 * sample's deltas plus the recent-window velocity.
 * @param m - last observed stroke deltas (raw, unmirrored) and X velocity.
 * @param viewportWidthPx - viewport width in CSS pixels.
 * @param rtl - whether the frame reads right-to-left.
 * @returns true when the drawer must stay open.
 */
export function armedStrokeSurvivesCancel(
  m: { dx: number; dy: number; velX: number },
  viewportWidthPx: number,
  rtl: boolean,
): boolean {
  return (
    classifySwipe(
      {
        openDistanceRatio: OPEN_DISTANCE_RATIO,
        closeDistanceRatio: CLOSE_DISTANCE_RATIO,
        velocityWindowMs: VELOCITY_WINDOW_MS,
        openVelocity: OPEN_VELOCITY,
        closeVelocity: CLOSE_VELOCITY,
        lockPx: LOCK_PX,
        cooldownMs: COOLDOWN_MS,
        startZonePx: startZonePxFor(viewportWidthPx),
        viewportWidthPx,
        // An armed stroke began on a CLOSED drawer; that is the question the
        // user answered, exactly as endStroke classifies its own release.
        drawerOpen: false,
      },
      m,
      rtl,
    ) === 'open'
  )
}

/**
 * Recent-window instantaneous velocity (px/ms) from the tail of the last
 * `windowMs` milliseconds of samples, up to `now`. Sliding X per ms between
 * the LAST TWO in-window samples — the end-of-stroke slope — so a long slow
 * drag then a quick flick reports the flick, not the drag average. Samples
 * older than the window are ignored. Fewer than two in-window samples → 0.
 */
function slidingVelocity(
  samples: Array<{ t: number; x: number }>,
  windowMs: number,
  now: number,
): number {
  const cutoff = now - windowMs
  const inWindow = samples.filter((s) => s.t >= cutoff)
  if (inWindow.length < 2) return 0
  const a = inWindow[inWindow.length - 2]!
  const b = inWindow[inWindow.length - 1]!
  const dt = b.t - a.t
  if (dt <= 0) return 0
  return (b.x - a.x) / dt
}

/**
 * Geometric start-hit test: the pointer went down in the left edge start
 * zone (when the drawer is closed) or inside the drawer content area (when
 * open). Pure and viewport-relative so it is unit-testable; the runtime
 * variant additionally checks the drawer geometry via the DOM.
 */
function hitTestStart(
  clientX: number,
  viewportWidthPx: number,
  rtl: boolean,
  t: Pick<SwipeThresholds, 'startZonePx'>,
): boolean {
  const edge = rtl ? viewportWidthPx - clientX : clientX
  return edge >= 0 && edge <= t.startZonePx
}

/**
 * Pure follow mapping (B 档): the translateX (px) to paint for a stroke
 * sample, or null when THIS sample has no follow. `closedTx` is the signed
 * closed-slot translateX (negative LTR, positive RTL — the drawer slides
 * off the anchored edge); `dx` is the RAW pointer delta; normalization
 * mirrors classifySwipe (`d = rtl ? -dx : dx`, rightward-logical positive =
 * toward open).
 *
 * Decision table (C3 hybrid, 2026-08-29 user decision):
 * - close stroke (drawer open): LEFTWARD-logical travel drags the drawer
 *   toward its closed slot, clamped at the slot; rightward-logical → null
 *   (the legacy A 档 close owns that direction — no follow, momentum-honest);
 * - open stroke (drawer closed): NOT used at runtime — the open direction
 *   follows through `followOpenTransform` instead, because its baseline has
 *   to stay a percentage across the subtree swap (see that function). The px
 *   mapping is kept pure and tested as the reference semantics;
 * - a zero closed slot (degenerate host without a closed transform) yields
 *   a constant 0 — the follow degrades to a no-op instead of inventing
 *   travel.
 */
function followTranslate(
  closedTx: number,
  dx: number,
  rtl: boolean,
  drawerOpen: boolean,
): number | null {
  const dir = closedTx <= 0 ? -1 : 1
  const slot = Math.abs(closedTx)
  const d = rtl ? -dx : dx
  if (drawerOpen) {
    if (d >= 0) return null
    // + 0 normalizes -0 (dir=-1 times a clamped 0) so strict equality in the
    // decision table and in probe comparisons sees a plain zero.
    return dir * Math.min(slot, -d) + 0
  }
  if (d <= 0) return null
  return dir * (slot - Math.min(slot, d)) + 0
}

/**
 * Pure follow mapping for the OPEN direction (B 档, 2026-08-29 second pass).
 * Returns the CSS transform to paint for a stroke that has already
 * early-committed the host state, or null when this sample has no follow
 * (leftward-logical travel, i.e. pulled back past the stroke origin).
 *
 * The baseline is the host's own PERCENTAGE slot (`translateX(-110%)`), kept
 * symbolic on purpose: at arm time the element is still the ~206px collapsed
 * rail and a frame later React has swapped in the ~280px drawer. A px
 * baseline captured before the swap would leave the wider drawer 74px
 * off-position (its slot is -308px, not -227px); `-110%` re-resolves against
 * the element's current width on every frame, so the same declaration is
 * correct across the mount. `min()`/`max()` clamp the open end so overshoot
 * cannot drag the drawer past its resting position.
 */
function followOpenTransform(travelPx: number, rtl: boolean): string | null {
  const t = rtl ? -travelPx : travelPx
  if (t <= 0) return null
  return rtl
    ? `translateX(max(0px, calc(${OPEN_FOLLOW_BASE_PCT}% - ${t}px)))`
    : `translateX(min(0px, calc(-${OPEN_FOLLOW_BASE_PCT}% + ${t}px)))`
}

/**
 * Minimal ancestor snapshot for the horizontal-scroller walk. Plain data on
 * purpose: the pure walk below is node:testable, and the runtime maps real
 * Elements onto this shape (chainFrom) before calling it.
 */
interface SwipeChainNode {
  parent: SwipeChainNode | null
  scrollWidth: number
  clientWidth: number
  overflowX: string
}

/**
 * Pure walk: the innermost element of the chain (self included) that is a
 * GENUINELY horizontally scrollable container — overflow-x auto/scroll AND
 * content actually overflowing (scrollWidth > clientWidth + 1; the +1
 * absorbs subpixel rounding). A stroke beginning inside one belongs to that
 * scroller: the browser claims the horizontal pan (pointercancel on real
 * devices) and the release classification must neither compete with it nor
 * preventDefault it away — prevention is what would break the strip's native
 * scrolling near the left edge once the start zone grew to 45% of the
 * viewport (the stats
 * line spans the full width; message code blocks are overflow-x:auto too).
 * CDP failure scenario C1 pins this contract. overflow-x:hidden/clip never
 * match: clipped content cannot pan, so a horizontal stroke there stays free
 * for the gesture layer.
 */
function findHorizontalScroller(node: SwipeChainNode | null): SwipeChainNode | null {
  let cur = node
  while (cur !== null) {
    if (
      (cur.overflowX === 'auto' || cur.overflowX === 'scroll') &&
      cur.scrollWidth > cur.clientWidth + 1
    ) {
      return cur
    }
    cur = cur.parent
  }
  return null
}

/** The open drawer element: the sidebar column of the frame. */
function findDrawer(): HTMLElement | null {
  const drawn = pickDrawerColumn(getFrame())
  return drawn instanceof HTMLElement ? drawn : null
}

/** True when the drawer is currently open (per the collapsed marker). */
function drawerOpen(): boolean {
  const frame = getFrame()
  return frame !== null && !frame.hasAttribute('data-sidebar-collapsed')
}

/**
 * Map the real DOM ancestor chain (target first, root last) onto the plain
 * SwipeChainNode shape findHorizontalScroller walks. Bounded by the document
 * depth (~15 nodes in this app) and run once per pointerdown, so the
 * getComputedStyle calls are not a per-frame cost.
 */
function chainFrom(target: Element): SwipeChainNode | null {
  let node: SwipeChainNode | null = null
  let el: Element | null = target
  while (el !== null) {
    node = {
      parent: node,
      scrollWidth: el.scrollWidth,
      clientWidth: el.clientWidth,
      overflowX: getComputedStyle(el).overflowX,
    }
    el = el.parentElement
  }
  return node
}

/**
 * Whether a modal dialog owns the screen (gestures must yield to it).
 *
 * A blocking modal is an `[aria-modal="true"]` that is not the shell's own
 * drawer dialog: DSH 0.2.2 marks the open drawer `aria-modal="true"
 * data-shortcut-modal="sidebar"`, so the bare query answered "a modal" for the
 * drawer itself. See modal-scope.ts for the measurements.
 * @returns true when a real dialog is up.
 */
function modalOpen(): boolean {
  return findBlockingModal() !== null
}

/**
 * Marker the host sets on the root of an active conversation.view overlay
 * (the trajectory tab, a file viewer, any future third-party view). It is the
 * generic overlay flag shared by every view tab, deliberately read here rather
 * than any plugin-specific marker.
 */
export const OVERLAY_SELECTOR = '[data-conversation-composer-overlay]'

/**
 * True when a full-screen takeover (taskboard / ssh) owns the frame, or any
 * host conversation.view overlay is open. In both cases the drawer edge-swipe
 * gestures yield so horizontal content scrolling (kanban columns, trajectory
 * tables, CSV/code panes) wins the left-edge start zone; the FAB still opens
 * the drawer.
 */
export function takeoverActive(): boolean {
  return (
    document.documentElement.hasAttribute('data-dsh-taskboard-active') ||
    document.documentElement.hasAttribute('data-dsh-ssh-active') ||
    document.querySelector(OVERLAY_SELECTOR) !== null
  )
}

/**
 * Selector for the pointer-owning overlay option lists the shell and its
 * plugins portal to `<body>`: the composer model picker and every other
 * `role="menu"` card, the `@` trigger candidate listbox, and the host's
 * `[data-trigger-menu]` shell that wraps it.
 */
export const OVERLAY_MENU_SELECTOR = '[role="menu"], [role="listbox"], [data-trigger-menu]'

/**
 * Whether an open overlay option list owns this stroke.
 *
 * These surfaces portal to `<body>` and land inside the drawer's start zone.
 * The model picker's card is 248px wide and every row spans x≈84..324 on a
 * 390px phone, so the left third of each row sits inside the 45% left-edge
 * zone. A finger's ordinary horizontal jitter reaches LOCK_PX there:
 * `tryLock` axis-locked the stroke, `applyFollow` reached
 * OPEN_FOLLOW_ARM_PX and `armOpenFollow` flipped the drawer open, the release
 * classified to `'none'`, and the release then marked the tap consumed — so
 * the row's click never reached React and the row read as dead. Reported as
 * "the model list appears, but choosing a model does nothing".
 *
 * A pointer that lands on an open overlay belongs to that overlay: the row's
 * own tap, and any drag the overlay handles, must reach it untouched.
 *
 * @param target - the stroke's event target (may be anything).
 * @returns true when the stroke must yield to the overlay.
 */
export function overlayMenuOwnsStroke(target: unknown): boolean {
  if (!isClosestLike(target)) return false
  return target.closest(OVERLAY_MENU_SELECTOR) !== null
}

/**
 * Whether a live text selection owns the pointer stroke.
 *
 * A selection-handle drag (and a long-press selection that appears between
 * pointerdown and the axis lock) is horizontally dominant and geometrically
 * indistinguishable from a drawer swipe, so the browser must keep it. Two
 * disjoint selection models have to be read:
 *
 * - the DOCUMENT selection (`window.getSelection()`) covers message-flow text
 *   and contenteditable hosts;
 * - a selection inside a text control lives on the ELEMENT as
 *   `selectionStart`/`selectionEnd` and is invisible to
 *   `window.getSelection()` — measured on the composer during a hijacked
 *   stroke: the textarea held 0..20 while the document selection reported
 *   isCollapsed. `document.activeElement` is the right anchor: a handle drag
 *   keeps focus inside the control, which also covers strokes whose points
 *   land outside the control's own box.
 *
 * Feature-detected end to end so the node:test suite can exercise it without
 * a DOM and older engines cannot throw out of a pointer handler.
 * @returns true when the stroke must yield to the selection.
 */
export function selectionOwnsStroke(): boolean {
  if (typeof window === 'undefined') return false
  const selection = window.getSelection()
  if (selection !== null && !selection.isCollapsed) return true
  if (typeof document === 'undefined') return false
  const active = document.activeElement as (HTMLElement & { selectionStart?: number | null; selectionEnd?: number | null }) | null
  if (active === null) return false
  const tag = active.tagName
  if (tag !== 'TEXTAREA' && tag !== 'INPUT') return false
  // Input types without a text selection (checkbox, number, email, …) report
  // null here, and older WebKit/Gecko throw InvalidStateError instead. Both
  // mean "no text selection is being dragged", never "the control owns this
  // stroke", so neither may escape from a pointer handler.
  try {
    const start = active.selectionStart
    const end = active.selectionEnd
    return typeof start === 'number' && typeof end === 'number' && start !== end
  } catch {
    return false
  }
}

/** Whether the swipe layer is on cooldown (animation in flight). */
function onCooldown(): boolean {
  return performance.now() < cooldownUntil
}

/**
 * Whether a second pointer means the browser owns this interaction.
 *
 * Two fingers on the screen mean a pinch, and a two-finger drag is never a
 * drawer swipe. Merely ignoring the extra pointer keeps the stroke alive —
 * and with it the touchmove preventDefault below, which cancels the native
 * pinch. On iOS that pinch is the only way back out of a zoom, so fighting it
 * recreates the trap where the page can be zoomed in but not back out. Hand
 * the whole interaction back instead.
 * @param trackingPointer - the pointer id currently owning the stroke (0 = none).
 * @param incomingPointerId - the pointer id of the new pointerdown.
 * @returns true when the live stroke must be abandoned.
 */
export function shouldAbortForMultiTouch(trackingPointer: number, incomingPointerId: number): boolean {
  return trackingPointer !== 0 && trackingPointer !== incomingPointerId
}

/**
 * Whether the touch count alone proves a multi-touch gesture: the
 * belt-and-braces path for engines that hand the pinch to the compositor
 * without delivering a second pointerdown.
 * @param touches - `TouchEvent.touches.length` for the current touchmove.
 * @returns true when the stroke must be abandoned before any preventDefault.
 */
export function shouldAbortForTouchCount(touches: number): boolean {
  return touches > 1
}

/**
 * Whether this touchmove may be prevented. iOS WebKit cancels scrolling for
 * the whole touch point on the FIRST prevented touchmove with no in-stroke
 * recovery (dsh-web-mobile v3.2.0 #223) — preventing from arm time turned the
 * edge start zone into a scroll dead zone. Pre-lock the native scroll must
 * proceed (touch-action: pan-y already covers the horizontal race); only a
 * locked-horizontal stroke prevents.
 * @param trackingPointer - the pointer id currently owning the stroke (0 = none).
 * @param touches - `TouchEvent.touches.length` for the current touchmove.
 * @param axisLocked - true once the stroke locked horizontal (`tracking`).
 * @returns true only when preventing is safe.
 */
export function shouldPreventTouchMove(trackingPointer: number, touches: number, axisLocked: boolean): boolean {
  if (trackingPointer === 0) return false
  if (shouldAbortForTouchCount(touches)) return false
  return axisLocked
}

/**
 * Cache the follow geometry for a freshly locked stroke. Runs ONCE per
 * stroke (one getComputedStyle, plus one getBoundingClientRect only for the
 * cold-start fallback); the per-move path afterwards is write-only.
 *
 * CLOSE strokes follow from a px baseline read here. OPEN strokes cannot:
 * the host renders TWO different subtrees in the same sidebar column —
 * collapsed it is a ~206px rail holding only Task Board / SSH / Files /
 * Session log (79 nodes, ZERO `role=treeitem`), open it is the ~280px drawer
 * with the session tree and footer (389 nodes, 15 treeitems). Dragging the
 * closed column would only reveal the rail (measured 2026-08-29, the user's
 * "完全不同的 UI、没有真实会话、位置全乱" report). The open direction therefore
 * commits FIRST and follows AFTER (armOpenFollow), which is also why its
 * baseline must stay a percentage rather than a px value cached here.
 */
function startFollow(): void {
  // Unbind first: followDrawer survives across strokes (endStroke releases
  // the styles AFTER reset(), so reset must not clear it). Without this an
  // open stroke would inherit the binding left by the previous close-follow
  // and start following after all — exactly what the probe assertion
  // swipe.open-stroke-no-follow catches.
  followDrawer = null
  followEngaged = false
  openFollowArmed = false
  openFollowRefused = false
  swipeTelemetry.armed = 0
  swipeTelemetry.applied = 0
  swipeTelemetry.released = 0
  publishTelemetry()
  // strokeRtl is read by the OPEN branch of applyFollow BEFORE it arms, so it
  // must be refreshed for every locked stroke — not only the close branch —
  // or an open stroke would inherit the previous stroke's reading direction.
  strokeRtl = frameRtl()
  const drawer = findDrawer()
  if (drawer === null) return
  // A closed stroke binds nothing here: the OPEN direction early-commits and
  // binds inside armOpenFollow, using a percentage baseline (the element's
  // width changes when React swaps the rail for the real drawer).
  if (!lockDrawerOpen) return
  followDrawer = drawer
  // The slot is 110% of the element's OWN width (the host's closed rule is
  // translateX(-110%), the extra 10% covering any shadow).
  //
  // Measuring the OPEN drawer is load-bearing (2026-08-29 seventh round,
  // user report 「左滑的时候会卡一下…会突然有出现半开不开的样子」 →
  // 「UI 会停在我最终滑动的地方，之后消失」). The previous baseline was a
  // slot observed on the CLOSED host, i.e. on the ~206px nav rail
  // (~-226.7px) — but the drawer being dragged is ~280px and parks at
  // ~-308px. followTranslate clamps at the slot, so the drag froze 81px
  // short of the edge: the drawer stopped under a still-moving finger
  // (「半开不开」), and the release then had to travel that remainder,
  // reading as a stall followed by a disappearance.
  //
  // Width is stable for the duration of a close stroke (no subtree swap
  // until the release commits), so a px baseline is safe here — unlike the
  // open direction, which must stay percentage-based because React swaps the
  // rail for the real drawer mid-stroke.
  const slot = (drawer.getBoundingClientRect().width * CLOSED_SLOT_PCT) / 100
  strokeClosedTx = strokeRtl ? slot : -slot
}

/**
 * Arm the OPEN follow: pin the drawer in its closed slot with an important
 * inline pair, THEN flip the host state in the same task. React mounts the
 * real ~280px drawer subtree while our inline transform holds it off-screen,
 * so the next move samples slide the genuine drawer — session tree and all —
 * out of the slot under the finger. Ordering matters: pin before the flip,
 * or the host's open rule (`transform: none`) paints the drawer at rest for
 * one frame and the user sees it snap into place before the follow starts.
 *
 * The backdrop and the FAB swap at the flip, which is the documented binary
 * behavior (spec review 缺陷 2: no opacity-following backdrop).
 */
/** True while the drawer subtree layout+paint is deliberately deferred by
 * the arm-time content-visibility split (see armOpenFollow). */
let cvDeferred = false

/** Re-materialize the drawer contents after the mount-frame split. */
function revealDrawerContent(): void {
  if (!cvDeferred) return
  cvDeferred = false
  followDrawer?.style.removeProperty('content-visibility')
  const el = findDrawer()
  if (el !== null && el !== followDrawer) el.style.removeProperty('content-visibility')
}

function armOpenFollow(ctx: ClientContext): void {
  if (openFollowArmed || openFollowRefused) return
  const drawer = findDrawer()
  if (drawer === null || modalOpen() || takeoverActive()) {
    openFollowRefused = true
    return
  }
  followDrawer = drawer
  followEngaged = true
  swipeTelemetry.armed += 1
  publishTelemetry()
  drawer.style.setProperty('transition', 'none', 'important')
  const pinned = followOpenTransform(0.0001, strokeRtl)
  drawer.style.setProperty('transform', pinned ?? `translateX(-${CLOSED_SLOT_PCT}%)`, 'important')
  // Split the mount cost (2026-08-29, user report 「滑动不会立刻生效，而是卡
  // 那么零点几秒」): the toggle below synchronously mounts the 389-node
  // drawer subtree, and reconcile + style + layout + paint all land in ONE
  // long task — measured 308ms at 4x CPU throttle, a quarter-second of
  // frozen screen on a phone. content-visibility:hidden (set BEFORE the
  // flip, on the column that survives the subtree swap) makes the mount
  // frame skip subtree layout+paint — the panel BOX still paints and the
  // compositor keeps following the finger — and the contents materialize
  // two frames later via revealDrawerContent(), where the motion masks the
  // second (smaller) block. Ignored by browsers without support (no-op).
  drawer.style.setProperty('content-visibility', 'hidden', 'important')
  cvDeferred = true
  openFollowArmed = true
  ctx.layout.toggleSidebar()
  requestAnimationFrame(() => {
    requestAnimationFrame(revealDrawerContent)
  })
}

/**
 * Paint this move sample's follow position. Null mapping (legacy direction
 * or pulled back past the stroke origin) releases the inline styles so the
 * host transition is live again — the drawer springs to wherever the host
 * state puts it and the classification still owns the release. Re-engaging
 * after a null sample rewrites both inline properties, which also
 * self-heals anything that restored them mid-stroke (React re-render).
 *
 * Both properties MUST be written with `important` priority. The open state
 * is styled by our own `transform: none !important` (layout.css.ts — the
 * containing-block rule for the settings overlay), which outranks a plain
 * inline declaration: a normal `style.transform = ...` leaves the computed
 * transform at `none` and the drawer never moves. That is exactly how the
 * first follow implementation shipped invisible while every inline-string
 * assertion passed (2026-08-29) — assert COMPUTED transform, never
 * `element.style.transform`.
 */
function applyFollow(ctx: ClientContext, dx: number, dy: number): void {
  if (!tracking) return
  if (!lockDrawerOpen) {
    // OPEN direction: arm once the stroke is far enough AND still horizontal,
    // then follow with the percentage baseline (the element's width changes
    // across the mount).
    const travel = strokeRtl ? -dx : dx
    if (!openFollowArmed) {
      if (!openArmReady(travel, dy)) return
      armOpenFollow(ctx)
      if (!openFollowArmed) return
    }
    const value = followOpenTransform(dx, strokeRtl)
    if (value === null) {
      // Pulled back past the origin: hold the drawer parked in its slot
      // rather than releasing (releasing would let the host animate it open
      // behind the finger). The release still classifies and may revert.
      paintFollow(`translateX(-${CLOSED_SLOT_PCT}%)`)
      return
    }
    paintFollow(value)
    return
  }
  if (followDrawer === null) return
  const tx = followTranslate(strokeClosedTx, dx, strokeRtl, lockDrawerOpen)
  if (tx === null) {
    // Pulled back past the origin. Hold the drawer at rest instead of
    // releasing the inline pair: releasing would restore the host's .28s
    // transition mid-stroke, so a direction wobble would animate the drawer
    // and then jump when the finger crosses back — the same reason the open
    // branch pins instead of releasing.
    followEngaged = true
    paintFollow('translateX(0px)')
    return
  }
  followEngaged = true
  paintFollow(`translateX(${tx}px)`)
}

/**
 * Paint one follow sample, rebinding when the host replaced the column.
 *
 * The arm captures the column once; the host swaps its subtree (280px drawer
 * against the 206px rail) and a re-render can replace the node itself, after
 * which the captured element is detached and its inline styles stop painting.
 * `followTarget` keeps the captured node while it is connected and resolves the
 * live one only when it is not, so a per-sample `querySelector` never runs.
 * @param value - the transform to write, already resolved for this sample.
 */
function paintFollow(value: string): void {
  const { node, rebound } = followTarget(followDrawer, findDrawer)
  if (node === null) return
  swipeTelemetry.applied += 1
  publishTelemetry()
  if (rebound) {
    followDrawer = node
    // A node the host just mounted carries no inline pair: pin the transition
    // again, or the follow animates to each sample instead of tracking the finger.
    node.style.setProperty('transition', 'none', 'important')
  }
  node.style.setProperty('transform', value, 'important')
}

/**
 * Drop the inline follow styles. The host stylesheet retakes control: with
 * the transition restored, clearing the transform animates the drawer from
 * the finger position to whatever the CURRENT host state says. Called on
 * every end-stroke branch (revert: this IS the spring-back; commit: the
 * same-task retarget below overrides the initial leg before any paint).
 */
function releaseFollowStyles(): void {
  const el = followDrawer
  if (!followEngaged || el === null) return
  swipeTelemetry.released += 1
  publishTelemetry()
  followEngaged = false
  el.style.removeProperty('transition')
  el.style.removeProperty('transform')
}

/** A close commit that is still animating to the closed slot before the host
 * state flips. The flip MUST wait: the sidebar column renders two mutually
 * exclusive subtrees (280px drawer when open, 206px nav rail when closed),
 * and React swaps them some ~200ms after the marker flips — measured
 * mid-animation at t≈200ms of a 280ms transition (width 280→206, tx jumped
 * -207.6→-181.9 as -110% re-resolved against the narrower rail). Flipping
 * first therefore replaces the drawer's content and retargets its transition
 * IN FLIGHT — user report 「最后抽屉样式突然消失,不是自然的动画收起」.
 * Late commit: animate the inline transform to the slot, flip only when the
 * drawer is already off-screen, then drop the inline pair. */
let pendingCommit: { el: HTMLElement; ctx: ClientContext; timer: number } | null = null

function finishPendingCommit(): void {
  const pending = pendingCommit
  if (pending === null) return
  pendingCommit = null
  window.clearTimeout(pending.timer)
  // The element may already be unmounted (React swaps the subtree at the
  // flip); stripping inline from a detached node is a harmless no-op.
  pending.el.style.removeProperty('transition')
  pending.el.style.removeProperty('transform')
  // If the host already closed while our animation ran (e.g. a genuine
  // backdrop tap inside the 280ms window), the flip already happened and a
  // blind toggle would RE-OPEN the drawer — skip it.
  const frame = getFrame()
  if (frame !== null && !frame.hasAttribute('data-sidebar-collapsed')) {
    pending.ctx.layout.toggleSidebar()
  }
}

/** Animate `el` to `targetTx` with our own transition, flip the host when it
 * lands. One-shot: a second call settles the previous commit first. */
function commitWithAnimation(ctx: ClientContext, el: HTMLElement, targetTx: string): void {
  finishPendingCommit()
  el.style.setProperty('transition', `transform ${COMMIT_ANIM_MS}ms ease-in-out`, 'important')
  // Flush the before-change style so the transition provably starts from the
  // current (finger) position instead of risking a coalesced recalc that
  // would jump straight to the target.
  void el.getBoundingClientRect()
  el.style.setProperty('transform', targetTx, 'important')
  // No backdrop fade here: the host mask owns its own opacity transition and
  // unmounts on its own schedule, so there is nothing of ours to keep in step.
  cooldownUntil = performance.now() + COOLDOWN_MS
  pendingCommit = {
    el,
    ctx,
    timer: window.setTimeout(finishPendingCommit, COMMIT_ANIM_MS + 40),
  }
}

/** Terminal close commit: animate the drawer into the closed slot, then flip
 * the host. The slot must be the host's REAL closed rule (-110%), because
 * after the flip the closed host paints exactly this value — dropping the
 * inline pair must be a no-op, not a jump. */
function commitFollowClose(ctx: ClientContext): void {
  const el = followDrawer
  followDrawer = null
  followEngaged = false
  if (el === null) {
    // No follow binding (defensive): fall back to the immediate flip.
    releaseFollowStyles()
    ctx.layout.toggleSidebar()
    cooldownUntil = performance.now() + COOLDOWN_MS
    return
  }
  const target = strokeRtl
    ? `translateX(${CLOSED_SLOT_PCT}%)`
    : `translateX(-${CLOSED_SLOT_PCT}%)`
  commitWithAnimation(ctx, el, target)
}

/** Cancel paths: styles back to the host, pointer state to idle. An armed
 * open follow has already flipped the host state, so a cancel must also
 * toggle it back — release the inline pair first so the host transition
 * animates home from the finger position within the same task. */
function abortStroke(ctx: ClientContext | null, immediate = false): void {
  if (pendingCommit !== null) {
    // A terminal commit is animating: this stroke already ended. Only a
    // teardown (dispose) must settle it synchronously; otherwise let the
    // timer land the flip.
    if (immediate) finishPendingCommit()
    return
  }
  const wasArmed = openFollowArmed
  openFollowArmed = false
  openFollowRefused = false
  revealDrawerContent()
  if (wasArmed && ctx !== null && followDrawer !== null && !immediate) {
    // Armed open stroke aborted mid-follow: the host is already open, and
    // flipping now would swap the subtree mid-motion — same artifact as the
    // close release. Animate back into the slot, then flip.
    reset()
    commitFollowClose(ctx)
    return
  }
  releaseFollowStyles()
  reset()
  if (wasArmed && ctx !== null) {
    ctx.layout.toggleSidebar()
    cooldownUntil = performance.now() + COOLDOWN_MS
  }
}

/**
 * The browser took the stroke away (`pointercancel`): settle it from the last
 * observed sample instead of reverting blindly.
 *
 * An armed open follow has ALREADY flipped the host state, so the plain abort
 * animates the drawer back into its slot — the user watches the drawer open
 * and close itself. Measured on 0.2.2-rc.1 at 390x844 (Chromium, CDP touch):
 * the drawer flipped open at the 8px axis lock, the browser claimed the
 * horizontal drag one move later, `onPointerCancel` → `abortStroke` → the
 * drawer was collapsed again 320ms later. When the finger already travelled
 * past the open threshold the stroke is honoured instead: the inline follow
 * pair is dropped (the host transition finishes the motion from the finger
 * position, exactly like a release) and the drawer stays open.
 *
 * Everything else keeps the old abort: a twitch never opened the drawer
 * meaningfully, a multi-touch pinch is not a swipe, and a terminal close
 * commit must still land.
 * @param ctx - client context (host layout service).
 * @param viewportWidthPx - viewport width for the distance threshold.
 */
function cancelStroke(ctx: ClientContext, viewportWidthPx: number): void {
  if (pendingCommit !== null || !openFollowArmed || !tracking) {
    abortStroke(ctx)
    return
  }
  const vel = slidingVelocity(samples, VELOCITY_WINDOW_MS, performance.now())
  const keep = armedStrokeSurvivesCancel(
    { dx: lastX - startX, dy: lastY - startY, velX: vel },
    viewportWidthPx,
    strokeRtl,
  )
  if (!keep) {
    abortStroke(ctx)
    return
  }
  // Keep it. The release below mirrors endStroke's armed-open 'open' branch:
  // drop the inline follow pair first so the host transition animates from the
  // finger position, then cool down so the same stroke cannot toggle twice.
  openFollowArmed = false
  openFollowRefused = false
  revealDrawerContent()
  releaseFollowStyles()
  reset()
  cooldownUntil = performance.now() + COOLDOWN_MS
}

/** Start a stroke; returns true when it may be tracked. */
function beginStroke(
  event: PointerEvent,
  rtl: boolean,
  viewportWidthPx: number,
): boolean {
  if (onCooldown()) return false
  if (modalOpen()) return false
  if (takeoverActive()) return false
  // An open overlay option list owns the pointers on it. The model picker and
  // the other body-portalled menus overlap the start zone, so without this
  // yield a row tap whose finger drifts past LOCK_PX becomes a drawer stroke
  // that consumes the tap (see overlayMenuOwnsStroke).
  if (overlayMenuOwnsStroke(event.target)) return false
  // A live selection owns the stroke: yield before any geometric test. This
  // also blocks swipe-open while a stale selection is alive; one tap collapses
  // the selection everywhere, and backdrop tap-to-close is unaffected (a tap
  // never reaches beginStroke's scroller/lock path).
  if (selectionOwnsStroke()) return false
  // A live draggable (cooperation mark, see drag-yield.ts) or a plugin-shipped
  // floating widget (positional heuristic) owns the stroke: yield before any
  // geometric test so the drawer cannot arm for a drag that starts inside the
  // start zone.
  if (dragMarkYields(event.target, document)) return false
  if (floatingWidgetYields(event)) return false
  if (!(event.target instanceof Element)) return false
  // A stroke beginning inside a genuinely horizontally scrollable container
  // belongs to that scroller (the stats line, a message code block, any
  // carousel): yield it so its native horizontal pan survives — and so the
  // wide 45%-of-viewport start zone cannot turn a strip scroll into a
  // drawer open (failure scenario C1). Applies to both branches: inside the
  // drawer the same "scroller owns horizontal" semantics should hold.
  if (findHorizontalScroller(chainFrom(event.target)) !== null) return false
  const open = drawerOpen()
  if (open) {
    // Close strokes may start ANYWHERE over the frame (2026-08-29 sixth
    // round, user report 「希望打开抽屉之后以外的部分可以进行左滑」). The
    // previous gate required the start point inside the drawer's own
    // geometry and explicitly rejected the backdrop, so the ~28% of the
    // screen beside the drawer swallowed every swipe — combined with the
    // leftward verdict being refused, closing felt impossible. Nothing else
    // owns a horizontal stroke while the drawer is open (the conversation is
    // behind the backdrop), so the whole frame is fair game.
    //
    // Tap-to-close on the backdrop is unaffected: a tap never reaches
    // tryLock, so endStroke returns on !wasTracking without writing a
    // consume mark, and the document-capture click handler passes backdrop /
    // FAB clicks through unconditionally anyway.
    const frame = getFrame()
    if (frame === null) return false
    const rect = frame.getBoundingClientRect()
    if (event.clientX < rect.left || event.clientX > rect.right) return false
    if (event.clientY < rect.top || event.clientY > rect.bottom) return false
    // A session-row action menu (kebab) owns its own tap.
    if (event.target.closest('[class*="sessionRow"] button') !== null) return false
  } else if (!hitTestStart(event.clientX, viewportWidthPx, rtl, { startZonePx: startZonePxFor(viewportWidthPx) })) {
    return false
  }
  trackingPointer = event.pointerId
  tracking = false
  startX = event.clientX
  startY = event.clientY
  lastX = event.clientX
  lastY = event.clientY
  samples = [{ t: event.timeStamp, x: event.clientX }]
  return true
}

/**
 * Axis-lock the stroke once its dominant axis has moved LOCK_PX. Horizontal
 * dominance (|dx| > |dy|) locks to X and is tracked; vertical dominance
 * abandons the stroke back to native scrolling (browser takes over, no
 * further preventDefault). Once locked the axis never re-decides — matching
 * MUI's UNCERTAINTY_THRESHOLD semantics.
 */
function tryLock(event: PointerEvent): boolean {
  const dx = event.clientX - startX
  const dy = event.clientY - startY
  if (Math.max(Math.abs(dx), Math.abs(dy)) < LOCK_PX) return false
  if (Math.abs(dx) <= Math.abs(dy)) {
    // Vertical-dominant: hand the touch back to scrolling.
    reset()
    return false
  }
  tracking = true
  lockDrawerOpen = drawerOpen()
  // Publish the lock to the host handlers (see gesture-guard.ts): they run
  // EARLIER in this release event's capture phase, before endStroke writes
  // any consume mark — the flag is their only ordering-proof yield signal
  // (audit S0/S1).
  markStrokeLocked()
  startFollow()
  return true
}

/** Append a sample and prune the window. */
function pushSample(event: PointerEvent): void {
  samples.push({ t: event.timeStamp, x: event.clientX })
  const cutoff = event.timeStamp - VELOCITY_WINDOW_MS
  let i = 0
  while (i < samples.length - 1 && samples[i]!.t < cutoff) i += 1
  if (i > 0) samples = samples.slice(i)
}

/**
 * Release the stroke: classify, then either commit or spring back.
 *
 * B 档 ordering is load-bearing: the verdict is computed FIRST (the follow
 * position IS dx, so classifySwipe decides complete-vs-revert exactly as in
 * A 档), then the inline follow styles are dropped — restoring the host
 * transition and clearing the transform starts an animation toward the
 * drawer's CURRENT host state — and only then does the commit flip the host
 * state, retargeting that transition within the SAME task. No paint happens
 * between the two, so the user sees one continuous motion from the finger
 * position into the final state; a reverted stroke simply animates home.
 *
 * An ARMED OPEN follow inverts the commit: the host state was already
 * flipped at arm time, so a positive verdict must NOT toggle again (that
 * would close the drawer the user just pulled out) and a negative verdict
 * must toggle BACK. Either way the inline release comes first, so the host
 * transition animates from the finger position to whichever state wins.
 */
function endStroke(
  ctx: ClientContext,
  event: PointerEvent,
  rtl: boolean,
  viewportWidthPx: number,
): void {
  const wasTracking = tracking
  const armedOpen = openFollowArmed
  openFollowArmed = false
  openFollowRefused = false
  // Velocity must be computed before reset() clears the samples.
  const vel = slidingVelocity(samples, VELOCITY_WINDOW_MS, event.timeStamp)
  // Distance is measured from the stroke START (not the axis-lock point):
  // the slop is an activation gate, not travel that should consume the
  // user's swipe distance. Measuring from the lock point made the effective
  // travel = slop + threshold (e.g. 4px + 78px), so a 78px threshold
  // actually needed ~82px+ of finger travel — the "feels like half the
  // screen" complaint. From the start, a 78px threshold is a 78px swipe.
  const dx = event.clientX - startX
  const dy = event.clientY - startY
  reset()
  if (!wasTracking) {
    // A stroke that armed the follow is by definition locked, so this branch
    // cannot leave the host state flipped — but keep the invariant explicit.
    if (armedOpen) {
      commitFollowClose(ctx)
    }
    return
  }
  const modal = modalOpen()
  // An armed open follow has already flipped the marker, so classifySwipe
  // must still be asked the question the USER answered: it was a closed
  // drawer when the stroke began (lockDrawerOpen), which is what the stored
  // flag holds — never re-read drawerOpen() here.
  const verdict =
    modal || (!armedOpen && onCooldown())
      ? ('none' as const)
      : classifySwipe(
          {
            openDistanceRatio: OPEN_DISTANCE_RATIO,
            closeDistanceRatio: CLOSE_DISTANCE_RATIO,
            velocityWindowMs: VELOCITY_WINDOW_MS,
            openVelocity: OPEN_VELOCITY,
            closeVelocity: CLOSE_VELOCITY,
            lockPx: LOCK_PX,
            cooldownMs: COOLDOWN_MS,
            startZonePx: startZonePxFor(viewportWidthPx),
            viewportWidthPx,
            drawerOpen: lockDrawerOpen,
          },
          { dx, dy, velX: vel },
          rtl,
        )
  // The mount-frame split must never survive into a terminal state: reveal
  // the contents (no-op unless armed this stroke) before any release or
  // commit animation.
  revealDrawerContent()
  // Terminal styles, per verdict. CLOSE commits are LATE: animate the inline
  // transform into the closed slot and flip the host only when the drawer is
  // already off-screen (commitFollowClose → commitWithAnimation) — flipping
  // first swaps the sidebar subtree mid-animation (measured: width 280→206
  // at t≈200ms of the 280ms transition, tx jumped backward). OPEN verdicts
  // and the revert/modal/cooldown paths keep the plain release: the host
  // stays in its current state, so its own transition finishes the motion
  // and no subtree swap can be in flight. Every path either releases or
  // hands the inline pair to the pending commit — it can never leak.
  if (armedOpen) {
    // The host is already open (early commit). Keep it on 'open', otherwise
    // animate back into the slot and flip closed.
    if (verdict === 'open') {
      releaseFollowStyles()
      cooldownUntil = performance.now() + COOLDOWN_MS
    } else {
      commitFollowClose(ctx)
    }
    if (event.target instanceof Element) markStrokeConsumed(event.target)
    return
  }
  if (!(event.target instanceof Element)) return
  if (verdict === 'close') {
    // Mark the stroke consumed so the tap's synthetic click cannot
    // double-toggle or navigate a row. The mark walks the ancestor chain up
    // to the DRAWER (not the frame): the synthetic click always lands on the
    // stroke's own start target (left-edge start zone / drawer content), never
    // on the backdrop — but the backdrop is a frame child, so marking up to
    // the frame would make the host treat a genuine backdrop tap within the
    // 300ms window as consumed and swallow the close (the "tap twice to close"
    // bug). Marking stays IMMEDIATE even though the flip is late: the mark
    // snapshots the chain now, and the synthetic click arrives within ~10ms.
    markStrokeConsumed(event.target)
    commitFollowClose(ctx)
    return
  }
  releaseFollowStyles()
  if (verdict === 'open') {
    // Unreachable for a tracked stroke (an unarmed stroke is by definition
    // drawer-open at start), but keep the host-service commit symmetric.
    markStrokeConsumed(event.target)
    ctx.layout.toggleSidebar()
    cooldownUntil = performance.now() + COOLDOWN_MS
  }
}

/**
 * Mark the released stroke so its synthetic click cannot re-toggle the drawer
 * or activate a row.
 *
 * The mark walks the ancestor chain up to the DRAWER when the stroke started
 * inside it: the host's dimming layer is a frame child, so stopping at the frame
 * would make the host treat a genuine mask tap within the window as consumed
 * and swallow the close (the "tap twice to close" bug). A stroke that started
 * OUTSIDE the drawer (the left-edge start zone, or — since closing accepts
 * the whole frame — the mask itself) has no drawer in its chain, so the
 * walk would otherwise run all the way to the document root and briefly
 * shadow every tap on the page; the frame is the tightest correct stop for
 * those, and it is what must be marked anyway, because a mask-started
 * close stroke needs its own overlay click consumed.
 */
function markStrokeConsumed(target: Element): void {
  const drawer = findDrawer()
  const upTo =
    drawer !== null && drawer.contains(target) ? drawer : getFrame() ?? null
  markGestureConsumed(target, CONSUME_WINDOW_MS, upTo)
  consumedEl = target
}

/** Forget stroke state (called on cancel / visibility change / blur). */
function reset(): void {
  trackingPointer = 0
  tracking = false
  samples = []
  clearStrokeLocked()
}

/** The logical reading direction of the frame (RTL support). */
function frameRtl(): boolean {
  const frame = getFrame()
  return frame !== null && getComputedStyle(frame).direction === 'rtl'
}

/** Install the gesture layer for the current mobile breakpoint. */
export function installSidebarSwipe(ctx: ClientContext): void {
  installMobileEffect(ctx, 'dsh-mobile-nav: sidebar swipe gestures', () => {
    const viewportWidth = (): number =>
      window.innerWidth || document.documentElement.clientWidth || 0

    const onPointerDown = (event: PointerEvent): void => {
      // A new pointer starts a new interaction epoch: drop the previous
      // stroke's click gate. When the browser never delivers the synthetic
      // click (iOS shells suppress it after a swipe), this — together with
      // the short CONSUME_WINDOW_MS — keeps the next genuine tap alive
      // instead of eating it at the document-capture click handler.
      consumedEl = null
      clearStrokeLocked() // belt-and-suspenders: a lost stroke must not leak its lock into this epoch
      if (event.pointerType !== 'touch' && event.pointerType !== 'pen') return
      if (shouldAbortForMultiTouch(trackingPointer, event.pointerId)) {
        abortStroke(ctx)
        return
      }
      beginStroke(event, frameRtl(), viewportWidth())
    }

    const onPointerMove = (event: PointerEvent): void => {
      if (event.pointerId !== trackingPointer) return
      // Recorded before any guard: a pointercancel that follows this move has
      // no coordinates of its own (see cancelStroke).
      lastX = event.clientX
      lastY = event.clientY
      // A modal may rise mid-stroke (e.g. an a11y trap opening) — spec review
      // 缺陷 1's guard, now per-MOVE because B 档 paints a transform the
      // modal must not inherit: abandon and spring the drawer back.
      if (modalOpen() || takeoverActive()) {
        abortStroke(ctx)
        return
      }
      if (!tracking) {
        // A long-press selection can appear AFTER pointerdown but BEFORE the
        // axis lock: abandon the stroke and hand the touch back so the handles
        // become draggable (reset() also lifts the touchmove preventDefault).
        // Once locked the gesture stays committed — a selection never appears
        // mid-swipe.
        if (selectionOwnsStroke()) {
          reset()
          return
        }
        // Second timing window for the drag signals: a dragger often raises the
        // mark (or moves the widget under the pointer) AFTER our pointerdown
        // handler ran. Re-check at every lock attempt so the stroke yields
        // before the axis locks — once locked it stays committed.
        if (dragMarkYields(event.target, document) || floatingWidgetYields(event)) {
          reset()
          return
        }
        if (tryLock(event)) {
          pushSample(event)
          applyFollow(ctx, event.clientX - startX, event.clientY - startY)
        }
      } else {
        pushSample(event)
        applyFollow(ctx, event.clientX - startX, event.clientY - startY)
      }
    }

    const onPointerUp = (event: PointerEvent): void => {
      if (event.pointerId !== trackingPointer) return
      endStroke(ctx, event, frameRtl(), viewportWidth())
    }

    // The browser claimed the gesture (native scroll, system gesture, OS
    // interruption). Cancel carries no coordinates, so the stroke is settled
    // from the last observed sample: an armed open follow that already
    // travelled past the open threshold is honoured instead of reverted.
    const onPointerCancel = (event: PointerEvent): void => {
      if (event.pointerId !== trackingPointer) return
      cancelStroke(ctx, viewportWidth())
    }

    // The browser may synthesize a click a few ms after the stroke's
    // pointerup. The host overlay handlers and the FAB / backdrop element
    // listeners would treat it as a tap; swallow it at document capture so
    // a swipe can never toggle twice or navigate a row. Non-gesture taps
    // (no live mark) pass through untouched.
    //
    // A click whose target is (or is inside) the backdrop or the FAB is
    // NEVER a gesture's synthetic click: the stroke start is always the
    // left-edge start zone or the drawer content, never the backdrop (outside
    // the drawer, on the right) or the FAB. The mark chain can reach them
    // in degenerate hit-test cases (e.g. a stroke starting on a point where
    // the empty drawer does not register as the event target), and
    // swallowing that click would break the "tap the backdrop to close"
    // path — the "tap twice to close" bug. Let those clicks through.
    const onClick = (event: MouseEvent): void => {
      if (consumedEl === null) return
      if (!(event.target instanceof Element)) return
      // A genuine dimming-layer / FAB tap is always let through: their own click
      // listeners toggle the drawer, and a consume mark that walked to the
      // document root would otherwise swallow it ("tap twice to close").
      // The dimming layer is the host's `div[data-sidebar-mask]`; this plugin
      // ships no backdrop of its own.
      // The one exception is a click on the overlay element that STARTED the
      // just-committed stroke — since close strokes may begin anywhere over
      // the frame, the mask can now be the stroke's own start target,
      // and letting its synthetic click through would re-toggle the drawer
      // straight back open.
      const overlay = event.target.closest(
        '[data-sidebar-mask], [data-mobile-nav="fab"]',
      )
      if (overlay !== null && !overlay.contains(consumedEl)) return
      if (!consumeIfGestured(event)) return
      event.stopPropagation()
      event.preventDefault()
      consumedEl = null
    }

    const onVisibility = (): void => {
      if (document.hidden) abortStroke(ctx)
    }

    // Edge-touch priority (iOS UIScreenEdgePanGestureRecognizer semantics):
    // a stroke that began inside the left-edge start zone must never be
    // claimed by native scrolling. touch-action: pan-y already forbids the
    // browser from panning it horizontally; this preventDefault (passive:
    // false) additionally stops the vertical-scroll claim, so the pointer
    // event stream reaches the gesture layer intact on browsers where the
    // scroller wins the race (iOS Safari in particular — headless cannot
    // reproduce that behavior). The prevent is gated on the axis lock (see
    // shouldPreventTouchMove): iOS WebKit cancels the touch point's scrolling
    // on the FIRST prevented touchmove with no in-stroke recovery
    // (dsh-web-mobile v3.2.0 #223), so preventing pre-lock would turn the
    // start zone into a scroll dead zone. Vertical-dominant strokes abandon
    // the gesture at lock time (reset() clears trackingPointer) having never
    // been prevented, so their native scroll was never at risk. Strokes
    // starting inside a genuinely horizontally scrollable container never
    // reach this state at all (beginStroke rejects them via
    // findHorizontalScroller), so their native horizontal pan is never
    // prevented.
    //
    // Multi-touch is the one case that must never be prevented: two fingers
    // mean a pinch, and preventDefault on those touchmoves cancels the
    // browser's zoom gesture. The pointerdown guard above already abandons
    // the stroke when a second finger lands; this is the belt-and-braces path
    // for engines that hand the gesture to the compositor without delivering
    // a second pointerdown.
    const onTouchMove = (event: TouchEvent): void => {
      if (trackingPointer === 0) return
      if (shouldAbortForTouchCount(event.touches.length)) {
        abortStroke(ctx)
        return
      }
      // Gate on the axis lock (see shouldPreventTouchMove): pre-lock the
      // touch keeps its native scroll; only a locked-horizontal stroke is
      // prevented so the pointer stream reaches the gesture layer intact.
      // Ordering load-bearing: pointermove (which sets the lock) is
      // dispatched before the same frame's touchmove, so the lock frame is
      // already prevented — one frame late if an engine ever reorders them.
      if (!shouldPreventTouchMove(trackingPointer, event.touches.length, tracking)) return
      // Once the scroller claims a touch its touchmove turns non-cancelable
      // and the prevent is a no-op (Chrome logs it) — skip it explicitly.
      if (!event.cancelable) return
      event.preventDefault()
    }

    document.addEventListener('pointerdown', onPointerDown, true)
    document.addEventListener('pointermove', onPointerMove, true)
    document.addEventListener('pointerup', onPointerUp, true)
    document.addEventListener('pointercancel', onPointerCancel, true)
    document.addEventListener('click', onClick, true)
    document.addEventListener('touchmove', onTouchMove, { capture: true, passive: false })
    const onBlur = (): void => abortStroke(ctx)
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('blur', onBlur)

    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true)
      document.removeEventListener('pointermove', onPointerMove, true)
      document.removeEventListener('pointerup', onPointerUp, true)
      document.removeEventListener('pointercancel', onPointerCancel, true)
      document.removeEventListener('click', onClick, true)
      document.removeEventListener('touchmove', onTouchMove, { capture: true } as EventListenerOptions)
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('blur', onBlur)
      abortStroke(ctx, true)
    }
  })
}
