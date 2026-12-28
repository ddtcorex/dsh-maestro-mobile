# Changelog

All notable changes to this project are documented in this file. Format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/); this project uses
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [2.1.0] - 2026-12-27

### Changed

- Support DSH 0.4.x beside 0.3.x: `engines.dsh` and every `@deepseek-ai/dsh-*` peer are `>=0.3.0-0 <0.5.0-0`, the cordis peer is `~4.2.0 || ~4.3.0`, and devDependencies type-check against DSH 0.4.0-rc.1 and cordis 4.3.0.

### Fixed

- Multi-line text inserted into the composer after typing with an input method keeps every line. Such text (Android long-press Paste, keyboard clipboard chips) arrives as `beforeinput` `insertText`, and the host editor kept only the first line; it is now handed to the host's own paste path. Ported from `mexiaosqwq/dsh-web-mobile`.
- The system back key closes the top open layer (menu, dialog, drawer, plugin detail page, panel), one per press. With the drawer or Settings open it used to leave the app, and from a plugin detail page it left the whole panel.
- Escape closes Settings and other host dialogs again. Since 2.0.1 the plugin withheld the key from every dialog; it now does so only for a dialog the host's own modal stack does not know.

## [2.0.1] - 2026-12-20

### Fixed

- Escape no longer closes the mobile drawer while a foreground dialog owns it. DSH 0.3.0-rc.4 renders the ContextMeter panel through `DocumentPortal` as `role="dialog"` without `aria-modal`; the blocking-modal query now includes that shape, calls `preventDefault()` so the host modal layer stands down, and checks for the dialog before handing Escape to the drawer host. Ported from `dsh-web-mobile` v3.4.1.

## [2.0.0] - 2026-12-18

### Breaking

- Support only DSH 0.3.x: every `@deepseek-ai/dsh-*` peer and `engines.dsh` are `>=0.3.0-0 <0.4.0-0`, the `@deepseek-ai/cordis` peer is `~4.2.0`, and `engines.node` is `^24.22.3 || >=26.13.1`. DevDependencies type-check against 0.3.0-rc.4 and cordis 4.2.1. DSH 0.1.x and 0.2.x are no longer supported.

### Removed

- The dead AionUI compatibility layer: `src/client/effects/aionui-compat.ts`, `src/client/effects/preview-fullscreen.ts`, their `data-aionui-*` / `data-mobile-preview-full` markers, CSS and locale keys, and the two `aionui-*` contracts.
- The dead response-compression patch (`src/compress.ts`) and its tests. DSH 0.3's `dsh-web-app` ships gzip compression itself, so the patch never installed.
- The dead wallpaper and git-graph adaptation: `body[data-dsh-bg]` drawer fills, `src/client/effects/git-chip-reparent.ts` and its CSS, and the `wallpaper-attr` / `gitgraph-chip` contracts.

### Fixed

- The session header no longer shows the agent-preset label on phones. Its mobile rules compressed the read-only name to an 18px icon, where it read as a stray subagent glyph beside the title. The label stays visible on desktop, where its text is legible, and preset selection is unchanged (the host picks a preset on the new-session screen).

## [1.13.3] - 2026-11-29

### Changed

- The drawer's dimming layer, its dismiss tap, Escape while the drawer is open, and the status-bar metadata are the host's now. Nine compensations that stopped doing anything on 0.2.3-alpha.3 are gone: the jobs chip compaction (the host moved that control into the session panel), the lineage badge and its 216-line touch shim (the host renamed the trigger and fixed the hover and click behaviour at the source), the composer clearance marker (its header selector was inverted, so the marker never landed), the plugin's own backdrop and its fade (the host mask at z 70 already dimmed and took the tap), the drawer tap-close paths (they resolved the drawer as the frame's first child, which is the host mask), the duplicate theme-color and viewport writers (three conflicting tags were in the head), the installed-plugins `irow` inline styles (no such class exists any more), `viewport.ts` and `drawer-navigation.ts`. Each reason is recorded in `tests/host-covered-features.test.ts`; a feature comes back with a host reading, not a selector.
- `settings-toolbar-reparent` moves the Settings header into the `<nav>` instead of into the nav's title row, which is what a `[class*="_nav"]` fragment matched first.
- `zh` is an alias of the `en` dictionary instead of a second copy of the same strings.
- The manifest no longer declares `@deepseek-ai/dsh-session-log-export`, whose last consumer was removed earlier.

### Fixed

- The drawer follow rebinds to the live column when the host swaps the sidebar subtree, instead of painting a detached node and leaving the drawer at rest mid-stroke.
- `pnpm probe:swipe` asserts that the drawer moves past its resting position instead of testing a sign, which the closed drawer also satisfies, and retries a stroke that never armed. It reported a failing follow on a healthy build and passed on a frozen one.
- The swipe stroke publishes per-stroke counters (`globalThis.__dshMaestroSwipe`: armed, applied, released) so a probe can tell a stroke that never engaged from a follow that painted nothing.

### Removed

- `pnpm probe:jobs-chip`, `pnpm probe:lineage-chip` and `pnpm probe:backdrop-fade`, with the features they gated.

## [1.13.2] - 2026-11-29

### Changed

- The `react` client peer is `^19.3.1` instead of `^18.2.0`. DSH 0.2.3-alpha.3 runs the Web client on React 19.3 and no longer supports React 18, and the plugin exists only inside that client. Shipped as a patch, matching the 2026-10-07 peer floor raise (1.7.1), and the peer stays optional.
- Client slot imports, the `LocaleNamespaceMap` augmentation and the `tsconfig.client.json` path alias name `@deepseek-ai/dsh-client-ui-slots/client`. alpha.3 turned the package root into an empty Host entry and removed its types path, which made `PropsRuntime<'shell.overlay'>` resolve to `never` and broke `pnpm verify`.
- The thirteen `dsh-client`/`dsh-api` devDependencies, `HOST_RELEASE_UNDER_TEST` and `CORDIS_RELEASE_UNDER_TEST` follow the runtime: `0.2.3-alpha.3` and cordis `4.2.0-alpha.2`.
- `tests/react-platform.test.ts` pins the peer and the type packages to major 19.

### Fixed

- `pnpm contracts:cdp` can open a session again. On alpha.3 the hero screen hides the session header that carries the plugin's drawer toggle, and the FAB only paints while a panel is open, so the scan found no open control, left 36 session-gated contracts at SKIP and reported one non-lazy contract as MISS although the control exists. The drive no longer requires an opener and clicks the session row directly. Measured: `hit=24 skip=36 miss=1`, exit 1 before; `hit=27 skip=34 miss=0`, exit 0 after.


## [1.13.1] - 2026-11-26

### Changed

- The plugin card icon is a transparent 36x36 glyph in the same treatment as the other installed plugins, instead of a 256x256 blue tile that collapsed to a filled square at row size.
- The plugin card title is sentence case (`Maestro mobile`), as the DSH display checklist asks.
- The package description reads with a colon instead of an em dash.

## [1.13.0] - 2026-11-21

### Added

- The compact subagent-lineage badge shows activity again. While a subagent runs,
  upstream's animated spinner (`svg[data-state="ongoing"]`, a track circle plus a
  dashed arc) takes the badge's single glyph slot and the users icon steps aside;
  when the last subagent settles the spinner leaves the DOM and the icon returns.
  Both rules key on upstream's own `data-state` marker, never on the class
  fragment an earlier change hid, which had left the badge with no running cue at
  all.
- Gates that assert paint rather than source text: `probe:lineage-chip` now
  requires exactly one glyph painted inside the trigger at 390px and at 800px
  with a coarse pointer (the band where upstream hides its own icon outside a
  460px container), checks the running hand-off, and keeps the ink-contrast row;
  the new `probe:header-menu` asserts the header menu trigger, its entries and
  the session title lane.

### Changed

- The header ⋯ menu is deliberately reachable. It was hidden while it carried the
  single "Download session log" entry that the drawer footer already offers.
  0.2.2 ships four entries and three have no other mobile path (Copy Session as
  Markdown, Open in, Feedback), and the old selector had already stopped matching
  after upstream renamed the trigger class from the `moreButton` fragment to
  `headerMenuButton`. A test now fails on any rule that hides the control or an
  ancestor of it.
- The emptied-utilities-cluster rule can no longer own the ⋯ trigger
  (`:not(:has([data-context-menu-trigger]))`), so a host that ships the Files
  split group cannot take the menu with it.

