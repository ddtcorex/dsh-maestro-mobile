// CDP regression probe for dsh-maestro-mobile.
// Inputs (environment): DSH_PROBE_URL (default http://127.0.0.1:3080/),
// DSH_PROBE_SESSION_ID (required), DSH_PROBE_CHROME (default chromium),
// DSH_PROBE_TIMEOUT_MS (default 30000), DSH_PROBE_REQUIRE_CHIP (0 or 1, default 0),
// DSH_PROBE_MARKET (0 or 1, default 0) - run the settings > marketplace
// cats-row scenario (drawer width cascade must not crush .catsWrap to zero).
// Exits 0 only when every required check passes; any FAIL, timeout, page error,
// or strict integration absence exits 1. Never calls process.exit().
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import net from 'node:net';
import { homedir } from 'node:os';
import { join } from 'node:path';

const DEFAULT_URL = 'http://127.0.0.1:3080/';
const DEFAULT_TIMEOUT_MS = 30_000;
const CHROME_GRACE_MS = 5_000;
const CHIP_SELECTOR = '[data-gitgraph-chip-anchor] [data-gitgraph-chip]';
const MOBILE_STYLE_SELECTOR = 'style[data-plugin="@ddtcorex/dsh-maestro-mobile"]';
const MOBILE_FRAME_SELECTOR = '[data-mobile-nav="frame"]';
// The drawer column is the host's sidebarCol. 0.2.2-alpha.3 prepends a
// drawerMask element to the frame, so "> :first-child" now names the mask.
const MOBILE_DRAWER_SELECTOR = '[data-mobile-nav="frame"] > [class*="_sidebarCol"]';
const MOBILE_TOGGLE_SELECTOR = '[data-mobile-nav="toggle"]';
const MOBILE_FAB_SELECTOR = '[data-mobile-nav="fab"]';
// The host mounts its own drawer opener in the frame's window-chrome seat. From
// 0.2.2-alpha.3 that seat sits in the drawer corner (top 11px, left 12px) and
// paints above the center column, so it wins every tap that lands on this
// plugin's own toggle; the plugin hides its duplicate there. The host opener
// therefore leads the list: it is the control a phone user actually presses.
const MOBILE_HOST_OPENER_SELECTOR = '[data-slot="shell.leading"] button[data-sidebar-opener]';
// The host's own drawer scrim, prepended to the frame in 0.2.2-alpha.3.
const MOBILE_HOST_MASK_SELECTOR = '[data-sidebar-mask]';
const MOBILE_CONTROL_SELECTORS = [
  MOBILE_HOST_OPENER_SELECTOR,
  MOBILE_TOGGLE_SELECTOR,
  MOBILE_FAB_SELECTOR,
];

function readConfig(env = process.env) {
  const sessionId = env.DSH_PROBE_SESSION_ID?.trim();
  if (!sessionId) throw new Error('DSH_PROBE_SESSION_ID is required');

  const parsedUrl = new URL(env.DSH_PROBE_URL || DEFAULT_URL);
  if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
    throw new Error('DSH_PROBE_URL must use http or https');
  }

  const timeoutMs = Number(env.DSH_PROBE_TIMEOUT_MS || DEFAULT_TIMEOUT_MS);
  if (!Number.isInteger(timeoutMs) || timeoutMs <= 0) {
    throw new Error('DSH_PROBE_TIMEOUT_MS must be a positive integer');
  }

  const requireChipFlag = env.DSH_PROBE_REQUIRE_CHIP || '0';
  if (requireChipFlag !== '0' && requireChipFlag !== '1') {
    throw new Error('DSH_PROBE_REQUIRE_CHIP must be 0 or 1');
  }
  const marketFlag = env.DSH_PROBE_MARKET || '0';
  if (marketFlag !== '0' && marketFlag !== '1') {
    throw new Error('DSH_PROBE_MARKET must be 0 or 1');
  }

  return {
    url: parsedUrl.href,
    sessionId,
    chromePath: env.DSH_PROBE_CHROME || 'chromium',
    timeoutMs,
    requireChip: requireChipFlag === '1',
    marketScenario: marketFlag === '1',
  };
}

const results = [];

class ProbeFailure extends Error {
  constructor(name, detail = '') {
    super(`${name}: ${detail || 'assertion failed'}`);
    this.name = 'ProbeFailure';
  }
}

class TimeoutError extends Error {
  constructor(label, timeoutMs) {
    super(`${label} timed out after ${timeoutMs}ms`);
    this.name = 'TimeoutError';
  }
}

function record(status, name, detail = '') {
  results.push({ status, name, detail });
  console.log(`${status} ${name}${detail ? ` ${detail}` : ''}`);
}

const pass = (name, detail = '') => record('PASS', name, detail);
const skip = (name, detail = '') => record('SKIP', name, detail);
const fail = (name, detail = '') => record('FAIL', name, detail);

// Non-throwing check: records PASS/FAIL and returns the condition so callers
// can keep collecting independent failures instead of stopping at the first.
function check(name, condition, detail = '') {
  if (condition) pass(name, detail);
  else fail(name, detail);
  return condition;
}

function assertCheck(name, condition, detail = '') {
  return check(name, condition, detail);
}

function printSummary() {
  const count = (status) => results.filter((result) => result.status === status).length;
  const passCount = count('PASS');
  const skipCount = count('SKIP');
  const failCount = count('FAIL');
  const green = failCount === 0 && skipCount === 0;
  console.log(`SUMMARY pass=${passCount} skip=${skipCount} fail=${failCount} green=${green}`);
  return failCount;
}

