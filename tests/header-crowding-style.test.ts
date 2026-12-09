import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

import { stripCssComments } from '../scripts/strip-css-comments.mjs'

const layout = readFileSync(new URL('../src/client/styles/layout.css.ts', import.meta.url), 'utf8')
// Comments carry the design record and must never satisfy or fail a selector
// assertion (docs/maintenance/pitfalls.md).
const css = stripCssComments(layout)

test('the header More-actions menu stays reachable on mobile', () => {
  // The old rule hid this menu because it held a single entry, "Download
  // session log", which the drawer footer already offers. 0.2.2 grew the menu
  // to four entries and three of them have no other mobile path: "Copy Session
  // as Markdown", "Open in", "Feedback" (measured live on 0.2.2-rc.5 at 390px,
  // 2026-11-21). The rule also died on its own: it matched the class fragment
  // "moreButton" while upstream renamed the trigger to "headerMenuButton", so
  // the button had quietly come back. Hiding it again would remove three
  // actions from the phone, so the decision is recorded here instead: no rule
  // may hide this control, in either generation of the selector.
  assert.doesNotMatch(
    css,
    /\[class\*="moreButton"\][^{]*\{[^}]*display:\s*none/,
    'the dead More-actions hide rule is back',
  )
  assert.doesNotMatch(
    css,
    /headerMenuButton[^{]*\{[^}]*display:\s*none/,
    'the header menu is hidden again; three of its entries are unique on mobile',
  )
  // The rhythm rule that used to exclude the menu by the dead fragment must
  // exclude it by the marker upstream sets on it, or the 28px normalization
  // silently restyles a control nobody meant to touch.
  assert.match(
    css,
    /\[class\*="headerUtilities"\] button:not\(\[data-context-menu-trigger\]\):not\(\[class\*="chevron"\]\)\s*\{[^}]*height: 28px !important;/s,
  )
})

test('the upstream right-sidebar toggle takes over the freed header slot', () => {
  // DSH ships the panel toggle in the header corner
  // (button[data-sidebar-right-expand], "Open right sidebar" ⟷ "Collapse right
  // sidebar") but hides the whole corner below its own breakpoint. Un-hide it
  // in the slot the ⋯ menu vacated, so the mobile header gains a right-hand
  // panel toggle that reuses upstream's own open/collapse state.
  const corner = /\[data-conversation-header-corner\] \{([\s\S]*?)\n  \}/.exec(layout)?.[1]
  assert.ok(corner, 'headerCorner rule is missing from layout.css.ts')
  assert.match(corner, /display: block !important;/)
  assert.match(corner, /right: 8px !important;/)
  // Upstream's `margin-right: -16px` is resolved against `right` for an
  // absolutely-positioned box, which would push the button off the viewport.
  assert.match(corner, /margin-inline: 0 !important;/)

  // It is absolutely positioned, so the title row must reserve its 28px plus
  // the 8px gutter or it lands on the workspace/chevron cluster.
  const titleRow = /\[class\*="_titleRow"\] \{([\s\S]*?)\n  \}/.exec(layout)?.[1]
  assert.ok(titleRow, 'titleRow reservation rule is missing')
  assert.match(titleRow, /padding-right: 36px !important;/)
})

test('the directory drawer toggle stays at the far left', () => {
  // The right-sidebar corner toggle must not displace the drawer opener: they
  // are two different panels and both stay reachable.
  const rule = /\/\* The directory toggle[\s\S]*?\*\/\s*\[data-mobile-nav="toggle"\] \{([\s\S]*?)\n  \}/.exec(layout)?.[1]
  assert.ok(rule, 'toggle rule is missing from layout.css.ts')
  assert.match(rule, /left: 8px !important;/)
  assert.doesNotMatch(rule, /right: 8px !important;/)
})

test('the empty upstream leading box collapses so the title cluster takes the row', () => {
  // 0.1.6 titleRow splits free space between headerLeading (an unfilled
  // leading slot in this deployment) and titleCluster: 113px of dead space
  // at 390px, starving the session title. Collapse it only while the slot
  // has no occupants, so a future upstream entry reappears without change.
  const leading = /\/\* Empty upstream leading box[\s\S]*?\*\/\s*(\[data-mobile-nav="frame"\] \[data-phase\] \[data-slot="conversation\.session\.header"\] > header \[class\*="_headerLeading"\][^{]*)\{([\s\S]*?)\n  \}/.exec(layout)
  assert.ok(leading, 'headerLeading collapse rule is missing from layout.css.ts')
  assert.match(leading[2], /display: none !important;/)
  assert.match(leading[1], /:not\(:has\(\[data-slot="conversation\.session\.header\.leading"\] > \*\)\)/, 'must only collapse while the leading slot is empty')
})

test('the subagent lineage yields to the session title on narrow phones', () => {
  // Measured live at 390px with one running subagent: the pinned
  // max-content lineage root took 81px and crushed the session switcher to
  // 16px (title invisible). On narrow phones the decorative "/" hides and
  // the trigger ellipsizes (count stays visible) while the switcher is
  // allowed to shrink, so the title keeps every remaining pixel.
  const sep = /\[class\*="_crumbs"\] \[class\*="_root"\]:not\(\[class\*="_switcherRoot"\]\):has\(> button\[class\*="_trigger"\]\) > \[class\*="_separator"\]\s*\{([^}]*)\}/.exec(layout)?.[1]
  assert.ok(sep, 'lineage separator rule is missing from layout.css.ts')
  assert.match(sep, /display: none !important;/)
  const trigger = /\[class\*="_crumbs"\] \[class\*="_root"\]:not\(\[class\*="_switcherRoot"\]\):has\(> button\[class\*="_trigger"\]\) > button\[class\*="_trigger"\]:not\(\[data-mobile-nav\]\)\s*\{([^}]*)\}/.exec(layout)?.[1]
  assert.ok(trigger, 'lineage trigger cap rule is missing from layout.css.ts')
  assert.match(trigger, /max-width: 56px !important;/)
  assert.match(trigger, /text-overflow: ellipsis !important;/)
  assert.match(trigger, /min-width: 0 !important;/)
  const switcher = /\[class\*="_crumbs"\] \[class\*="_crumbCurrent"\]\s*\{([^}]*)\}/.exec(layout)?.[1]
  assert.ok(switcher, 'switcher shrink rule is missing from layout.css.ts')
  assert.match(switcher, /min-width: 0 !important;/)
})