### Fixed

- The compact lineage badge lost its users glyph on 0.2.2: the collapse rule hid
  every direct span of the trigger, and 0.2.2 had moved the glyph into
  `span.activitySlot`. It now hides only the sentence, by upstream's
  `data-subagent-count` marker, and keeps the glyph (measured 15x15 inside the
  28px circle at 12.11:1 contrast in dark).
- Two lineage assertions could pass while the regression they name came back: an
  unreachable blanket-span guard, and a sibling test matching comment prose. Both
  now run against comment-stripped CSS, and both were A/B checked by
  re-introducing the fault.

## [1.12.1] - 2026-11-20

### Fixed

- The subagent lineage chip lost its compact badge, its `data-lineage-root` scope
  marker and its whole touch shim on DSH 0.2.2. Both selectors that find it
  required `aria-haspopup="tree"`, and 0.2.2 declares that trigger as
  `aria-haspopup="dialog"`, so they matched nothing while their unit tests (which
  assert the selector text) stayed green. They are re-anchored on the markers the
  host sets for its own consumers, `[data-subagent-action]` for the chip and
  `[data-subagent-panel]` for its portalled catalog, which 0.2.2 also moved
  behind a `_menuBody` layer. Verified live at 390px: the badge is back
  (28x28 with a count), the catalog is 6 rows, and no in-scope hover event
  reaches the document on either channel.
- `pnpm probe:lineage-chip` reported SKIP for a session with six subagents because
  it waited a fixed 2.5 s for a chip that appears when the session projection
  loads, four to six seconds after the row click. It now waits for the condition
  (12 s bound) and prints every row it opened with `[chip]` or `[no chip]`. With
  the pointer family of the swallow list removed it fails on 9 leaked events, so
  the probe pins the fix rather than skipping past it.

## [1.12.0] - 2026-11-20

### Added