function sleep(ms, signal) {
  return new Promise((resolve, reject) => {
    let timer;
    const cleanup = () => {
      clearTimeout(timer);
      signal.removeEventListener('abort', onAbort);
    };
    const onAbort = () => {
      cleanup();
      reject(signal.reason || new Error('aborted'));
    };
    if (signal.aborted) {
      onAbort();
      return;
    }
    timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

async function waitFor(label, timeoutMs, signal, probe) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const value = await probe();
    if (value) return value;
    await sleep(100, signal);
  }
  throw new TimeoutError(label, timeoutMs);
}

async function setViewport(client, width, height, mobile) {
  await client.send('Emulation.setDeviceMetricsOverride', {
    width,
    height,
    deviceScaleFactor: mobile ? 2 : 1,
    mobile: !!mobile,
    hasTouch: !!mobile,
  });
  // The mobile branch is gated on (pointer: coarse) as well as width. Headless
  // Chrome reports (pointer: none) — not coarse — unless touch emulation is
  // enabled, so without this call every mobile assertion below would silently
  // become a desktop assertion.
  await client.send('Emulation.setTouchEmulationEnabled', {
    enabled: !!mobile,
    // maxTouchPoints must stay within 1..16 even while disabling, so only send
    // it on the enabling side (CDP rejects 0 with -32602).
    ...(mobile ? { maxTouchPoints: 5 } : {}),
  });
}

/** Read the pointer capability the plugin's media query actually sees. */
async function pointerState(client) {
  return client.evaluate(`(() => ({
    coarse: matchMedia('(pointer: coarse)').matches,
    fine: matchMedia('(pointer: fine)').matches,
    none: matchMedia('(pointer: none)').matches,
    maxTouchPoints: navigator.maxTouchPoints,
  }))()`);
}

async function rectFor(client, selector) {
  return client.evaluate(`(() => {
    const element = document.querySelector(${JSON.stringify(selector)});
    if (!element) return null;
    const style = getComputedStyle(element);
    const rect = element.getBoundingClientRect();
    if (style.display === 'none' || style.visibility === 'hidden' || rect.width <= 0 || rect.height <= 0) return null;
    return { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom, width: rect.width, height: rect.height, x: rect.x, y: rect.y };
  })()`);
}

/**
 * Resolve the drawer opener a phone user can actually press: the host's
 * leading-seat opener when the host mounts one (the plugin hides its own
 * duplicate there), the plugin toggle otherwise, and the floating FAB on the
 * empty state. A control counts only when its own centre hit-tests back to it,
 * because the sliding drawer covers the corner while it animates out.
 * @param client - CDP client bound to the page.
 * @param config - probe config (timeout budget).
 * @param signal - abort signal shared by the probe.
 * @returns the first reachable selector, or null when none is usable.
 */
async function resolveOpenControl(client, config, signal) {
  for (const selector of MOBILE_CONTROL_SELECTORS) {
    const present = await client
      .evaluate(`document.querySelector(${JSON.stringify(selector)}) !== null`)
      .catch(() => false);
    // Skip a selector the page does not carry at all: waiting out the full
    // timeout for an absent element would cost a minute per run.
    if (!present) continue;
    const reachable = await waitFor(`mobile open control ${selector}`, config.timeoutMs, signal, async () => {
      try {
        const rect = await rectFor(client, selector);
        if (rect === null) return null;
        const x = rect.left + rect.width / 2;
        const y = rect.top + rect.height / 2;
        return await client.evaluate(`(() => {
          const element = document.elementFromPoint(${x}, ${y});
          const target = document.querySelector(${JSON.stringify(selector)});
          return element !== null && target !== null && (element === target || target.contains(element));
        })()`);
      } catch {
        return null;
      }
    }).catch((error) => {
      if (error instanceof TimeoutError) return null;
      throw error;
    });
    if (reachable) return selector;
  }
  return null;
}

async function clickPoint(client, x, y) {
  await client.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
  await client.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
  await client.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
}

async function clickSelector(client, selector) {
  const rect = await rectFor(client, selector);
  if (!rect) {
    fail('geometry.click-target', `selector=${selector} not visible`);
    throw new ProbeFailure('geometry.click-target', `selector=${selector} not visible`);
  }
  const x = rect.left + rect.width / 2;
  const y = rect.top + rect.height / 2;
  const hit = await client.evaluate(`(() => {
    const element = document.elementFromPoint(${x}, ${y});
    const target = document.querySelector(${JSON.stringify(selector)});
    return {
      ok: element !== null && target !== null && (element === target || target.contains(element)),
      blocker: element ? element.tagName + '.' + String(element.className || '').slice(0, 60) : 'none',
    };
  })()`);
  if (!hit.ok) {
    fail('geometry.element-from-point', `(${Math.round(x)}, ${Math.round(y)}) not over ${selector} hit=${hit.blocker}`);
    throw new ProbeFailure('geometry.element-from-point', `(${Math.round(x)}, ${Math.round(y)}) not over ${selector} hit=${hit.blocker}`);
  }
  await clickPoint(client, x, y);
  return { x, y, rect };
}

async function pressEscape(client) {
  const keyParams = { key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27, nativeVirtualKeyCode: 27 };
  await client.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...keyParams });
  await client.send('Input.dispatchKeyEvent', { type: 'keyUp', ...keyParams });
}

function allocatePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close((error) => (error ? reject(error) : resolve(port)));
    });
  });
}

function createCdpClient(ws, signal) {
  let nextId = 0;
  const pending = new Map();
  const listeners = new Map();

  const rejectPending = (error) => {
    for (const { reject } of pending.values()) reject(error);
    pending.clear();
  };

  ws.onmessage = (event) => {
    const message = JSON.parse(event.data);
    if (message.id !== undefined) {
      const request = pending.get(message.id);
      if (!request) return;
      pending.delete(message.id);
      message.error ? request.reject(new Error(JSON.stringify(message.error))) : request.resolve(message.result);
      return;
    }
    for (const handler of listeners.get(message.method) || []) handler(message.params);
  };
  ws.onerror = () => rejectPending(new Error('CDP WebSocket error'));
  ws.onclose = () => rejectPending(new Error('CDP WebSocket closed'));

  const send = (method, params = {}) => new Promise((resolve, reject) => {
    if (signal.aborted) return reject(signal.reason || new Error('aborted'));
    const id = ++nextId;
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params }));
  });

  const evaluate = async (expression) => {
    const response = await send('Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise: true,
    });
    if (response.exceptionDetails) {
      throw new Error(response.exceptionDetails.exception?.description || response.exceptionDetails.text);
    }
    return response.result.value;
  };

  return {
    send,
    evaluate,
    on(method, handler) {
      const handlers = listeners.get(method) || [];
      handlers.push(handler);
      listeners.set(method, handlers);
    },
    close(error = new Error('CDP client closed')) {
      rejectPending(error);
      if (ws.readyState === WebSocket.OPEN) ws.close();
    },
  };
}