test('the hero corner never inherits the title-cluster row rules', () => {
  // New-chat (hero) header: hideChrome removes the title cluster, so the
  // corner seat is the titleRow's :first-child. The structural
  // `> :first-child` row rules below target the title cluster — without a
  // guard they restyle the absolutely-positioned corner instead
  // (width:100% + padding-left stretches it across the row and drops the
  // "Open right sidebar" button at the row start, x=50 instead of the
  // right gutter — mobile report 2026-09-22). The cluster selectors must
  // exclude the corner, and the corner must shrink-wrap its own button.
  assert.match(
    layout,
    /\[data-slot="conversation\.session\.header"\] > div:first-child > :first-child:not\(\[data-conversation-header-corner\]\)\s*\{/s,
    '0.1.7 cluster rule must exclude the header corner',
  )
  assert.match(
    layout,
    /\[data-slot="conversation\.session\.header"\] > div:first-child > :first-child:not\(\[data-conversation-header-corner\]\) > :first-child\s*\{/s,
    '0.1.7 cluster-child rule must exclude the header corner',
  )
  assert.match(
    layout,
    /\[data-slot="conversation\.session\.header"\] > header > :first-child > :first-child:not\(\[data-conversation-header-corner\]\)\s*\{/s,
    'pre-0.1.7 cluster-child rule must exclude the header corner',
  )
  // Belt and braces: even if a future rule targets the corner, it keeps
  // shrink-wrapping its 28px button instead of filling the row.
  const cornerMatches = [...layout.matchAll(/\[data-conversation-header-corner\]\s*\{([^}]*)\}/g)]
  assert.ok(cornerMatches.length >= 2, 'both header generations must carry a corner rule')
  for (const m of cornerMatches) assert.match(m[1], /width: auto !important;/)
})

test('the title clears the drawer toggle by one rhythm, not two', () => {
  // Measured live at 402px: row padding (16) + cluster padding (20) left a
  // 16px hole between the drawer toggle's edge and the title — twice the
  // header's 8px rhythm (mobile report 2026-09-22). The toggle ends at
  // row+20, so 12px lands title content at row+28: past the toggle with
  // exactly one gap, and every saved pixel goes to the title.
  const cluster = /\[data-slot="conversation\.session\.header"\] > div:first-child > :first-child:not\(\[data-conversation-header-corner\]\) \{([\s\S]*?)\n  \}/.exec(layout)?.[1]
  assert.ok(cluster, '0.1.7 titleCluster rule is missing')
  assert.match(cluster, /padding-left: 12px;/)
})

test('the header Open-in-Files group stays off mobile', () => {
  // The ui-open-in-app split button ("Open in Files" + "More ways to open"
  // chevron) deep-links into a desktop app — useless on a phone, and it
  // eats ~50px of title room. Hide the whole group at every mobile width.
  // Fragment-anchored: the hash changes per build and the aria-labels per
  // locale; scoped to the utilities cluster so no other split control is
  // hit. Supersedes the old ≤480px chevron-only rule.
  assert.match(
    layout,
    /\[data-slot="conversation\.session\.header"\][^{]*\[class\*="headerUtilities"\][^{]*\[class\*="_split"\]\s*\{[^}]*display:\s*none\s*!important;/s,
    'open-in-app split group must hide on mobile',
  )
})

test('the emptied utilities cluster yields the row to the actions', () => {
  // Measured live at 402px: with the split group hidden the utilities cluster
  // kept an 8px gap slice that stacked with the row gap and the corner
  // clearance into a 24px hole between the trailing buttons and the corner
  // toggle (mobile report 2026-09-22). A cluster with nothing visible must
  // leave the row outright; the grown title cluster then fills to the
  // reservation and the buttons land one rhythm from the corner.
  //
  // The trigger lives INSIDE this cluster, so the hide must exclude it: a bare
  // cluster hide would take the ⋯ menu and its three mobile-only entries with
  // it, and the class-fragment assertions above would stay green while it did.
  const cluster = /\[class\*="headerUtilities"\]:has\(\[class\*="_split"\]\)([^{]*)\{([^}]*)\}/.exec(css)
  assert.ok(cluster, 'the emptied utilities cluster rule is missing')
  assert.match(cluster[2], /display:\s*none\s*!important;/)
  assert.match(cluster[1], /:not\(:has\(\[data-context-menu-trigger\]\)\)/,
    'the cluster hide must never own the More-actions trigger')

  // No rule may hide one of the trigger's ANCESTORS outright either: the
  // invariant is "the menu stays reachable", not "the two dead fragments are
  // gone". Rules that hide a DESCENDANT (the Files split group) are fine and are
  // skipped; a rule that hides the cluster or the title row itself must exclude
  // the trigger by its marker.
  for (const rule of css.matchAll(/([^{}]+)\{([^}]*display:\s*none\s*!important[^}]*)\}/g)) {
    const selector = rule[1]
    if (!/headerUtilities|_titleRow|_titleCluster/.test(selector)) continue
    if (/_split|moreButton/.test(selector)) continue
    assert.match(selector, /data-context-menu-trigger/,
      `a header ancestor hide does not exclude the More-actions trigger: ${selector.trim()}`)
  }
})

test('0.1.7 header row anchors on the titleRow div, not <header>', () => {
  // 0.1.7 removed the <header> element: seat children are div.titleRow
  // (first) and div.tabs (last). Pre-0.1.7 `> header` rules match nothing,
  // so the row box, cluster flex and ellipsis chain re-anchor here.
  const row = /\[data-slot="conversation\.session\.header"\] > div:first-child \{([\s\S]*?)\n  \}/.exec(layout)?.[1]
  assert.ok(row, '0.1.7 titleRow rule is missing from layout.css.ts')
  assert.match(row, /display: flex !important;/)
  assert.match(row, /padding-right: 30px;/)
  const chain = /\[class\*="_crumbs"\] \{([\s\S]*?)\n  \}/.exec(layout)?.[1]
  assert.ok(chain, '0.1.7 crumbs ellipsis rule is missing')
  assert.match(chain, /min-width: 0;/)
  assert.match(chain, /text-overflow: ellipsis;/)
})

test('0.1.7 unmarked lineage trigger stays one line until the effect marks it', () => {
  // The reconciler collapses the marked trigger to a 28px badge circle;
  // before the mark lands (or with effects off) the tall badge-over-caption
  // stack invaded the tab row at 390px. The fallback caps the unmarked
  // trigger to one 28px line and must not touch the marked state.
  const fallback = /button\[class\*="_trigger"\]\[aria-haspopup="tree"\]:not\(\[data-mobile-nav\]\) \{([\s\S]*?)\n  \}/.exec(layout)?.[1]
  assert.ok(fallback, 'unmarked trigger fallback rule is missing')
  assert.match(fallback, /flex-direction: row !important;/)
  assert.match(fallback, /max-height: 28px !important;/)
})

test('0.1.7 Files group hides on mobile, tabs scroll one line', () => {
  // The whole open-in-app split group hides (see 'the header Open-in-Files
  // group stays off mobile'): the old ≤480px chevron-only rule is gone, the
  // primary action no longer keeps a hit area.
  assert.doesNotMatch(
    layout,
    /\[class\*="headerUtilities"\] \[class\*="chevron"\]\s*\{[^}]*display:\s*none/s,
  )
  // Tabs are direct seat children on 0.1.7 (div[class*="tabs"]), not nested
  // in the header: same one-line horizontal scroll contract as before.
  const tabs = /> div\[class\*="tabs"\] \{([\s\S]*?)\n  \}/.exec(layout)?.[1]
  assert.ok(tabs, '0.1.7 direct-tabs rule is missing')
  assert.match(tabs, /overflow-x: auto !important;/)
  assert.match(tabs, /white-space: nowrap !important;/)
})

test('the agent-preset label stays off the mobile session header', () => {
  // The header label is read-only (the host chooses a preset on the new-session
  // screen), but the mobile rules compressed it to an 18px icon-only glyph.
  // At that size its "Sutunam Creator" name is gone and the agent silhouette
  // reads as a stray subagent icon beside the session title (mobile report
  // 2026-12-09). Hide it at every mobile width, on both header generations,
  // keyed on the host's own data-icon marker rather than a build hash.
  const hide = /\[data-slot="conversation\.session\.header"\] \[data-slot="conversation\.session\.header\.actions"\][^{]*\[class\*="_label"\]:has\(> svg\[data-icon="dsw-icon-agent-preset-outline-regular"\]\)\s*\{([^}]*)\}/.exec(css)
  assert.ok(hide, 'the agent-preset header label hide rule is missing')
  assert.match(hide[1], /display:\s*none\s*!important;/)
  // The hide must stay inside the mobile media query: desktop keeps the named
  // preset label, since there the text is legible and the icon has a meaning.
  const mediaOpen = css.indexOf('@media (max-width: 1023px) and (pointer: coarse)')
  const ruleAt = css.indexOf('[data-slot="conversation.session.header"] [data-slot="conversation.session.header.actions"]')
  assert.ok(mediaOpen >= 0 && ruleAt > mediaOpen, 'the hide rule must be mobile-only')
})

test('0.1.7 header controls share one vertical center line', () => {
  // Measured live at 390px: in-flow 28px controls sit at y=11 while the
  // absolutely-positioned toggle/corner used a fixed top:12px (1px low),
  // and the Files button is 22px tall. The row is the positioning context
  // and both absolute controls center against it, so every control's
  // center lands on the same line whatever the row offset is.
  const row = /\[data-slot="conversation\.session\.header"\] > div:first-child \{([\s\S]*?)\n  \}/.exec(layout)?.[1]
  assert.ok(row, '0.1.7 titleRow rule is missing')
  assert.match(row, /position: relative !important;/)
  assert.match(
    layout,
    /\[data-slot="conversation\.session\.header"\][^{]*\[data-mobile-nav="toggle"\]\s*\{[^}]*top: 50% !important;[^}]*transform: translateY\(-50%\) !important;/s,
    'toggle must center against the row, not a fixed top',
  )
  assert.match(
    layout,
    /\[data-slot="conversation\.session\.header"\][^{]*\[data-conversation-header-corner\]\s*\{[^}]*top: 50% !important;[^}]*transform: translateY\(-50%\) !important;/s,
    'corner must center against the row, not a fixed top',
  )
  assert.match(
    layout,
    /\[class\*="headerUtilities"\] button:not\(\[data-context-menu-trigger\]\):not\(\[class\*="chevron"\]\)\s*\{[^}]*height: 28px !important;/s,
    'utilities buttons must match the 28px control rhythm without restyling the menu trigger/chevron',
  )
})

test('0.1.7 trailing actions form one tight right group', () => {
  // The title cluster grows (flex 1 1 auto) so its trailing controls (jobs
  // badge, lineage) dock flush right against the corner reservation: with
  // the utilities cluster emptied (Files split + ⋯ menu both hidden), a
  // shrink-only cluster would strand them mid-row, 44px from the corner
  // toggle (measured live at 402px, mobile report 2026-09-22). The crumbs
  // lane inside stays the flexible one, so a long title still ellipsizes
  // instead of pushing the group.
  const cluster = /\[data-slot="conversation\.session\.header"\] > div:first-child > :first-child:not\(\[data-conversation-header-corner\]\) \{([\s\S]*?)\n  \}/.exec(layout)?.[1]
  assert.ok(cluster, '0.1.7 titleCluster rule is missing')
  assert.match(cluster, /flex: 1 1 auto !important;/)
  const row = /\[data-slot="conversation\.session\.header"\] > div:first-child \{([\s\S]*?)\n  \}/.exec(layout)?.[1]
  assert.ok(row, '0.1.7 titleRow rule is missing')
  assert.match(row, /gap: 8px;/)
  assert.match(
    layout,
    /\[class\*="headerUtilities"\] \{[^}]*margin-left: auto !important;/s,
    'utilities must dock right via auto margin',
  )
})

test('0.1.7 no utilities glyph is nudged off the row centre line', () => {
  // An optical translate tuned for the host Files arrow used to sit here. It
  // was keyed on the headerUtilities band, and 0.2.3 moved the Files action out
  // of that band: the only button left inside it is the Session panel toggle,
  // whose flat-list ink is already symmetric, so the nudge read as a 2px raise
  // (measured live 2026-11-22, `probe:multi-width` now asserts every header
  // glyph sits on its button centre line). Geometry is honest here, so the
  // rule is gone rather than re-tuned for a glyph nobody tuned it for.
  assert.doesNotMatch(
    layout,
    /\[class\*="headerUtilities"\][^{]*>\s*svg\s*\{[^}]*transform:/s,
    'a utilities glyph is being translated again',
  )
})

test('0.1.7 side toggles read as a matched pair', () => {
  // Measured live at 390px: both 28px boxes are centered, but the left
  // (drawer) glyph renders 16px while upstream's right (panel) glyph is
  // 15px — the pair reads unbalanced. Normalize the right svg to 16px;
  // vector art scales cleanly and the button box is untouched.
  assert.match(
    layout,
    /\[data-conversation-header-corner\] button svg\s*\{[^}]*width: 16px !important;[^}]*height: 16px !important;/s,
  )
})

test('0.1.7 title row sits symmetric in the viewport', () => {
  // Measured live at 390px: the row itself offsets 20px left / 28px right,
  // so with symmetric 8px control insets the content gutters read 28 left
  // vs 36 right. A 4px row shift balances both gutters at 32px.
  const row = /\[data-slot="conversation\.session\.header"\] > div:first-child \{([\s\S]*?)\n  \}/.exec(layout)?.[1]
  assert.ok(row, '0.1.7 titleRow rule is missing')
  assert.match(row, /margin-left: 4px/)
})

test('0.1.7 header gutters match the composer', () => {
  // Measured live at 390px: the composer sits at x=16 w=356 (gutters
  // 16/18) while header content read 32/32. The row box cannot widen to
  // the composer span, so the controls jut inside it: toggle 8px left of
  // the row edge lands at x=16, corner 6px right of it ends at 372, with
  // the cluster/corner paddings clearing both.
  const toggle = /\[data-slot="conversation\.session\.header"\][^{]*\[data-mobile-nav="toggle"\]\s*\{([^}]*)\}/.exec(layout)?.[1]
  assert.ok(toggle, 'header toggle centering rule is missing')
  assert.match(toggle, /left: -8px !important;/)
  // (pre-0.1.7 twin uses right:8px; take the last match = the 0.1.7 rule).
  const cornerMatches = [...layout.matchAll(/\[data-conversation-header-corner\]\s*\{([^}]*)\}/g)]
  const corner = cornerMatches[cornerMatches.length - 1]?.[1]
  assert.ok(corner, 'header corner rule is missing')
  assert.match(corner, /right: -6px !important;/)
})