- The plugin now shows a card of its own in the host's plugin manager instead of
  the bare package name and the default artwork. `package.json` declares
  `icon: assets/icon.svg`, and `locale/en.json` carries `meta.title` /
  `meta.description`; the host resolves both through the `./locale/*.json`
  export before it runs any plugin code, so `assets` and `locale` are in `files`
  too. `tests/plugin-meta.test.ts` pins the reader's own rules (relative path
  inside the package, SVG/PNG/JPEG/WebP, 256 KiB cap, language-id filenames).
  Ported from `mexiaosqwq/dsh-web-mobile` v3.3.5 (#279).

- A syntax error in a probe script is now a test failure instead of a surprise
  on the next manual run. `tests/probes-syntax.test.ts` parses every
  `scripts/**/*.mjs` in one child process (`vm.SourceTextModule`, about 30 ms)
  and self-checks the parser against a known-bad source, so the gate cannot go
  green forever. Idea from `mexiaosqwq/dsh-web-mobile` v3.3.5 (#282), where an
  unparsable probe had shipped unnoticed for weeks.

- The lineage chip probe now scans the drawer's rows (bounded) instead of only
  the first one, and reports which rows it opened and whether each one rendered a
  chip. A session carries a lineage chip only if it has subagent children, so the
  old single-row version skipped in the common case and its SKIP said nothing
  about what it had looked at.

### Fixed

- The lineage chip's card closed itself ~120 ms after a tap on the current host.
  DSH 0.2.2 feeds that component's open/close timers from the POINTER channel
  (`onPointerLeave` on the lineage root, `scheduleHoverClose`, gated only by a
  `pinnedRef` that the keyboard path this plugin drives never sets), and the
  synthetic-hover swallow only listed the mouse family, so the tap's own
  `pointerout`/`pointerleave` reached the timer the swallow exists to starve. The
  swallow now covers both channels; `tests/lineage-chip-touch-swallow.test.ts`
  drives the real installer against a document stub, and the CDP probe records
  the same six types. Ported from `mexiaosqwq/dsh-web-mobile` v3.3.5 (#283).

- The drawer no longer pops out mid-scroll. The OPEN follow armed at the first
  move sample past 8 px, and the axis lock behind it only demanded
  `|dx| > |dy|` for that one sample, so a vertical scroll flick whose first
  pixels drifted sideways mounted the drawer under the thumb. Arming now also
  requires 1.2x horizontal dominance over the stroke's vertical travel; a real
  swipe keeps the vertical travel near zero, so the arm point and the
  no-dead-zone behaviour are unchanged. Ported from `mexiaosqwq/dsh-web-mobile`
  v3.3.6 (#297/#298).

## [1.11.0] - 2026-11-06

### Changed

- `react` is now an OPTIONAL peer (`peerDependenciesMeta`). It stays a declared
  peer, because that is the runtime contract the host satisfies for the browser,
  but a host that validates peers against `node_modules` no longer reports the
  plugin as missing a dependency and disables it before it mounts. Ported from
  `mexiaosqwq/dsh-web-mobile` v3.3.1 (#271); pinned by the peer-contract test.
- `PanelExit.supported` is gone from the panel-exit face. The flag was exported
  with no reader anywhere in the repo or its tests; the host-capability check it
  represents still runs inside the reconciler task's `ensure()`. Ported from
  `mexiaosqwq/dsh-web-mobile` v3.3.1 (dead-code pass).

### Fixed

- Drawer swipe on the phone opened the sidebar and closed it again in the same
  stroke. DSH 0.2.2 marks the shell's own open drawer
  `role="dialog" aria-modal="true" data-shortcut-modal="sidebar"`, so the swipe
  layer's bare `[aria-modal="true"]` modal guard answered "a modal is up" for
  the drawer itself: the open follow armed at the 8px axis lock, the arm flipped
  the drawer open, the very next `pointermove` aborted the stroke and
  `abortStroke` animated the drawer straight back into its slot (measured on
  0.2.2-rc.1 at 390x844, abort 16ms after the arm). Blocking-modal queries now
  go through `src/client/effects/modal-scope.ts`, which excludes the drawer's
  own dialog while a real dialog portaled into the drawer is still detected.
- The drawer element is resolved through `src/client/effects/drawer-dom.ts`
  instead of the frame's first element child: AppFrame renders its own
  `div[data-sidebar-mask]` dimming layer first in drawer mode, so the open
  follow pinned and translated that empty div while the real drawer jumped to
  its resting position, and the close direction measured its `-110%` slot
  against the mask's 390px width instead of the drawer's 280px.
- A `pointercancel` mid-stroke no longer reverts an armed open follow: the
  event carries no coordinates (measured: `clientX`/`clientY` are 0), so the
  verdict is computed from the last observed sample with the same classifier a
  release uses. A swipe that already travelled past the open threshold now
  stays open instead of closing itself; a twitch still springs back.
- `pnpm probe:swipe` gained the scenarios that pin all three
  (`swipe.open-follow-targets-drawer`, `swipe.cancel-keeps-open`,
  `swipe.cancel-twitch-reverts`) plus a post-hydration settle before its first
  stroke, because the first touch on a fresh page is claimed by the browser and
  by the host's own layout effects.

## [1.10.1] - 2026-11-06

### Fixed

- Ask card: the phone-tier sticky footer pinned to the card's content box
  bottom while the scrollport clips at the padding edge, so the host card's
  10px padding-bottom sat below the pinned band and showed question text
  scrolling under it mid-scroll (measured at 360x792: footerBottom 760 vs
  cardBottom 770, elementFromPoint below the band returned the card's own
  scrolling text; owner screenshot showed text under the Skip/Submit band).
  The phone tier now zeroes the card padding-bottom, so the pinned footer is
  flush with the card's bottom edge; the live mid-scroll read after the fix
  shows footer.Bottom 770 == card.Bottom 770 and the probe point below the
  band hits the frame instead of the card text (#95).

## [1.10.0] - 2026-11-06

### Changed

- Ask card (ask_user_question) phone layout rebuilt on the upstream
  `mexiaosqwq/dsh-web-mobile` v3.2.3/v3.3.0 rounds plus this day's live audit
  (pending card measured at 390x844 over dsh 0.2.2-rc.1) (#93):
  - the card is the single scroll port; the 23vh/155px internal title cap
    opened a second scroll area under the card's and split the text mid-line
    on every scroll.
  - the footer pins itself to the card bottom (sticky), so Submit and Skip
    stay reachable when the question and the options spend the height budget.
  - 44px touch targets and the absolute action column are phone-tier
    (<=767px coarse); 768px to 1023px touch keeps the host inline row at the
    32px floor.
  - the eyebrow reserve is 120px: the measured 56px reserve let eyebrow text
    paint through all three 44px hit boxes.
  - the card rules exclude `_cardMinimized` (present in the 0.2.2 bundle) and
    the frame pad write uses the compound `[data-question-key][class*=_frame]`
    selector, because the frame itself owns the marker.
  - the question type is 15px/23px to match the host mobile body measure, and
    the injected expand button carries no default button chrome.
- Hero FAB removed: the open-drawer face duplicated the host rail opener on
  the start screen; the button survives only as the panel-page way back to the
  conversation, where no session header renders (#93).

### Fixed

- Settings sheet: the "Open configuration file" action repeats the content
  column's 16px inset and its row carries no auto margin, so the button's
  right edge lands inside the 16px column like the rows below (#93).
- Settings sheet: the header inset must not reach the plugin group rows'
  `headerEnd` cells, whose hash family contains the `_header` substring and
  was styled by the first cut, shifting the Session plugins switcher row
  (#93). Every `_header`-family rule in the sheet now carries the
  `:not([class*="headerEnd"])` guard; the alignment contract test pins it and
  a live CDP read confirmed the chip cell restored to the host 0px.

## [1.9.0] - 2026-11-04

### Changed

- Ported the transferable parts of `mexiaosqwq/dsh-web-mobile` v3.2.3 (#258,
  #260), re-expressed for this plugin's own layout:
  - the composer yields its stats row only in landscape; in portrait the seat
    has room for both rows, and hiding the secondary one only shortened the
    composer by a row.
  - `session-focus-guard` connects its whole-tree observer only inside the
    ≤800ms guard window. It used to stay connected for the plugin's lifetime
    and its body returned early, so every streaming mutation batch still paid
    a callback.
  - the ask-card lookup resolves the composer seat once, caches the card and
    queries inside the seat, instead of walking the whole document on every
    mutation batch (the task is unscoped, so that walk ran per batch).
  - the client bundle ships stylesheets without their design-record comments:
    `lib/client.js` 480,391 → 420,718 bytes.

### Fixed

- Session content on DSH 0.2.2-alpha.3: the host layout sheet now pins the
  shell columns to explicit tracks (`grid-area` 1/1, 1/2, 1/3) instead of
  letting them auto-place, so the frame override's `minmax(0, 1fr) 0 0`
  template sent the conversation into the zero-width second track. Measured
  at 390x844: the center column was 0x844 at x=390 and the phone showed a
  blank screen under a correct session title. The center column is now pinned
  to track 1; `tests/frame-grid-placement.test.ts` guards both the template
  and the placement.
- Drawer opener: 0.2.2-alpha.3 moved the host's own opener into the drawer
  corner (`[data-sidebar-drawer] .leadingSeat` at 12,11) and it paints above
  the header, so the plugin's toggle at 16,11 was present, sized and
  unreachable. The toggle is now hidden whenever the host mounts a
  leading-seat opener; it stays for hosts that render none.
- Drawer column: the same release prepends a drawerMask element to the frame,
  so every `[data-mobile-nav="frame"] > :first-child` drawer rule was styling
  the mask instead of the sidebar (measured: mask 0x844 at z-index 150 with the
  drawer fill, sidebar column left at the host's own -100% translate). Those
  rules now address `[class*="_sidebarCol"]` directly.
- `.gitignore` anchored the build-output rule to the repo root (`/lib/` instead
  of `lib/`). The bare pattern also matched nested directories, so a build-time
  module placed in `scripts/lib/` was never committed while `git status` looked
  clean; only the sandboxed CI rehearse clone failed. A test now pins the
  anchor.

## [1.8.1] - 2026-10-28

### Fixed

- Session-header drawer toggle: 0.2.2's masked `titleCluster` made the
  absolutely positioned control untappable (present, sized, never hit). The
  phone branch now turns that mask off and the toggle keeps its composer-gutter
  place at x=16.
- Session-delete route: it registered an exact `/api` path on `webServer`, and
  the launch-token fence is a `/api` prefix route an exact route shadows, so the
  handler ran unauthenticated. It now calls `connection.requestRejection()` and
  fails closed with 503 when the host publishes no such service.
- Settings sheet: one content column instead of five left edges; the tab strip
  fades only a cut edge; the panel is a column instead of the host's grid (the
  drag handle had been auto-placed into the 36px header cell); a row's switcher
  no longer overflows the column; the panel honours its own height cap.
- Response compression now installs only when the host does not compress: 0.2.2
  ships compression@1.8.2 and the deployed profile enables it, so the
  process-wide patch was dead weight.
- The contract scan hit-tests interactive controls and drives a real session
  first (`hit=15 skip=33` -> `hit=26 skip=25` on the same page).

### Changed

- Peer ranges accept the running DSH prerelease (`>=0.2.2-0 <0.3.0-0`,
  cordis `~4.0.6-alpha.1`); devDependencies pin the same release so `pnpm verify`
  type-checks against the host the plugin runs on.
- Removed the inert `dsh.client.inject` entry (`dsh-client-ui-primitives` is a
  platform seed, not a boot row).

## [1.8.0] - 2026-10-26

### Added

- **Composer clearance for the landscape keyboard band** — while the frame
  carries `data-mobile-nav-composer-tight`, the sticky seat outranks the
  opaque session header (`z-index: 31`) and the stats row yields its height
  to the editing row, so rotating to landscape with the keyboard up no
  longer hides the input row. Pure geometry plus hysteresis, fail-open,
  complements the iOS-only keyboard lift. Ported from `dsh-web-mobile`
  v3.2.2 (#246).
- **Manual ask-card fullscreen with answer scroll-back** — an expand button
  in the card header grows the card to the measured header-to-composer
  band (only when that band beats the host `min(60vh, 520px)` cap), and the
  focused answer field is scrolled back into the body intersect visual
  viewport, so typing stays visible with the keyboard up. Manual toggle
  only, fail-open to the host default. Ported from `dsh-web-mobile`
  v3.2.2 (#246).

### Fixed

- **Drawer menu taps stay inside the drawer** — a `panelRow` button that
  opens a menu (`aria-haspopup`) no longer counts as navigation, so the
  More menu no longer closes the drawer and floats over the session.
  Ported from `dsh-web-mobile` v3.2.2 (#246).
- **Ask-card overflow convergence and 44px touch targets** — the card body
  pins `overflow-x: hidden`, the question title caps at
  `min(23vh, 155px)` with internal scroll, and the header actions widen to
  a 20px gap with 44x44 hit boxes. Ported from `dsh-web-mobile`
  v3.2.2 (#246).

## [1.7.4] - 2026-10-21

### Fixed

- **Large JSON responses no longer block the host event loop** — response
  compression runs off the event loop (`brotliCompress` / `gzip` via the
  libuv thread pool); `end()` returns before headers are written and the
  reply completes from the zlib callback. Callers that flush headers during
  the window win (body replays verbatim), compression errors degrade to
  identity, and the callback never throws (process-wide patch). Fixes the
  first-run notice stuck at saving behind a multi-megabyte response.
  Ported from `dsh-web-mobile` v3.2.1 (#233).
- **The image lightbox keeps a full-viewport hit area on tablet** — the
  tablet dialog cap (`min(100vw - 32px, 720px)` centered) matched the host
  `ImageLightbox` through its `:not(...)` branch (stage last child is the
  close `button > svg`), leaving a dead strip on the right side. A positive
  `div[role="dialog"][aria-modal="true"]:has(> :first-child > img)` override
  restores full-bleed after the cap. Ported from `dsh-web-mobile` v3.2.1
  (#234).

## [1.7.3] - 2026-10-18

### Fixed

- **Chrome for Android no longer pans the whole page when the keyboard opens**
  — the viewport meta gains `interactive-widget=resizes-content`, opting
  into the WebView keyboard model (layout viewport shrinks instead of the
  browser panning the document and scrolling the top bar off-screen).
  Engines that do not recognise the field (iOS Safari, Firefox Android)
  ignore it. Consequence folded in: a shrinking layout viewport collapses
  the classic `innerHeight - visualViewport.height` keyboard inset to ~0,
  so both keyboard readers now compare against the shared resting baseline
  (`restingViewportHeight`, one home in `core/composer-dom.ts`) — otherwise
  the tap-time blur fires while the keyboard is up and the composer jumps.
  Ported from `dsh-web-mobile` v3.2.0 (#226).
- **The stats strip is marked again on hosts that split StatsPills** — the
  slow path hunts in two tiers (`_root` first, then `[data-slot]` inside the
  composer stack) sharing one `isStatsStripCandidate` predicate, so a future
  host reshape fixes one place. Tier 2 is forward-looking for the 0.2.1
  split shape (unverifiable live: the installed host is 0.2.0-rc.2, where
  tier 1 short-circuits) — confirm on a real 0.2.1 host before relying on
  it. Ported from `dsh-web-mobile` v3.2.0 (#216).
- **The drawer keeps an opaque fill under wallpaper plugins** — gated on
  `body[data-dsh-bg]`, light `#ffffff` (this file's own bg-base fallback)
  and dark `#151517` (upstream's bg-base fallback for the same token); the
  no-wallpaper path keeps resolving the theme token. Appearance under a real
  wallpaper install still needs on-device re-check. Ported from
  `dsh-web-mobile` v3.2.0 (#229).
- **Edge-zone touches no longer lose their native scroll on iOS** — the
  swipe `touchmove` prevent is gated on the horizontal axis lock
  (`shouldPreventTouchMove`); pre-lock touches scroll natively
  (`touch-action: pan-y` already covers the horizontal race). Ported from
  `dsh-web-mobile` v3.2.0 (#223).

### Audited, no change

- **Header chips need no 0.2.1-split fix**: the lineage trigger is already a
  shape anchor (`_trigger[aria-haspopup][aria-expanded]`, not `_root`) and
  the hover scope already a marker + role (`data-lineage-root`,
  `role="tree"`); the jobs chip is already role/slot-identified. The
  `_titleRow` 36px reserve sits on a non-scroll flex row for an out-of-flow
  toggle, so `padding-right` is correct there (the #217 margin lesson applies
  to scroll containers only).

## [1.7.2] - 2026-10-17

### Fixed

- **Settings sheet probe follows the Account menu** — since DSH 0.2.1
  (account login) Settings no longer lives in the drawer: the drawer holds
  Plugins / Automation tasks / the Account menu, and Settings is a menuitem
  inside it. The probe clicked a drawer Settings entry that no longer exists
  and aborted at `sheet.open`; it now drives Account menu → Settings, with
  all geometry assertions unchanged. Shipped code needed no change (sheet
  bottom-anchoring, horizontal nav pills, close hit-test, drawer footer slot
  and toolbar reparent all verified live on 0.2.1-rc.2).

### Fixed

- **In-place TPS text rewrites wake the stats task again** — the shared
  full-tree observer never opened `characterData`, so frames where React
  rewrites the TPS text node without rebuilding it woke no task and the
  readout sat stale. The observer now delivers those records through an
  explicit `characterData` dirty key (`mutationDirtyKey` in the DOM-free
  core, fail-open to the tree sentinel), and the stats task declares that
  key next to `'*'`. Ported from `dsh-web-mobile` v3.1.0 (C08).
- **A throwing host `selectPanel` no longer wedges the panel exit** — the
  call runs after the exit state flips but before the fallback timer arms,
  so a host error left the exit stuck with no safety net. The fallback now
  installs in a `finally` while the error still propagates. Ported from
  `dsh-web-mobile` v3.1.0.

### Changed

- **DSH peer floor raised to `0.2.0-rc.2`** (`>=0.2.0-rc.2 <0.3.0-0` on every
  `@deepseek-ai/dsh-*` peer, owner decision 2026-10-07). Hosts older than
  0.2.0-rc.2 are no longer supported. Measured: all 13 peers publish
  0.2.0-rc.2, which pnpm resolves under default prerelease semantics and the
  DSH gate accepts with `includePrerelease`.

### Removed

- **Pre-0.2.0-rc.2 host compat in the session-delete row resolution**: the
  `displayTitle` legacy label match and the tolerance for a missing
  `session.untitled` dictionary key. `untitledLabel` is now a required input.

- **Pre-0.2.0-rc.2 host compat in session deletion**: the refusal of a live
  session on a host without an agent disposal face (every supported host's
  `Agent` has `cancel` and `whenIdle`) and the flat `persistence.list()` entry
  shape (supported hosts return snapshots carrying `.header`). A live session
  that does not converge to idle is still refused with `409 session-busy`.

- **Pre-0.2.0-rc.2 host compat in the client**: the rc-era and Regular host
  icon candidates (the host exports the Medium weight), the dropped
  `SessionListState.current` and `sessions.clear` members, and the manager
  snapshot `items` read in session row resolution.

- **Legacy `?mobile-nav-debug=1` diagnostics alias**, only
  `?dsh-maestro-mobile-debug=1` shows the floating debug bar now.

## [1.7.1] - 2026-10-07

### Fixed

- **Deleting a session no longer reports failure when it succeeded** — the
  host moves the session to trash then aborts the reply, so the browser
  fetch rejects with `Failed to fetch` for a delete that landed. The
  session list is now the judge: on a rejected request the list is
  re-read bounded (4 attempts x 350ms) and only an id that survives every
  attempt shows the error row.
- **Opening the model / reasoning-level menu no longer raises the soft
  keyboard** — the host drills into the model pane and focuses its search
  field from a passive effect. The field's focus method is shadowed, armed
  on capture-phase `pointerdown` strictly before the effect can run; a real
  tap on the field still focuses natively. No hashed-class fallback, per
  the hash-prefix ban.
- **The iOS composer stays above the form-assistant bar while typing** —
  the host selection-scroll helper mixes layout coordinates with the visual
  caret rect once the iOS keyboard forces a nonzero window scroll, dropping
  the seat behind the assistant bar on every keystroke. The seat is lifted
  from screen-space quantities only (seat bottom vs `visualViewport`
  height), fail-open on pinch or scroll-channel drift. The active path
  needs a real iPhone; headless cannot verify it.
- **Dragging a selection handle across the header no longer jumps the
  viewport to the top of the session** — while a conversation selection
  exists the header seat exits hit-testing (`pointer-events` only, no
  layout change), so the drag stays in message text. Complements the
  `data-mobile-nav-dragging` drawer-yield mark on a different axis.

## [1.7.0] - 2026-10-04

### Added

- **Opening or switching to a session no longer raises the soft keyboard**:
  the host's `InputBar` focuses the Lexical editor from a React effect keyed on
  `sessionId` (`InputBar.tsx:178-182`), so every switch handed the WebView a DOM
  focus and both iOS and Android put the IME over half the screen. A new
  `session-focus-guard` effect arms an 800 ms window on a real current-session
  change and suppresses that focus in two layers, because one is not enough: an
  own-property shadow over the editor's `focus()`, plus a **synchronous**
  `focusin`-capture blur. The blur must be synchronous because a remount's host
  focus runs in the commit's synchronous layout-effect phase, before any
  `MutationObserver` microtask, so the freshly mounted editor is focused while
  it still carries no shadow; a deferred blur does not help either, since the
  IME has already begun by the next macrotask. The window arms only on a real
  switch (`retainedBy.mainView > 0`, the same rule `session-menu.ts:73` uses,
  because `0.1.6-alpha.2` dropped `SessionListState.current`), so list churn
  cannot flash the guard, and a `pointerdown` on the editor closes the window
  early so a user's own tap always opens the keyboard. The guard owns its own
  `data-mobile-nav-session-guard` marker and deliberately does not touch
  `data-mobile-nav-focus-shadow`, which `composer-plus-toggle.ts` owns on
  `documentElement` and `composer-focus-release.ts:269` reads. Added
  `pnpm probe:session-focus`, an INFO probe that reports the DOM half of the
  guard against a live host and exits 0 unconditionally. Gated on a device: the
  soft-keyboard behaviour cannot be settled headless.

### Fixed

- **`createFocusShadow` is now reference counted per element.** The composer's
  `+` menu shadow and the new session guard can hold the same editor at once, and
  they were independent instances: whichever restored first ran
  `delete element.focus` and unblocked native `focus()` for the other, so the
  surviving guard still reported `armed` while the keyboard rose inside the
  window it believed it owned. Holds now live in a `WeakMap<FocusableLike, number>`
  and only the last holder deletes the override, which protects every existing
  caller; a repeated `restore()` stays a no-op, so a stranded hold can never
  block focus forever.

## [1.6.2] - 2026-09-25

### Fixed

- **The session-row Delete item is back on 0.1.7 hosts** — the host composes
  the row menu from a slot list and 0.1.7 prepended "Pin session", so the menu
  holds four items and the old `labels.length === 3` signature stopped matching:
  Delete disappeared with no error anywhere. The gate is now an inclusive label
  signature (rename + fork + archive present, the unarchive twin rejected, extra
  items allowed), read from the live host locale so wording changes stay
  harmless. Verified live on 0.1.7-rc.2: five items with Delete injected;
  `pnpm probe:session-delete` 7/1/0 (the skip is the destructive step, which
  needs an explicit session id).
- **The Settings sheet is a bottom sheet again** — the overlay guard was written
  as `:has()` nested inside `:has()`, which is an invalid selector: Chrome
  throws and drops the whole rule from the CSSOM with no error, so the four
  overlay rules never applied a single declaration and the sheet rendered as a
  floating centred card (equal 56.5px gaps on an 844px viewport) since
  2026-08-30, while every source-text assertion kept passing. Flattened to
  `overlay:has(navList)`; measured after: 4 overlay rules in the CSSOM,
  `align-items: flex-end` landed, panel bottom flush with the viewport. Guards:
  `tests/css-selector-validity.test.ts` fails the build on the nested shape and
  `pnpm probe:settings-sheet` asserts the CSSOM rule count plus the
  bottom-anchored geometry (8/8) — a text regex cannot see a rule the browser
  rejected.
- **An oversized delete body is answered, not cut off** — the route destroyed
  the socket at the overflow point, racing the error response so the client saw
  an empty reply instead of the reason. The reader drains to the natural end
  and the route answers 413 `payload-too-large`; the cap stays at 64 KiB.
  Verified live after the host restart: a 70 KB body returns the 413 JSON.
- **`end(callback)` no longer writes the callback's source into the response**
  — the deferred-response replay forwarded the `end()` tail blindly: a function
  argument was buffered as body text (and the callback never fired), an
  encoding token was written as a second body chunk, and a buffered `write()`'s
  callback was dropped. Arguments are now classified (function = callback,
  encoding = consumed by the buffering, buffered write callbacks replay once,
  in order, right after the real `end()`).
  `tests/compress-response.test.ts` drives a real HTTP server through the patch
  and fails all three behaviours against the pre-fix code.

### Added

- **Deleted session logs are recoverable for 24 hours** — the directory moves
  into `<root>/.sessions-trash/` with every canonical payload renamed to
  `<name>.trash` plus a best-effort `manifest.json`, instead of `rm -rf`. The
  rename precedes the move because the host scans every directory under the
  storage root as a project directory, trash included, and a canonical payload
  name there breaks the whole session list; entries older than 24h are purged
  inline on a later deletion, never on a timer. A stash failure after a live
  teardown answers `cleanup-failed` with `deletedLiveSession: true` and still
  settles the workspace accounting, so the caller is never told a session is
  intact when it is already gone — and the client refreshes the list on that
  code for the same reason.
- **A reparent-leak probe** — `pnpm probe:reparent-leak` drives a Settings
  open/close cycle and a session switch and asserts no moved host node is
  orphaned and no page exception or `console.error` is raised (5/5 on rc.2).
  That measurement is why the three reparent sites stay: same hazard class as
  upstream's #104/#105, no observable fault here.

## [1.6.1] - 2026-09-24

### Removed

- **Dead modules, and the composer marker got one home** — a reachability +
  reference scan over `src/` (every module reachable from the two entries, every
  export referenced somewhere, `tsc --noUnusedLocals --noUnusedParameters` clean
  on both faces) left four things to delete:
  `components/BottomSheet.tsx` and its `styles/sheet.css.ts` section — the
  component had no importer and its `[data-mobile-sheet]` rules therefore styled
  nothing; the walker that builds the client bundle never inlined it, so only the
  stylesheet section was being shipped. `effects/overlay-backdrop-fab.ts` — the
  legacy manual `frame.appendChild` backdrop/FAB task: nothing installed it, and
  because its `fadeHook` was the only thing that ever set it, the swipe-close
  call `fadeOverlayOut()` had been a silent no-op. `isGestureConsumed` — a
  `gesture-guard.ts` export referenced nowhere, not even by its own tests. The
  `[data-composer-input]` literal now lives once, in `core/composer-dom.ts`,
  together with the `editorElement()` copy both composer effects carried and the
  visual-viewport reader; five modules used to spell the marker out.
  `probe:composer-plus` 17/17, `probe:pointer-gating` 6/6 and
  `probe:multi-width` 33/33 after the deletions, `pnpm test` 223/223.

### Fixed

- **The drawer's dimming layer fades with the slide-out again** — the swipe
  layer's close commit called a fade that had been a silent no-op since the
  `shell.overlay` slot took over the backdrop (its hook's only setter lived in
  the legacy overlay task nothing installed), so the dimming snapped away ~280ms
  after the drawer had already left: the host flips `data-sidebar-collapsed` when
  the animation lands, and React unmounts the layer at that moment. The new
  `effects/backdrop-fade.ts` resolves the layer itself and drives the same two
  inline properties the retired task did — `opacity` and `pointer-events`, both
  `!important` so React's style prop and the layer's entry animation cannot
  outrank them — with the rect flushed between the transition and the target so
  the fade provably starts at opacity 1. Resolving the element instead of taking
  a registered hook is deliberate: that seam is what went stale, and a function
  that finds its own element cannot. No restore is needed, because the layer is
  conditionally rendered per open. Gate: `pnpm probe:backdrop-fade` (4 rows: the
  layer opens opaque, goes mid-fade while the drawer slides — 12 partial frames
  and a final opacity of 0 — lands gone with the drawer closed, and a
  non-animated backdrop tap still closes cleanly). A/B: with the fade call
  disabled the mid-fade row FAILs with the layer at opacity 1 for the whole
  755ms window, which is the reported symptom.
- **The composer "+" stops raising the keyboard on the host's second focus** —
  reported after the release above landed: tapping `+` with the keyboard dismissed
  still brought it up. The focus shadow was lifting too early — the host focuses
  the editor again from the effect that runs when its menu opens, which is after
  this plugin's bubble handler has read the menu as "not open" (mounted, not yet
  laid out). `FOCUS_SHADOW_MIN_MS` (700ms, still bounded by the 1.5s cap) makes
  the window a floor rather than a click-scoped one, and a `focusin` capture-phase
  blur takes back any focus that reaches the editor during the window, because a
  blur in a macrotask is too late (the IME has started). Both come from the
  community plugin `mexiaosqwq/dsh-web-mobile`'s `composer-keyboard-guard.ts`,
  which measured the timing on a real iPhone; their v3.0.2 does not touch this
  path. `probe:composer-plus` gates the window (`shadow-window-outlives-the-click`,
  `shadow-lifts-on-its-own`), and the take-back rule is unit-tested
  (`shouldTakeBackArmedFocus`) because this host leaves the editor unfocusable
  while its menu is open, so a focus-driving probe row would pass either way.
  Refs: mexiaosqwq/dsh-web-mobile v3.0.0/v3.0.1.
- **The composer no longer drops the keyboard while it is being typed in** —
  reported from the phone as "the keyboard hides by itself" after the fix above
  landed. The release trusts the keyboard reading, and that reading was the
  classic `innerHeight - visualViewport.height` inset: on a page that cannot
  scroll (this shell is a full-height flex layout), iOS shrinks the LAYOUT
  viewport with the keyboard too, so both heights move together and the inset
  stays near zero while the keyboard is up. The reading now also compares against
  the tallest `visualViewport.height` seen recently (resetting on rotation) and
  treats either signal saying "up" as up, and a keystroke in the editor
  (`beforeinput` / `input` / `keydown` / `compositionupdate`) keeps the release
  away for 1.5s whatever the viewport says. `probe:composer-plus` gained
  `focus-release-holds-when-both-heights-shrink` (emulating the iOS case: both
  heights shrink by the same amount), A/B-validated against the inset-only
  reading, where it FAILs with the editor losing focus and the release count
  rising while the emulated keyboard is up.
- **The iOS keyboard stops coming back on the first tap of the composer "+"** —
  reported from the phone after the focus shadow landed. The shadow neutralises a
  `focus()` the host calls, and the tap that raises the keyboard focuses nothing
  at all: iOS keeps the composer's contenteditable as the active element once
  the keyboard goes away, and WebKit shows the keyboard for that retained
  editable on the next tap. The plugin now releases the focus while the keyboard
  is hidden — at install, on a 500ms heartbeat, on an editor `focusin`, on a tap,
  on `visualViewport` resize/scroll, and as soon as the "+" shadow lifts — and
  never during the tap (the uncompensated blur that bounced the composer row),
  never while the keyboard is up, never inside the 700ms grace after a finger
  lands on the editor, and never while the visual viewport is unreadable (a
  pinch-zoomed viewport reads as "no keyboard"). The blur's own viewport nudge is
  undone by restoring the scroll on the next frame when it moved by
  `NUDGE_MAX_PX` or less. The invariant is a state, not an event: measured, a
  focus can land on the editor with no `focusin` dispatched at all, which is what
  the heartbeat is for. `probe:composer-plus` runs the battery under an iPhone
  user agent (the release arms on `detectIosWebKit`) and gained three rows for
  it — precondition, release armed, and the release resuming after an editor tap
  — A/B-validated against the release inverted to never install for iOS, where
  they report the retained focus, `releases=null`, and the retained focus
  surviving a "+" tap.
- **The composer probe no longer inherits the typing scene's fake viewport** —
  the scene replaces `window.visualViewport` to emulate a keyboard and only put
  back an own descriptor, which Chrome does not have (the property lives on the
  prototype): the stub outlived the scene, every later row read "keyboard up",
  and the focus rows were silently disarmed. It now deletes the stub when there
  is nothing to restore, and a `composer.focus-release-precondition` row reports
  the keyboard inset it is asserting against. A probe throw also lands as a
  `probe.crashed` FAIL row with a `SUMMARY` instead of a stack, and the
  touch taps use the camelCase `touchEnd` CDP event type (`touchend` is rejected
  with `-32602`, which killed the run mid-battery).

## [1.6.0] - 2026-09-23

### Added

- **Sidebar panels have a way back to the conversation** — a global panel
  (Plugins, Skills, …) replaces the main column and the host ships no exit:
  `PanelRow`'s onClick is a bare `selectPanel(id)`, so re-tapping the selected
  row re-selects it, and a panel page renders no session header — which is
  where the drawer toggle lives. One shared `exit()` now serves three routes:
  the system back key (one history entry armed while a panel owns the main
  column, given back when the panel leaves by another route so it cannot
  swallow the user's next back press), a re-tap of the already-selected panel
  row (`[class*="panelRow"][aria-current="page"]`), and the shell FAB, which
  reads as "back to conversation" there and moves to the top-left corner
  (`data-mobile-nav-fab-mode="exit-panel"`) instead of the hero seat that used
  to float over the panel's own head. The host's panel-selection face is
  capability-probed, so a host generation without `selectPanel` leaves every
  route inert instead of throwing. Refs: mexiaosqwq/dsh-web-mobile v3.0.0/v3.0.1.
- **`pnpm probe:composer-plus`, `pnpm probe:panel-exit` and
  `pnpm probe:multi-width`** — three live gates for the phone interactions
  above: the composer menu across four taps (open/close/open/close), the panel
  FAB back face plus back-key and re-tap exits and their history bookkeeping,
  and the layout tiers (phone 320/360/390/430, tablet 768/1023, desktop 1280)
  including the header icon actually painting an `svg path`. All three were
  A/B-validated against the pre-fix behaviour so they fail on a build that
  lacks the fix. `pnpm test` gains `tests/phone-tier-gating.test.ts`, which
  locks the tier structure (a `min-width: 768px` block must also cap 1023 and
  require a coarse pointer; the tablet overrides must come after the mobile
  gate).

### Fixed

- **A second tap on the composer "+" closes the command menu** — the button's
  `onClick` focuses the editor before toggling the launcher, and that focus
  re-enters `controller.track()`, whose first act is `clearLauncher()`; the
  host's "already open ⇒ dismiss" branch then compares against a null launcher
  and is unreachable, so every tap re-opened the menu (the host's own
  `aria-expanded` stays `false` while it is visibly open). The plugin now
  remembers the menu's state in the click capture phase and, in the bubble
  phase after React's handler, closes it through the host's own Escape path
  when it is still open. The opening tap is never touched.
- **Tapping "+" releases the editor focus while the menu is open** — the
  command menu needs no soft keyboard, but that same focus call re-raises the
  IME on Android and slides the composer row up under the user's second tap
  (measured upstream: visual viewport 754 → 471 about 170ms after the tap, with
  no DOM event reaching the page). A tap on "+" now drops the focus before the
  click fires and repeats the release at 120/320/640ms while the menu is on
  screen, cancelled the moment the user touches the editor.
- **The two probe reds are gone** — `probe:panel-font` now opens a session
  through the drawer (the injected `dsh.sessions.current` is only a hint on this
  host) and waits for the conversation history to render before measuring the
  content font axis: it used to sample while the flow still showed
  `Loading history...`, so the axis row was red against a placeholder. The axis is
  live on 0.1.7-alpha.2 (`15px -> 22px`, floor held). `smoke:cdp` no longer seeds
  `localStorage['dsh.sessions.current']` with the requested session: the restored
  selection and the probe's own navigation opened the same session twice, the app
  released the first reference while the right sidebar awaited it, and the host
  logged `Sidebar Session opening failed: ... is released` — a page error from the
  probe's boot, not the plugin (with an unrestorable id the same drive logs zero).
  The scenario opens a session through the drawer instead, which also exercises
  the real header toggle. Result: `probe:panel-font` 12/12 and `smoke:cdp`
  17 pass / 1 state-skip / 0 fail with `page.errors count=0`.
- **Tapping "+" no longer raises the keyboard on iOS** — the Android half of
  this (blur the editor after the tap) is not enough there: iOS follows DOM
  focus, so once the host's `focusDraftEditor` inside the button's `onClick` has
  run the keyboard is up and a later `blur()` does not take it back (reported on
  iOS after the first fix landed). The editor's programmatic `focus` is now
  neutralised for the length of the interaction (armed on pointerdown and again
  in the click capture phase, which is what covers a click with no pointerdown
  at all), and it is always given back — on the next tap anywhere, as soon as the
  menu leaves the DOM, on a hard 1.5s cap, and on dispose — because an override
  that outlives the interaction is worse than the bug it prevents: the editor
  could never be focused again (the exact bug the community plugin fixed in
  v3.0.1). The blur the Android fix introduced is now conditional — it runs only
  while the keyboard is already hidden (`shouldDropEditorFocus`, read from the
  visual viewport). Blurring an editor whose keyboard is UP starts the hide
  animation, and the keyboard is the composer's floor, so the row slid down under
  the finger on the FIRST tap only (reported from the iPhone after the first iOS
  fix); blurring one whose keyboard is already down is the state the IME re-rises
  from, and there the blur is what keeps the row still. `probe:composer-plus` now
  gates all of it, including a typing-state scene (emulated keyboard) where the
  focus must survive the tap. A second phone report pinned the blur itself as the
  remaining movement: the composer bounced up and back within 10-20ms, which no
  keyboard can do (iOS takes ~250ms to show or hide one) but a programmatic blur
  on iOS can, because it nudges the visual viewport. iOS therefore never blurs —
  the focus shadow is the whole defence there — while Android keeps the blur,
  which is what stops the IME re-rising into a hidden-keyboard editor. The shadow
  is also armed on `touchstart` now (idempotent), because iOS can fire the touch
  before the pointer event.
- **Host icons are resolved by name at runtime** — the host's icon exports are
  generation-specific (`IconXxxOutline16` on the 0.1.0-rc line versus
  `IconXxxOutlineRegular` / `…Medium` on 0.1.7) and the two generations share no
  names, so a static import resolves to `undefined` on the other one and React
  reports "Element type is invalid" for the whole plugin tree. The first
  candidate name the installed host actually exports now wins, and a name
  nothing matches renders nothing rather than crashing.
- **The plugin stylesheet replaces its previous copy** — a plugin re-applied in
  the same JS environment (client hot reload, or a second apply whose dispose
  never ran) stacked a second `<style>` tag with the same rules, and the older
  tag could win on source order inside the cascade: the symptom was "I changed
  the CSS and nothing moved" while the served bundle was correct. The mount now
  removes any tag carrying the plugin's `data-plugin` marker first, keeps the
  fresh tag last in `<head>` for its `!important` overrides, and never
  resurrects a disposed tag from the deferred re-append.

## [1.5.0] - 2026-09-22

### Fixed

- **The hero header corner keeps the right gutter** — on a blank (hero)
  session `hideChrome` removes the title cluster, so the corner seat became
  the title row's `:first-child` and the structural cluster rules restyled
  it: `width: 100%` stretched the absolutely-positioned corner across the
  row and parked the "Open right sidebar" button at the row start (x=50)
  instead of the right gutter. The cluster selectors now exclude the corner
  and the corner shrink-wraps its own 28px button (#49).
- **The session title clears the drawer toggle by one rhythm** — row padding
  (16) plus cluster padding (20) left a 16px hole between the toggle's edge
  and the title, twice the header's 8px rhythm; 12px lands the title just
  past the toggle (#49).
- **The header's Open-in-Files group is gone on mobile** — the
  `ui-open-in-app` split button deep-links into a desktop app, is useless on
  a phone and ate ~50px of session-title room; the whole group hides at
  every mobile width instead of only its chevron below 480px (#49).
- **Trailing header buttons dock one rhythm from the corner toggle** — with
  the utilities cluster emptied, the shrink-only title cluster stranded its
  trailing controls mid-row, 44px from the corner at 402px. The cluster now
  grows to fill the row and the emptied utilities box leaves it outright
  (#49).
- **The drawer button no longer floats over an open panel** — a global panel (Plugins, …) replaces the conversation, so it carries no `[data-phase]` element either. The shell defined `heroPhase` as "no active phase" and mounted the floating drawer button on it, so on a panel page the button rendered at `10,72` with `z-index: 21` and `pointer-events: auto` — covering the panel's own subtitle and swallowing taps aimed at the panel. The overlay now asks a positive question instead (`src/client/effects/panel-presence.ts`): a panel is open when the host marks a panel page (`[data-plugin-panel]`) or a sidebar panel row reports `aria-current="page"`. Keying on the presence of a panel rather than the absence of a conversation is the point — absence is what made the original inference wrong.
- **The drawer no longer stays open over a sidebar panel** — tapping a global-panel row (Plugins, Skills, …) swapped the main column but left the drawer open on top of the panel it had just opened. The host exposes `layout.selectPanel(null)` on the service but no UI affordance ever calls it, so the drawer was the only element with a way out. The drawer tap whitelist now carries the `panelRow` fragment alongside session rows, search results, task board and ssh entries; the selector moved into an exported fragment list so the decision table is unit-testable without a DOM, and it stays narrow on purpose — a tap that opens a menu or mutates in place must still leave the drawer mounted.
- **Message text follows the host content font-size setting** — message prose was pinned at `15px !important`, which made the host typography setting a dead control on every touch device. The host publishes the user's choice as `--dsh-content-font-size` on `<body>` (ui-layout `ThemePresenter.apply`) and derives its own `--dsw-font-markdown-base` from it; the plugin now reads that axis via `max(15px, var(--dsh-content-font-size, 14px))`. The default setting is 14px, so phones render exactly as before, a larger setting now reaches the text, and the 15px floor stays independent of the iOS focus-zoom guarantee the composer field owns. Control geometry (buttons, chips, sheet titles) keeps its fixed sizes — the axis governs prose, not chrome.
- **The iOS 16px field floor holds at every viewport** rather than only on the widths the original rule covered (#41).
- **The session title wins the header row over the lineage badge** — a pinned max-content lineage trigger crushed the switcher to 16px on narrow phones; the separator hides and the trigger ellipsizes while the count stays visible (#43).
- **Overlay option-list taps select on touch devices** (#45).
- **The Files glyph is optically centered in its button** — the arrow ink masses toward the arrowhead and read low-left at phone sizes; a 2px nudge balances it (#48).

### Changed

- **The session header is rebuilt for the DSH 0.1.7 div structure** — 0.1.7 removed the `<header>` element from the session-header seat, so the pre-0.1.7 rules matched nothing and the title/lane geometry collapsed; the block re-anchors on `div.titleRow` and `div.tabs` and the old selectors stay for ≤0.1.6 (#47).
- **DSH 0.1.6-alpha.2 client contracts are supported** (#42).
- **The upstream contract scan understands CSS variables** — `docs/upstream/compat-contracts.json` gains a third contract kind, `variable`, which asserts a custom property resolves to a non-empty value on `<body>` (the live check behind the font-size axis, where a grep for the variable would not prove the setting reaches the text). The sidebar panel row is registered as a `hash` contract, and the open-in-app split group as a `fragment`.
- Declare package license, repository and Node engine range in the manifest (#40); correct the `lib/` build-output claim in the docs (#39).

## [1.4.0] - 2026-09-12

### Added

- **Session deletion on touch devices** — the session-row ⋯ menu gains a "Delete session" item with a confirmation-first dialog (Escape cancels, failures are announced, focus starts on Cancel), backed by a new host route `POST /api/mobile-nav.session.delete` that removes the session's own log directory and refuses anything outside the persistence root. A session still live in the host process is refused with `409 session-busy` rather than deleted under a running agent (#35, #37).
- **Upstream contract scan and regression probes** — `docs/upstream/compat-contracts.json` plus `pnpm contracts:cdp` report every marker and class fragment this plugin depends on (HIT / MISS / SKIP), and `pnpm probe:pointer-gating`, `probe:swipe`, `probe:session-delete` cover the risky behaviours on the live page. `docs/maintenance/pitfalls.md` and `docs/upstream/upgrade-runbook.md` record the traps and the post-upgrade checklist (#36).

### Changed

- **The mobile branch is pointer-gated** — rules and effects now require `(max-width: 1023px) and (pointer: coarse)`, with the exact complement for desktop, so a narrow mouse-driven window (or an OS-scaled display) keeps the stock shell instead of mounting the mobile one (#32).
- **Draggable floating widgets can yield the drawer swipe** through the new `data-mobile-nav-dragging` cooperation mark, with a positional fallback for widgets that ship no mark (#34).

### Fixed

- **Pinch zoom** — a second finger abandons the swipe stroke instead of being ignored, so the browser's pinch is never cancelled (#32).
- **Text selection** — a live selection (document selection or a control's own `selectionStart`/`selectionEnd`) owns the stroke instead of being collapsed by the drawer gesture (#32).
- **Viewport meta** — the plugin re-asserts `viewport-fit=cover` across host rewrites and node replacement, so notch insets cannot silently go stale (#32).
- **iOS focus zoom** — the 16px field floor applies on iOS/iPadOS WebKit only, and the viewport meta no longer carries `maximum-scale`, which used to take pinch away from Android (#32).
- **View overlays** — an open `conversation.view` overlay (trajectory tab, file viewer) keeps the left-edge horizontal pan (#32).
- **Response compression** — header lookups and rewrites are case-insensitive, so a mixed-case `Content-Type`/`Content-Length` no longer skips compression or ships a stale length (#32).
- **Tooltips** — suppression is scoped to the conversation phase and pointer-gated, so other plugins' tooltips survive on a phone (#32).
- **Session-delete dialog** — it is hosted on `<body>` above the shell's drawer layer, centred in the viewport, and the destructive action keeps its danger styling instead of losing it to a descendant selector (#37).

### Removed

- The composer's one-tap attachment button; the `+` trigger in the same tool row already opens the file picker (#31).

## [1.3.4] - 2026-09-11

### Added

- **Background-jobs control** — the session header's job trigger collapses from its labelled sentence (179x28px on a 390px phone, which left the session title 30px) to a 28px circle carrying the count as a badge, and its list docks as a full-width panel under the header instead of rendering below the viewport (#29).

### Fixed

- **Ask card with a long question** — the card no longer paints the question outside its own bounds, and the card now scrolls as one block so the choices and Submit stay reachable; the iOS input-focus zoom guard targets the current answer-field classes again (#28).
- **Mobile chrome** — header, composer row and drawer foot card polish, with the right-sidebar toggle reusing the header corner the redundant flow menu vacated (#27).
- **Composer** — `@` trigger menu taps are exempt from the touch mousedown guard that suppresses the soft keyboard (#20).
- **Sidebar** — targets the DSH-native sidebar, and every rule is a complete no-op at 1024px and above (#24).

### Changed

- `lib/` build output is no longer tracked, and `AGENTS.md`/`CLAUDE.md` are back under version control (#21, #22).
- The test suite covers every file under `tests/` (#25).

## [1.3.2] - 2026-09-04

### Fixed

- **Recovered Connected chip** — lift the recovered Connected confirmation like Connecting/Disconnected in the drawer foot (#15). Upstream renders it as div[role=status] with no data-phase, so the #12 rules missed it and it squeezed beside the Settings trigger.

## [1.3.1] - 2026-09-02

### Fixed

- **Hero preset menu cutoff** — prevent hero preset menu top cutoff on long lists (#13).
- **ConnectionIndicator stretch** — keep ConnectionIndicator out of settings trigger stretch (#12).

### Changed

- Release 1.3.0 included: secondary border for drawer actions, remove footArea gap, rebuild client bundle for 0.1.2-alpha.2, CI pin bump.


## [1.2.0] - 2026-08-31

Ported `mexiaosqwq/dsh-web-mobile` `v2.3.0` sidebar gestures + streaming perf; plus ask-question and stats bar mobile fixes.

### Added

- **Sidebar swipe gestures** (`gesture-guard.ts` + `sidebar-swipe.ts`, B-hybrid follow): `45%` viewport start zone, `8px` axis lock, `60ms` velocity window (`0.45 px/ms`), bidirectional `translateX` follow with early commit (open) and `280ms` late commit (close), `touch-action: pan-y` + `overscroll-behavior-x: none` (suppress Chrome edge history nav), horizontal scroller yield, `prefers-reduced-motion` reduce, synthetic click consume guard (`300ms` window + `pointerdown` clear + `isStrokeLocked` yield).
- **Drawer backdrop fade** (`overlay-backdrop-fab.ts`): fade-out `200ms` handoff so dimming eases with drawer slide, quick close→reopen cancels pending removal.
- **Streaming perf**: `stats-line.ts` anchor fast-path `O(1)` when `[data-mobile-nav="stats"]` still alive, drawer `[role="tree"]` `content-visibility: auto` + `contain-intrinsic-size` for off-screen rows.

### Fixed

- **Overlay interactions** (`phone-chrome.ts`): drawer `click`/`pointerup` now yield to `isStrokeLocked()` / `consumeIfGestured()` — fixes double-toggle and backdrop requiring two taps after a swipe.
- **Ask question Submit cutoff** (`composer.css.ts`): `QuestionComposer` footer wrapped (`pager order1`, `footerActions order2 ml-auto`, `feedback order3 flex 1 1 100%`), `frame`/`card` capped to `100%` with `12px` side padding — fixes cutoff on `390px` phones.
- **Composer status bar scroll** (`composer.css.ts`): `[data-mobile-nav="stats"]` now `flex nowrap + overflow-x auto + -webkit-overflow-scrolling touch` with hidden scrollbar and `12px` gap — long `turns/steps/TPS` scroll horizontally.
- **Stats bar padding balance** (`composer.css.ts`): symmetric `4px 12px 6px` padding — left no longer inherits host `24px` title inset.

### Notes

- Verified: `pnpm verify` clean, `pnpm build` `lib/client.js 27 modules`, `tests 6/6`.

## [1.1.1] - 2026-08-30

### Fixed

- **Drawer footer Bento** (`layout.css.ts` + `base.css.ts`): `footArea` card (`bg-layer-2`, `border-l1`, `r14`, `p10`) with `footerActions` column and `settingsArea` primary ghost (`h42`, `border-l2`, `bg-elevated`, shadow) — balances drawer bottom.
- **Stop generating tooltip on mobile** (`composer.css.ts`): `[role="tooltip"] {display:none}` under `max-width:1023px` — tooltip no longer lingers mid-screen after tap on `InputBar` send on touch devices. Kept `dsh-market` menus (`role menu`) unaffected.
- Noted: Lexical `contenteditable` composer shrink left as upstream DSH bug — plugin keeps no-op there per user preference.

### Notes

- Verified: `pnpm verify` clean, `pnpm build` `lib/client.js 25 modules`, `tests 6/6`.

## [1.1.0] - 2026-08-28

Ported improvements from `mexiaosqwq/dsh-web-mobile` `v2.2.0` (commit `4d2f884`) while keeping `dsh-better-sidebar` support.

### Added

- **Host transparent compression** (`src/compress.ts`): `gzip`/`brotli` for JSON ≥4 KB (`br q6`, 17 MB → ~1 MB), ported from `wzxmt-zhc` fork — large session history loads faster on phones.

### Fixed

- **Notch / safe-area scroll** (`layout.css.ts`): `box-sizing: border-box` on frame — prevents document scroll by `inset` height, composer no longer lifts off bottom, messages no longer under composer.
- **Drawer geometry** (`layout.css.ts`): `width: max-content; max-width: 92vw` — removes forced `width: 100%` stretch that crushed `dshmarket` chips; keeps `settingsArea` + Maestro trigger.
- **Drawer close on mobile** (`phone-chrome.ts`): `aria-selected` signature `MutationObserver` + `500 ms` touch guard + `2 s` timeout — fixes iOS synthesized-click race where tapping a session row closed the drawer but never opened the conversation (`#32`). Keeps right-panel (`dsh-better-sidebar`) handling.
- **Composer right cluster** (`layout.css.ts`): `[pill][meter][send]` welded at right edge (`margin-right: -4px`, trigger `24 px`), markdown images capped at `220 px / 40dvh`.
- **Subagent chip flash** (`subagent-chip-touch.ts`): handles both `ZKlsPq` hover and `h8S2Va` click eras, `1 s` `stopPropagation` click-suppress — fixes panel flashing open then shut on `rc.6` (`PR #33`).
- **AionUI preview** (`aionui-compat.ts`): restore-safe `navigator` spoof (single timer, always restores on dispose).
- **Stats line** (`stats-line.ts`): i18n regex now matches `轮|步` (Chinese).

### Notes

- Verified: `pnpm verify` clean, `pnpm build` `lib/client.js 169 KB`, `tests 6/6`.

## [1.0.0] - 2026-08-25

Initial release of `@ddtcorex/dsh-maestro-mobile`, a client-only DeepSeek Harness plugin
that adapts the Web UI for portrait / mobile viewports below 1024px. At ≥1024px it is a
complete no-op so desktop layout is untouched.

### Added

- **Overlay drawer for the sidebar** below 1024px (~80vw, `transform: none` when open)
  with backdrop, FAB toggle, and Escape handling; tablet 768–1023px uses centered,
  width-constrained sheets.
- **Dialogs → bottom sheets** — Settings, explorer, and preview become mobile-friendly
  sheets with `env(safe-area-inset-*)` notch handling and scroll-safe padding.
- **Status-bar & safe-area fixes** — light/dark `theme-color`, `touch-action: manipulation`
  + `gesturestart` guard against double-tap zoom.
- **Composer & toolbar fixes** — permission capsule, model name, and switch menus use
  fixed-size pinning so they never squeeze or overlap on narrow screens.
- **Client reconciler** — `reconciler-core.ts` (DOM-free task registry, dirty-key routing,
  coalesced rAF flushing, per-task isolation) + `phone-chrome.ts` (`MutationObserver` on
  `document.documentElement` driving `installMobileEffect`).
- **Slot integrations** — `conversation.session.header.actions` (`MobileNavToggle`: drawer
  toggle + Files) and `sidebar.footer.action` (`MobileDrawerFooter`: Files + session-log
  actions), with locale dictionaries and a single `<style data-plugin>` tag.
- **Diagnostics** — `?dsh-maestro-mobile-debug=1` (legacy `?mobile-nav-debug=1`) floating
  bar for viewport / frame / floating-panel / JS-error state; optional CDP probe
  `pnpm smoke:cdp` against `127.0.0.1:3080`.

### Notes

- The package is consumed as a DSH plugin via `cordis.patch.yml` (`id: dsh-maestro-mobile`)
  and is installed with `dsh plugin --profile web add @ddtcorex/dsh-maestro-mobile` or
  `link:` for local development. Live `lib/` is committed so a rebuild is only needed
  after editing `src/`.
- Verified with `pnpm verify` + `pnpm test:core` + `pnpm build` (`test -f lib/index.js`);
  phone ~390px / tablet 768–1023px / desktop ≥1024px geometries checked on live DSH Web.

[1.2.0]: https://github.com/ddtcorex/dsh-maestro-mobile/releases/tag/v1.2.0
[1.1.1]: https://github.com/ddtcorex/dsh-maestro-mobile/releases/tag/v1.1.1
[1.1.0]: https://github.com/ddtcorex/dsh-maestro-mobile/releases/tag/v1.1.0
[1.0.0]: https://github.com/ddtcorex/dsh-maestro-mobile/releases/tag/v1.0.0