async function runCoreScenario(client, config, signal, pageErrors) {
  // Narrow plugin startup: exactly one plugin style tag plus the frame marker.
  const boot = await waitFor('mobile plugin boot', config.timeoutMs, signal, async () => {
    const state = await client.evaluate(`(() => ({
      styleCount: document.querySelectorAll(${JSON.stringify(MOBILE_STYLE_SELECTOR)}).length,
      frame: document.querySelector(${JSON.stringify(MOBILE_FRAME_SELECTOR)}) !== null,
    }))()`);
    return state.styleCount === 1 && state.frame ? state : null;
  });
  pass('core.plugin-style', `count=${boot.styleCount}`);
  pass('mobile.frame-marker', 'present=true');

  // The mobile branch is pointer-gated as well as width-gated: assert the
  // media query the plugin reads, so a probe running without touch emulation
  // fails loudly instead of silently testing the desktop shell.
  const mobilePointer = await waitFor('mobile pointer state', config.timeoutMs, signal, async () => {
    const state = await pointerState(client);
    return state.coarse === true ? state : null;
  });
  pass('mobile.pointer-coarse', `coarse=true maxTouchPoints=${mobilePointer.maxTouchPoints}`);

  // Open a session through the UI (single open path - see the boot note): connect
  // a workspace if the cold-start picker is up, open the drawer, pick a row, and
  // wait for the composer. The header toggle then exists for the drawer scenario
  // below, instead of only the hero FAB.
  const onHero = () => client.evaluate(`document.querySelector('[data-phase="active"]') === null`);
  const sessionRows = () => client.evaluate(`document.querySelectorAll('[class*="_sessionRow"]').length`);
  if (await onHero()) {
    await client.evaluate(`document.querySelector('button[aria-label="Choose workspace"]')?.click()`).catch(() => {});
    await sleep(400, signal);
    await client.evaluate(`(() => {
      const items = [...document.querySelectorAll('[role="menuitem"], [role="option"], li, button')];
      const target = items.find((item) => (item.textContent ?? '').trim() !== '');
      if (target === undefined) return false;
      target.click();
      return true;
    })()`).catch(() => {});
    await sleep(800, signal);
  }
  if (!(await client.evaluate(`(() => {
    const frame = document.querySelector(${JSON.stringify(MOBILE_FRAME_SELECTOR)});
    return frame !== null && !frame.hasAttribute('data-sidebar-collapsed');
  })()`).catch(() => false))) {
    await client.evaluate(`document.querySelector('button[aria-label="Open sidebar"], [data-mobile-nav="fab"], [data-mobile-nav="toggle"]')?.click()`).catch(() => {});
    await sleep(400, signal);
  }
  await waitFor('drawer rows for the session drive', config.timeoutMs, signal, async () => {
    try {
      return (await sessionRows()) > 0 ? true : null;
    } catch {
      return null;
    }
  }).catch(() => null);
  if ((await sessionRows()) === 0) {
    // No workspace connected: the sidebar lists workspaces instead of sessions.
    const workspace = await client.evaluate(`(() => {
      const rows = [...document.querySelectorAll('[role="treeitem"]')].filter((row) => !/New Session/i.test(row.textContent || ''));
      const row = rows[0];
      if (row === undefined) return null;
      row.click();
      return (row.textContent || '').trim().slice(0, 30);
    })()`).catch(() => null);
    if (workspace !== null) {
      await sleep(600, signal);
      await waitFor('session rows after the workspace pick', config.timeoutMs, signal, async () => {
        try {
          return (await sessionRows()) > 0 ? true : null;
        } catch {
          return null;
        }
      }).catch(() => null);
    }
  }
  const sessionPicked = await client.evaluate(`(() => {
    const rows = [...document.querySelectorAll('[class*="_sessionRow"]')];
    const usable = rows.filter((candidate) => (candidate.textContent ?? '').trim() !== '' && candidate.querySelector('button') !== null);
    const row = usable.find((candidate) => !/^Running/.test((candidate.textContent ?? '').trim())) ?? usable[0];
    if (row === undefined) return { rows: rows.length, picked: null };
    row.click();
    return { rows: rows.length, picked: (row.textContent ?? '').trim().slice(0, 30) };
  })()`).catch(() => ({ rows: -1, picked: null }));
  if (sessionPicked.picked === null) check('mobile.session-open', false, `no session row to open (rows=${sessionPicked.rows})`);
  else check('mobile.session-open', true, sessionPicked.picked);
  // The dimming layer is the host's own drawerMask from 0.2.2-alpha.3 on (the
  // plugin's backdrop is gone, see tests/host-covered-features.test.ts); it
  // carries the click-to-close handler.
  await client.evaluate(`document.querySelector(${JSON.stringify(MOBILE_HOST_MASK_SELECTOR)})?.click()`).catch(() => {});
  await sleep(400, signal);

  // Drawer state: open = frame without data-sidebar-collapsed and the drawer
  // column at a positive size; closed = collapsed frame. The host mask is
  // always mounted in drawer mode, so its presence says nothing about state.
  const drawerStateProbe = async () => client.evaluate(`(() => {
    const frame = document.querySelector(${JSON.stringify(MOBILE_FRAME_SELECTOR)});
    const drawer = document.querySelector(${JSON.stringify(MOBILE_DRAWER_SELECTOR)});
    const rect = drawer === null ? null : drawer.getBoundingClientRect();
    return {
      collapsed: frame === null ? null : frame.hasAttribute('data-sidebar-collapsed'),
      drawerWidth: rect === null ? 0 : rect.width,
      drawerHeight: rect === null ? 0 : rect.height,
    };
  })()`);
  const waitDrawerState = (label, wantOpen) => waitFor(label, config.timeoutMs, signal, async () => {
    try {
      const state = await drawerStateProbe();
      if (wantOpen) {
        return state.collapsed === false && state.drawerWidth > 0 && state.drawerHeight > 0 ? state : null;
      }
      return state.collapsed === true ? state : null;
    } catch {
      return null;
    }
  });

  // Wrapper that records a normal FAIL on timeout so the core scenario can keep
  // collecting independent failures instead of aborting at the first drawer
  // transition problem.
  const waitDrawerChecked = async (label, wantOpen, checkName) => {
    try {
      await waitDrawerState(label, wantOpen);
      pass(checkName, wantOpen ? 'open=true' : 'closed=true');
      return true;
    } catch (error) {
      if (error instanceof TimeoutError) {
        check(checkName, false, `${label} timed out`);
        return false;
      }
      throw error;
    }
  };

  // An open control is usable only when its center hit-tests back to it: the
  // sliding drawer can cover the corner while animating out after a close.
  const waitControlReachable = (label, selector) => waitFor(label, config.timeoutMs, signal, async () => {
    try {
      const rect = await rectFor(client, selector);
      if (rect === null) return null;
      const x = rect.left + rect.width / 2;
      const y = rect.top + rect.height / 2;
      return client.evaluate(`(() => {
        const element = document.elementFromPoint(${x}, ${y});
        const target = document.querySelector(${JSON.stringify(selector)});
        return element !== null && target !== null && (element === target || target.contains(element));
      })()`);
    } catch {
      return null;
    }
  });

  // Pick the first visible open control: the host's leading-seat opener, the
  // plugin toggle on hosts without one, else the floating fab.
  let drawerUsable = true;
  let openSelector = await resolveOpenControl(client, config, signal);
  if (openSelector === null) {
    check('mobile.open-control', false, 'no opener (host leading seat, plugin toggle, fab) was reachable');
    drawerUsable = false;
  }

  if (drawerUsable) {
    // Open the drawer with the selected control and assert the expanded state.
    await clickSelector(client, openSelector);
    if (!(await waitDrawerChecked('mobile drawer open', true, 'mobile.drawer.open'))) drawerUsable = false;

    // Close via the scrim, at a point derived from live geometry: midway
    // between the open drawer's right edge and the viewport right edge. Wait
    // for the slide-in to settle first: the frame drops
    // data-sidebar-collapsed before the transform finishes, so measuring the
    // instant the state flips yields the still-off-screen rect (right edge 0)
    // and the click lands inside the drawer instead of beside it.
    const settledRect = await waitFor('drawer settled', config.timeoutMs, signal, async () => {
      try {
        const first = await rectFor(client, MOBILE_DRAWER_SELECTOR);
        if (first === null || first.right <= 0) return null;
        await sleep(150, signal);
        const second = await rectFor(client, MOBILE_DRAWER_SELECTOR);
        // Same geometry twice in a row: the slide-in finished. A rect captured
        // mid-transition puts the "beside the drawer" point inside the drawer
        // by the time the click lands, and the drawer stays open.
        const stable = second !== null
          && Math.abs(second.right - first.right) < 0.5
          && Math.abs(second.width - first.width) < 0.5;
        return stable ? second : null;
      } catch {
        return null;
      }
    }).catch(() => null);
    const drawerRect = settledRect;
    if (drawerRect === null) {
      check('geometry.drawer', false, 'drawer rect unavailable while open');
      drawerUsable = false;
    } else {
      const viewport = await client.evaluate('({ width: innerWidth, height: innerHeight })');
      const backdropX = (drawerRect.right + viewport.width) / 2;
      const backdropY = viewport.height / 2;
      // The scrim is the host's drawerMask (the plugin ships no backdrop); it is
      // what owns the dismiss tap outside the drawer.
      const overBackdrop = await client.evaluate(`(() => {
        const SCREENS = ${JSON.stringify([MOBILE_HOST_MASK_SELECTOR])};
        const element = document.elementFromPoint(${backdropX}, ${backdropY});
        return element !== null && SCREENS.some((selector) => element.closest(selector) !== null);
      })()`);
      if (!overBackdrop) {
        check('mobile.mask.point', false, `(${Math.round(backdropX)}, ${Math.round(backdropY)}) not over the dimming layer`);
        drawerUsable = false;
      } else {
        await clickPoint(client, backdropX, backdropY);
        if (!(await waitDrawerChecked('mobile mask close', false, 'mobile.drawer.mask-close'))) drawerUsable = false;
        if (drawerUsable) pass('mobile.drawer.mask', `drawerWidth=${Math.round(drawerRect.width)} clickX=${Math.round(backdropX)}`);
      }
    }

    if (drawerUsable) {
      // Reopen with the same live selector, then close with a real Escape key.
      await waitControlReachable('mobile reopen control', openSelector);
      await clickSelector(client, openSelector);
      if (!(await waitDrawerChecked('mobile drawer reopen', true, 'mobile.drawer.reopen'))) drawerUsable = false;
      await pressEscape(client);
      if (!(await waitDrawerChecked('mobile escape close', false, 'mobile.drawer.escape-close'))) drawerUsable = false;
      if (drawerUsable) pass('mobile.drawer.escape', 'collapsed=true');
    }
  }

  // Desktop: the plugin must be a no-op at 1280x800.
  await setViewport(client, 1280, 800, false);
  await waitFor('desktop no-op', config.timeoutMs, signal, async () => {
    const state = await client.evaluate(`(() => {
      const visible = (selector) => {
        const element = document.querySelector(selector);
        if (element === null) return false;
        const style = getComputedStyle(element);
        const rect = element.getBoundingClientRect();
        return style.display !== 'none' && style.visibility !== 'hidden' && rect.width > 0 && rect.height > 0;
      };
      return {
        frame: document.querySelector(${JSON.stringify(MOBILE_FRAME_SELECTOR)}) !== null,
        preview: document.querySelector('[data-mobile-preview-full]') !== null,
        toggleVisible: visible(${JSON.stringify(MOBILE_TOGGLE_SELECTOR)}),
        fabVisible: visible(${JSON.stringify(MOBILE_FAB_SELECTOR)}),
      };
    })()`);
    return !state.frame && !state.preview && !state.toggleVisible && !state.fabVisible ? state : null;
  });
  pass('desktop.no-op', 'frame=absent preview=absent controls=hidden');

  // Exact 1024px boundary: still desktop (mobile query is max-width: 1023px).
  await setViewport(client, 1024, 800, false);
  await waitFor('desktop boundary 1024 no-op', config.timeoutMs, signal, async () => {
    const state = await client.evaluate(`(() => {
      const visible = (selector) => {
        const element = document.querySelector(selector);
        if (element === null) return false;
        const style = getComputedStyle(element);
        const rect = element.getBoundingClientRect();
        return style.display !== 'none' && style.visibility !== 'hidden' && rect.width > 0 && rect.height > 0;
      };
      return {
        frame: document.querySelector(${JSON.stringify(MOBILE_FRAME_SELECTOR)}) !== null,
        preview: document.querySelector('[data-mobile-preview-full]') !== null,
        toggleVisible: visible(${JSON.stringify(MOBILE_TOGGLE_SELECTOR)}),
        fabVisible: visible(${JSON.stringify(MOBILE_FAB_SELECTOR)}),
      };
    })()`);
    return !state.frame && !state.preview && !state.toggleVisible && !state.fabVisible ? state : null;
  });
  pass('desktop.boundary-1024', 'frame=absent preview=absent controls=hidden');

  // Narrow DESKTOP window (900px, fine/no pointer): must stay desktop. Width
  // alone used to arm the whole mobile shell here, and the pointer state is
  // asserted too so the gate can never pass on a probe whose touch emulation
  // silently failed.
  await setViewport(client, 900, 800, false);
  const narrowPointer = await waitFor('narrow desktop pointer state', config.timeoutMs, signal, async () => {
    const state = await pointerState(client);
    return state.coarse === false ? state : null;
  });
  pass('desktop.narrow-pointer', `coarse=false none=${narrowPointer.none} fine=${narrowPointer.fine}`);
  await waitFor('narrow desktop no-op', config.timeoutMs, signal, async () => {
    const state = await client.evaluate(`(() => {
      const visible = (selector) => {
        const element = document.querySelector(selector);
        if (element === null) return false;
        const style = getComputedStyle(element);
        const rect = element.getBoundingClientRect();
        return style.display !== 'none' && style.visibility !== 'hidden' && rect.width > 0 && rect.height > 0;
      };
      return {
        frame: document.querySelector(${JSON.stringify(MOBILE_FRAME_SELECTOR)}) !== null,
        toggleVisible: visible(${JSON.stringify(MOBILE_TOGGLE_SELECTOR)}),
        fabVisible: visible(${JSON.stringify(MOBILE_FAB_SELECTOR)}),
      };
    })()`);
    return !state.frame && !state.toggleVisible && !state.fabVisible ? state : null;
  });
  pass('desktop.narrow-900', 'frame=absent controls=hidden');

  // Exact 1023px boundary: still mobile, so the frame and an open control must
  // come back.
  await setViewport(client, 1023, 800, true);
  await waitFor('mobile boundary 1023 re-arm', config.timeoutMs, signal, async () => {
    const state = await client.evaluate(`(() => {
      const visible = (selector) => {
        const element = document.querySelector(selector);
        if (element === null) return false;
        const style = getComputedStyle(element);
        const rect = element.getBoundingClientRect();
        return style.display !== 'none' && style.visibility !== 'hidden' && rect.width > 0 && rect.height > 0;
      };
      const OPENERS = ${JSON.stringify(MOBILE_CONTROL_SELECTORS)};
      const frame = document.querySelector(${JSON.stringify(MOBILE_FRAME_SELECTOR)});
      return {
        frame: frame !== null,
        collapsed: frame === null ? null : frame.hasAttribute('data-sidebar-collapsed'),
        openerVisible: OPENERS.some(visible),
      };
    })()`);
    return state.frame && state.collapsed === true && state.openerVisible ? state : null;
  });
  pass('mobile.boundary-1023', 'frame=present control=visible collapsed=true');

  // Narrow breakpoint re-arm: frame back, an open control visible, and the
  // drawer closed again so the next scenario starts from a stable state.
  await setViewport(client, 390, 844, true);
  await waitFor('mobile breakpoint re-arm', config.timeoutMs, signal, async () => {
    const state = await client.evaluate(`(() => {
      const visible = (selector) => {
        const element = document.querySelector(selector);
        if (element === null) return false;
        const style = getComputedStyle(element);
        const rect = element.getBoundingClientRect();
        return style.display !== 'none' && style.visibility !== 'hidden' && rect.width > 0 && rect.height > 0;
      };
      const OPENERS = ${JSON.stringify(MOBILE_CONTROL_SELECTORS)};
      const frame = document.querySelector(${JSON.stringify(MOBILE_FRAME_SELECTOR)});
      return {
        frame: frame !== null,
        collapsed: frame === null ? null : frame.hasAttribute('data-sidebar-collapsed'),
        openerVisible: OPENERS.some(visible),
      };
    })()`);
    return state.frame && state.collapsed === true && state.openerVisible ? state : null;
  });
  pass('mobile.breakpoint-rearm', 'frame=present control=visible collapsed=true');

  // Surface captured page errors (deduplicated); a real-combination gate must
  // fail on them. Known-upstream noise is allowlisted by URL substring, never
  // by blanket: /open-in-app/icon/ 404s when the host ships no PNG for a
  // catalog id (live 0.1.6: linux filemanager) and the upstream component
  // falls back to a generic glyph after one fetch — not this plugin's breakage.
  const upstreamNoise = [
    /\/open-in-app\/icon\//,
    // dsh-client-ui-deliverables asks the host for /api/changes.summary as soon
    // as a session renders; this host answers 404 for the session it names while
    // still serving the route (an unauthenticated call gets the /api fence's
    // 401). Nothing in this plugin requests that path — verified by grep over
    // src/ and lib/ — so it is upstream noise, not a mobile regression. It only
    // shows up now because the probe can finally open a session.
    /\/api\/changes\.summary/,
  ]
  const uniqueErrors = [...new Set(pageErrors)].filter((text) => !upstreamNoise.some((re) => re.test(text)));
  check('page.errors', uniqueErrors.length === 0, uniqueErrors.length > 0
    ? `count=${uniqueErrors.length} first=${uniqueErrors[0].slice(0, 160)}`
    : 'count=0');
}

async function runGitgraphScenario(client, config, signal) {
  // Step 1: explicit missing-chip semantics. Absence is a hard failure under
  // DSH_PROBE_REQUIRE_CHIP=1 and a SKIP otherwise; once the chip exists every
  // following assertion is required even when strict mode is off, so a
  // detected-but-broken integration can never silently skip.
  const chipPresent = await client.evaluate(`document.querySelector(${JSON.stringify(CHIP_SELECTOR)}) !== null`);
  if (!chipPresent) {
    if (config.requireChip) {
      fail('integration.gitgraph', 'reason=chip-not-present required=true');
      throw new ProbeFailure('integration.gitgraph', 'reason=chip-not-present required=true');
    }
    skip('integration.gitgraph', 'reason=chip-not-present');
    return;
  }
  pass('chip.present', 'found=true');

  // Step 2: the chip must have been reparented into the composer card
  // (textarea's closest element whose class ends with `_card`).
  const placement = await client.evaluate(`(() => {
    const chip = document.querySelector(${JSON.stringify(CHIP_SELECTOR)});
    const card = document.querySelector('textarea')?.closest('[class$="_card"]');
    return { hasCard: card !== null, reparented: chip?.parentElement === card };
  })()`);
  assertCheck('integration.gitgraph.reparented', placement.hasCard && placement.reparented, `hasCard=${placement.hasCard} reparented=${placement.reparented}`);

  // Step 3: real pressed feedback. Press at the live chip center and hold
  // ~120ms so `:active` stays applied, then require both `:active` and a
  // non-identity DOMMatrix transform. Release always happens via the local
  // finally, so a failed assertion cannot leave the pointer pressed.
  const chipRect = await rectFor(client, CHIP_SELECTOR);
  if (chipRect === null) {
    check('integration.gitgraph.chip-geometry', false, 'chip not visible');
    return;
  }
  const pressX = chipRect.left + chipRect.width / 2;
  const pressY = chipRect.top + chipRect.height / 2;
  await client.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: pressX, y: pressY });
  await client.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: pressX, y: pressY, button: 'left', clickCount: 1 });
  try {
    await sleep(120, signal);
    const pressed = await client.evaluate(`(() => {
      const chip = document.querySelector(${JSON.stringify(CHIP_SELECTOR)});
      const transform = getComputedStyle(chip).transform;
      const matrix = transform === 'none' ? null : new DOMMatrixReadOnly(transform);
      const transformed = matrix !== null
        && (matrix.a !== 1 || matrix.b !== 0 || matrix.c !== 0 || matrix.d !== 1 || matrix.e !== 0 || matrix.f !== 0);
      return { active: chip.matches(':active'), transformed, transform };
    })()`);
    assertCheck('integration.gitgraph.pressed', pressed.active && pressed.transformed, `active=${pressed.active} transformed=${pressed.transformed} transform=${pressed.transform}`);
  } finally {
    await client.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: pressX, y: pressY, button: 'left', clickCount: 1 });
  }

  // Step 4: popover geometry after release: in-viewport rect with options.
  // A timeout is recorded as a normal FAIL so later cleanup still runs and the
  // run can continue collecting other failures.
  let popoverState = null;
  try {
    popoverState = await waitFor('gitgraph popover', config.timeoutMs, signal, async () => {
      const state = await client.evaluate(`(() => {
        const popover = document.querySelector('[data-gitgraph-popover]');
        if (!popover) return null;
        const rect = popover.getBoundingClientRect();
        return {
          optionCount: popover.querySelectorAll('[role="option"]').length,
          inViewport: rect.left >= 0 && rect.top >= 0 && rect.right <= innerWidth && rect.bottom <= innerHeight,
          rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
        };
      })()`);
      return state || null;
    });
  } catch (error) {
    if (error instanceof TimeoutError) {
      check('integration.gitgraph.popover', false, 'popover did not open before deadline');
    } else {
      throw error;
    }
  }
  try {
    if (popoverState !== null) {
      assertCheck('integration.gitgraph.popover', popoverState.optionCount > 0 && popoverState.inViewport, `options=${popoverState.optionCount} rect=${JSON.stringify(popoverState.rect)}`);
    }
  } finally {
    // Escape cleanup runs even when the popover assertion fails, so teardown
    // always starts from a neutral UI state; a cleanup timeout on the failure
    // path is logged but must not mask the original failure.
    await pressEscape(client);
    try {
      await waitFor('gitgraph popover closed', config.timeoutMs, signal, async () => {
        const present = await client.evaluate(`document.querySelector('[data-gitgraph-popover]') !== null`);
        return !present || null;
      });
      pass('integration.gitgraph.cleanup', 'popover=closed');
    } catch (error) {
      if (error instanceof TimeoutError) {
        console.error('cleanup: gitgraph popover did not close after Escape');
      } else {
        throw error;
      }
    }
  }
}

// Settings > Plugin Market scenario (DSH_PROBE_MARKET=1). Guards against the
// drawer width cascade regressing into modal subtrees: the unguarded
// `[class*="_root"]` fragment rule matched dshmarket's Menu anchor span
// (`_root_<hash>`), gave it a full-row flex base inside .catsRow and crushed
// .catsWrap (flex-basis:0%, min-width:0) to zero width, stacking the category
// chips in an invisible column underneath the overlapping Filter button.
async function runMarketScenario(client, config, signal) {
  // Step 0: neutral start. The core/gitgraph scenarios close the drawer right
  // before this one runs; the host mask stays mounted but fades its opacity to
  // 0, and until it does it can still cover the toggle and defeat the
  // element-from-point guard in clickSelector. Wait for it to stop painting.
  await waitFor('mask faded out', config.timeoutMs, signal, async () => {
    const faded = await client.evaluate(`(() => {
      const mask = document.querySelector(${JSON.stringify(MOBILE_HOST_MASK_SELECTOR)});
      if (mask === null) return true;
      return getComputedStyle(mask).opacity === '0' || getComputedStyle(mask).pointerEvents === 'none';
    })()`);
    return faded || null;
  });

  // Step 1: open the drawer.
  // After the breakpoint re-arm dance the sidebar can still be settling
  // (the brand header may transiently sit over the toggle); poll until the
  // toggle really owns its own center point, then click through the guarded
  // helper.
  // The corner opener is whichever control owns that point on this host: the
  // host's leading-seat button from 0.2.2-alpha.3 on, the plugin toggle before
  // that. Resolve it instead of assuming the plugin's own button.
  const marketOpenSelector = await resolveOpenControl(client, config, signal);
  if (marketOpenSelector === null) {
    fail('market.open-control', 'no reachable opener for the market scenario');
    throw new ProbeFailure('market.open-control', 'no reachable opener');
  }
  await clickSelector(client, marketOpenSelector);
  await waitFor('drawer expanded', config.timeoutMs, signal, async () => {
    const state = await client.evaluate(
      `(() => {
        const frame = document.querySelector(${JSON.stringify(MOBILE_FRAME_SELECTOR)});
        return frame && !frame.hasAttribute('data-sidebar-collapsed') ? true : null;
      })()`,
    );
    return state || null;
  });

  // Step 2: open Settings from the drawer footer (exact-text button).
  // The drawer slides in over .28s while data-sidebar-collapsed is already
  // gone, so a single blind click can land on a moving target; retry against
  // a freshly-measured rect until the settings sheet actually mounts.
  await waitFor('settings dialog', config.timeoutMs, signal, async () => {
    const pt = await client.evaluate(`(() => {
      const hit = [...document.querySelectorAll('[data-mobile-nav="frame"] button')]
        .find((el) => (el.textContent || '').trim() === 'Settings' && (el.offsetWidth || el.offsetHeight));
      if (!hit) return null;
      const rect = hit.getBoundingClientRect();
      const x = Math.round(rect.left + rect.width / 2);
      const y = Math.round(rect.top + rect.height / 2);
      const at = document.elementFromPoint(x, y);
      return at !== null && (at === hit || hit.contains(at)) ? { x, y } : null;
    })()`);
    if (!pt) return null;
    await clickPoint(client, pt.x, pt.y);
    const opened = await client.evaluate(`document.querySelector('[role="dialog"]') !== null`);
    return opened || null;
  });
  // Step 3: open the marketplace section inside the settings sheet, with the
  // same measure-verify-click-retry discipline as Step 2.
  await waitFor('market root', config.timeoutMs, signal, async () => {
    const pt = await client.evaluate(`(() => {
      const hit = [...document.querySelectorAll('[role="dialog"] button')]
        .find((el) => /market/i.test(el.textContent || '') && (el.offsetWidth || el.offsetHeight));
      if (!hit) return null;
      const rect = hit.getBoundingClientRect();
      const x = Math.round(rect.left + rect.width / 2);
      const y = Math.round(rect.top + rect.height / 2);
      const at = document.elementFromPoint(x, y);
      return at !== null && (at === hit || hit.contains(at)) ? { x, y } : null;
    })()`);
    if (!pt) return null;
    await clickPoint(client, pt.x, pt.y);
    const opened = await client.evaluate(`document.querySelector('[data-dsh-market-root]') !== null`);
    return opened || null;
  });
  // Discover-tab content (search row + cats row) renders after catalog load.
  await waitFor('cats row', config.timeoutMs, signal, async () => {
    const state = await client.evaluate(`(() => {
      const wrap = document.querySelector('[class*="_catsWrap"]');
      if (!wrap) return null;
      const chips = wrap.querySelectorAll('button').length;
      return chips > 0 ? { chips } : null;
    })()`);
    return state || null;
  });

  // Step 4: geometry gate. The wrap must keep real width (not crushed to the
  // zero-width stack) and no chip may intersect the Filter anchor rect.
  const state = await client.evaluate(`(() => {
    const row = document.querySelector('[class*="_catsRow"]');
    const wrap = document.querySelector('[class*="_catsWrap"]');
    if (!row || !wrap) return null;
    const toRect = (el) => {
      const r = el.getBoundingClientRect();
      return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width };
    };
    const chips = [...wrap.querySelectorAll('button')].map(toRect);
    const filterButton = [...document.querySelectorAll('[data-dsh-market-root] button')]
      .find((b) => /filter/i.test(b.textContent || ''));
    const filter = filterButton ? toRect(filterButton.closest('span') || filterButton) : null;
    const intersects = (a, b) =>
      a !== null && b !== null && !(a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top);
    return {
      wrapWidth: wrap.getBoundingClientRect().width,
      rowHeight: row.getBoundingClientRect().height,
      chips,
      filter,
      overlap: chips.some((chip) => intersects(chip, filter)),
      marketRootWidth: document.querySelector('[data-dsh-market-root]')?.getBoundingClientRect().width ?? 0,
    };
  })()`);
  if (state === null) {
    fail('market.cats-row', 'reason=cats-row-not-measurable');
    throw new ProbeFailure('market.cats-row', 'cats row not measurable');
  }
  assertCheck('market.cats-wrap-width', state.wrapWidth >= 150, `width=${Math.round(state.wrapWidth)} (zero/narrow means crushed by a width-forced sibling)`);
  assertCheck('market.chips-no-overlap', !state.overlap, `chips=${state.chips.length} filter=${state.filter ? JSON.stringify(state.filter) : 'null'}`);
  assertCheck('market.root-width', state.marketRootWidth >= 300, `width=${Math.round(state.marketRootWidth)}`);

  // Cleanup: close the settings sheet so later scenarios start neutral. The
  // host's close control is the ✕ inside the dialog nav; Escape also works.
  await pressEscape(client);
  try {
    await waitFor('settings closed', config.timeoutMs, signal, async () => {
      const present = await client.evaluate(`document.querySelector('[role="dialog"]') !== null`);
      return !present || null;
    });
    pass('market.cleanup', 'sheet=closed');
  } catch (error) {
    if (error instanceof TimeoutError) {
      console.error('cleanup: settings sheet did not close after Escape');
    } else {
      throw error;
    }
  }
}

async function main() {
  const abortController = new AbortController();
  const onSignal = (signalName) => abortController.abort(new Error(`received ${signalName}`));
  const onSigint = () => onSignal('SIGINT');
  const onSigterm = () => onSignal('SIGTERM');
  process.once('SIGINT', onSigint);
  process.once('SIGTERM', onSigterm);
  const signal = abortController.signal;

  let client = null;
  let chrome = null;
  let profileDir = null;
  let chromeFailure = null;
  let chromeExit = null;

  try {
    const config = readConfig();

    const port = await allocatePort();
    const cacheRoot = join(homedir(), '.cache');
    await mkdir(cacheRoot, { recursive: true });
    profileDir = await mkdtemp(join(cacheRoot, 'dsh-maestro-mobile-probe-'));

    chrome = spawn(config.chromePath, [
      '--headless=new',
      '--no-sandbox',
      '--disable-dev-shm-usage',
      '--remote-debugging-port=' + port,
      '--user-data-dir=' + profileDir,
      '--window-size=390,844',
      'about:blank',
    ], { stdio: 'ignore' });
    chrome.once('error', (error) => { chromeFailure = error; });
    chrome.once('exit', (code, signalCode) => { chromeExit = { code, signalCode }; });

    const target = await waitFor('chrome target', config.timeoutMs, signal, async () => {
      if (chromeFailure) throw new Error(`chromium launch failed: ${chromeFailure.message}`);
      if (chromeExit) throw new Error(`chromium exited early (code=${chromeExit.code}, signal=${chromeExit.signalCode})`);
      try {
        const response = await fetch(`http://127.0.0.1:${port}/json`);
        if (!response.ok) return null;
        const targets = await response.json();
        // Pick the PAGE target explicitly: /json also lists extension
        // background pages / service workers, and on some Chrome builds one of
        // those sorts first — attaching to it makes every document evaluate
        // run in the wrong context and the page-load gate time out.
        return targets.find((candidate) => candidate.type === 'page') || null;
      } catch {
        return null;
      }
    });

    const ws = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => {
      const onAbort = () => {
        try { ws.close(); } catch { /* best effort */ }
        reject(signal.reason || new Error('aborted'));
      };
      if (signal.aborted) { onAbort(); return; }
      ws.onopen = () => { signal.removeEventListener('abort', onAbort); resolve(); };
      ws.onerror = () => { signal.removeEventListener('abort', onAbort); reject(new Error('CDP WebSocket connection failed')); };
      signal.addEventListener('abort', onAbort, { once: true });
    });

    client = createCdpClient(ws, signal);
    if (signal.aborted) {
      client.close(signal.reason || new Error('aborted'));
    } else {
      signal.addEventListener('abort', () => client.close(signal.reason || new Error('aborted')), { once: true });
    }

    await client.send('Page.enable');
    await client.send('Runtime.enable');
    await client.send('Log.enable');
    await client.send('Network.enable');

    // Page-error capture: registered before any navigation so boot-time
    // exceptions, console errors, and log errors all land in the gate.
    // Console "Failed to load resource" lines never name the URL, so keep a
    // requestId → URL table to attribute them (used by the upstream-noise
    // allowlist at the gate).
    const pageErrors = [];
    const urlByRequestId = new Map();
    client.on('Network.requestWillBeSent', ({ requestId, request }) => {
      if (request?.url) urlByRequestId.set(requestId, request.url);
    });
    client.on('Runtime.exceptionThrown', ({ exceptionDetails }) => {
      pageErrors.push(exceptionDetails.exception?.description || exceptionDetails.text);
    });
    client.on('Runtime.consoleAPICalled', ({ type, args }) => {
      if (type === 'error') pageErrors.push(args.map((arg) => arg.value ?? arg.description ?? '').join(' '));
    });
    client.on('Log.entryAdded', ({ entry }) => {
      if (entry.level !== 'error') return;
      const url = (entry.networkRequestId !== undefined && urlByRequestId.get(entry.networkRequestId)) || entry.url || '';
      pageErrors.push(url ? `${entry.text} :: ${url}` : entry.text);
    });

    // Deliberately NOT seeding localStorage['dsh.sessions.current'] with the
    // requested session: on this host the restored selection and the probe's own
    // navigation open the SAME session twice, the app releases the first session
    // reference while the right sidebar is still awaiting it, and the host logs
    // "Sidebar Session opening failed: ... is released" - a page error that turned
    // this probe red for a reason that had nothing to do with the plugin. Measured:
    // with a valid id the error appears, with an id that cannot be restored the
    // same drive produces zero errors. The scenario opens a session through the UI
    // instead, which is a single open path (and exercises the real drawer rows).
    await setViewport(client, 390, 844, true);
    await client.send('Page.navigate', { url: config.url });

    const waitForPageLoad = (label) => waitFor(label, config.timeoutMs, signal, async () => {
      try {
        const state = await client.evaluate(`({ ready: document.readyState === 'complete', href: location.href })`);
        if (!state.ready) return null;
        // Compare origin, not the literal URL: a raw-port navigation carrying
        // ?token=… is redirected to the bare origin once the launch-token
        // cookie is minted, so a startsWith() check on the full URL never
        // matches.
        return new URL(state.href).origin === new URL(config.url).origin ? state : null;
      } catch {
        return null;
      }
    });

    await waitForPageLoad('page load');

    await runCoreScenario(client, config, signal, pageErrors);

    // Optional/strict gitgraph integration gate; the core scenario has already
    // restored the narrow viewport with the drawer closed. The scenario closes
    // any popover it opens before returning.
    await runGitgraphScenario(client, config, signal);

    // Optional marketplace gate (DSH_PROBE_MARKET=1): drives drawer >
    // Settings > Plugin Market and asserts the cats-row geometry. Closes the
    // settings sheet before returning.
    if (config.marketScenario) {
      await runMarketScenario(client, config, signal);
    }
  } catch (error) {
    if (!(error instanceof ProbeFailure)) {
      fail('fatal', error instanceof Error ? error.message : String(error));
    }
  } finally {
    try {
      if (client) client.close();
    } catch (error) {
      console.error('teardown: close client failed:', error.message);
    }
    try {
      if (chrome && !chromeFailure) {
        if (!chromeExit) {
          chrome.kill('SIGTERM');
          const exited = once(chrome, 'exit').catch(() => {});
          const grace = new Promise((resolve) => setTimeout(resolve, CHROME_GRACE_MS));
          await Promise.race([exited, grace]);
          if (!chromeExit) {
            chrome.kill('SIGKILL');
            await exited;
          }
        }
      }
    } catch (error) {
      console.error('teardown: stop chromium failed:', error.message);
    }
    try {
      if (profileDir) await rm(profileDir, { recursive: true, force: true });
    } catch (error) {
      console.error('teardown: remove profile failed:', error.message);
    }
    process.removeListener('SIGINT', onSigint);
    process.removeListener('SIGTERM', onSigterm);
  }
}

try {
  await main();
} catch (error) {
  if (!(error instanceof ProbeFailure)) {
    fail('fatal', error instanceof Error ? error.message : String(error));
  }
}
process.exitCode = printSummary() > 0 ? 1 : 0;
