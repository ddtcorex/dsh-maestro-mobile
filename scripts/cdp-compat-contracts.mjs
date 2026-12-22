// Upstream contract scanner for dsh-maestro-mobile.
//
// Loads the live DSH Web page with touch emulation (the mobile branch must be
// armed), reads docs/upstream/compat-contracts.json, and reports HIT / MISS /
// SKIP for every contract:
//   - kind "marker": the selector must match at least one element;
//   - kind "hash":   the fragment must appear in some element's class list;
//   - kind "variable": the CSS custom property must resolve to a non-empty
//     value on <body>, where the theme presenter publishes the content axis;
//   - kind "interactive": the element must be hit-testable, i.e.
//     elementFromPoint at its centre resolves to it or a descendant. A rect-only
//     check cannot see a control that is clipped or masked away by an ancestor,
//     which is exactly how the header drawer toggle became untappable on
//     0.2.2-alpha.2 while every presence check still passed.
// A MISS on a contract with lazy:false fails the run (exit 1). A MISS on a
// lazy contract is reported as SKIP with the manual state that would reveal it,
// because that markup only exists in some states.
//
// Env: DSH_PROBE_URL (default http://127.0.0.1:3082/?token=…; the local server requires the launch-token sign-in),
//      DSH_PROBE_SESSION_ID (required — the session the page selects),
//      DSH_PROBE_CHROME (default chromium), DSH_PROBE_TIMEOUT_MS (default 30000),
//      DSH_CONTRACTS (default docs/upstream/compat-contracts.json).
import { spawn } from 'node:child_process'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import net from 'node:net'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const DEFAULT_CONTRACTS = resolve(HERE, '..', 'docs', 'upstream', 'compat-contracts.json')
const DEFAULT_URL = 'http://127.0.0.1:3082/'
const DEFAULT_TIMEOUT_MS = 30_000

function allocatePort() {
  return new Promise((resolvePort, reject) => {
    const server = net.createServer()
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address()
      server.close(() => resolvePort(port))
    })
    server.on('error', reject)
  })
}

const sleep = (ms) => new Promise((resolveSleep) => setTimeout(resolveSleep(ms)))

async function waitFor(label, timeoutMs, probe) {
  const deadline = Date.now() + timeoutMs
  for (;;) {
    const value = await probe()
    if (value) return value
    if (Date.now() > deadline) throw new Error(`timeout waiting for ${label}`)
    await sleep(120)
  }
}

function createCdpClient(ws) {
  let messageId = 0
  const pending = new Map()
  ws.onmessage = (event) => {
    const message = JSON.parse(event.data)
    if (!message.id) return
    const entry = pending.get(message.id)
    if (!entry) return
    pending.delete(message.id)
    if (message.error) entry.reject(new Error(JSON.stringify(message.error)))
    else entry.resolve(message.result)
  }
  const send = (method, params = {}) => new Promise((resolveSend, reject) => {
    const id = ++messageId
    pending.set(id, { resolve: resolveSend, reject })
    ws.send(JSON.stringify({ id, method, params }))
  })
  const evaluate = async (expression) => {
    const result = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
    if (result.exceptionDetails) throw new Error(JSON.stringify(result.exceptionDetails))
    return result.result.value
  }
  return { send, evaluate, close: () => { try { ws.close() } catch { /* best effort */ } } }
}

async function main() {
  const contractsPath = process.env.DSH_CONTRACTS || DEFAULT_CONTRACTS
  const manifest = JSON.parse(await readFile(contractsPath, 'utf8'))
  const url = process.env.DSH_PROBE_URL || DEFAULT_URL
  const sessionId = process.env.DSH_PROBE_SESSION_ID?.trim()
  if (!sessionId) throw new Error('DSH_PROBE_SESSION_ID is required')
  const timeoutMs = Number(process.env.DSH_PROBE_TIMEOUT_MS || DEFAULT_TIMEOUT_MS)

  const port = await allocatePort()
  const profileDir = await mkdtemp(join(homedir(), '.cache', 'dsh-mobile-contracts-'))
  const chrome = spawn(process.env.DSH_PROBE_CHROME || 'chromium', [
    '--headless=new',
    '--no-sandbox',
    '--disable-dev-shm-usage',
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${profileDir}`,
    'about:blank',
  ], { stdio: 'ignore' })

  let client = null
  const results = []
  try {
    const target = await waitFor('chrome target', timeoutMs, async () => {
      try {
        const response = await fetch(`http://127.0.0.1:${port}/json`)
        if (!response.ok) return null
        const targets = await response.json()
        return targets.find((candidate) => candidate.type === 'page') || null
      } catch {
        return null
      }
    })
    const ws = new WebSocket(target.webSocketDebuggerUrl)
    await new Promise((resolveOpen, reject) => {
      ws.onopen = resolveOpen
      ws.onerror = () => reject(new Error('CDP WebSocket connection failed'))
    })
    client = createCdpClient(ws)
    await client.send('Page.enable')
    await client.send('Runtime.enable')
    await client.send('Emulation.setDeviceMetricsOverride', {
      width: 390, height: 844, deviceScaleFactor: 2, mobile: true, hasTouch: true,
    })
    await client.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 })
    await client.send('Page.addScriptToEvaluateOnNewDocument', {
      source: `localStorage.setItem('dsh.sessions.current', ${JSON.stringify(JSON.stringify({ sessionId }))})`,
    })
    await client.send('Page.navigate', { url })

    await waitFor('mobile plugin boot', timeoutMs, async () => {
      try {
        return await client.evaluate(`document.querySelector('style[data-plugin="@ddtcorex/dsh-maestro-mobile"]') !== null
          && matchMedia('(pointer: coarse)').matches`)
      } catch {
        return false
      }
    })

    // Best effort: a cold boot lands on the hero screen, where the session
    // header renders with hideChrome and half of the contract list cannot
    // exist. Select a real session row, then close the drawer again.
    //
    // The open control is optional, not a precondition: on DSH 0.2.3-alpha.3 the
    // hero screen hides the session header, the plugin's toggle lives inside
    // that header, and its FAB only paints while a panel is open, so no opener
    // is visible on the hero at all. Measured 2026-11-29: the drive bailed out
    // with "no visible open control", 36 session-gated contracts stayed SKIP and
    // one non-lazy contract false-MISSed. A row click works from the off-canvas
    // drawer because React dispatches it whether or not the row is on screen.
    const openControl = await waitFor('an open control', timeoutMs, async () => {
      try {
        return await client.evaluate(`(() => {
          const control = document.querySelector('[data-mobile-nav="toggle"], [data-mobile-nav="fab"]')
          if (control === null) return null
          const rect = control.getBoundingClientRect()
          return rect.width > 0 && rect.height > 0 ? 'ready' : null
        })()`)
      } catch {
        return null
      }
    }).catch(() => null)
    if (openControl !== null) {
      await client.evaluate(`document.querySelector('[data-mobile-nav="toggle"], [data-mobile-nav="fab"]')?.click()`).catch(() => {})
      await sleep(400)
    }
    const picked = await waitFor('a session row to open', timeoutMs, async () => {
      try {
        return await client.evaluate(`(() => {
          const rows = [...document.querySelectorAll('[class*="_sessionRow"]')]
          const row = rows.find((candidate) => candidate.querySelector('button') !== null)
          if (row === undefined) return null
          row.click()
          return (row.textContent || '').trim().slice(0, 40)
        })()`)
      } catch {
        return null
      }
    }).catch(() => null)
    console.log(picked === null
      ? 'drive: no session row to open; session-gated contracts stay SKIP'
      : `drive: opened session "${picked}" (${openControl === null ? 'row click, no visible opener' : 'drawer'})`)
    // Let the conversation render, then close the drawer through the host's own
    // dimming layer so the scans read the on-screen header, not the overlay. The
    // plugin ships no backdrop (see tests/host-covered-features.test.ts).
    await waitFor('active conversation phase', timeoutMs, async () => {
      try {
        return await client.evaluate(`document.querySelector('[data-phase="active"]') !== null || document.querySelectorAll('[class*="_bubble"]').length > 0`)
      } catch {
        return false
      }
    }).catch(() => null)
    await client.evaluate(`document.querySelector('[data-sidebar-mask]')?.click()`).catch(() => {})
    await sleep(600)

    // Collect every class fragment on the page once, then test each needle.
    const fragments = await client.evaluate(`(() => {
      const out = new Set();
      for (const element of document.querySelectorAll('*')) {
        const list = element.classList;
        for (let i = 0; i < list.length; i++) out.add(list[i]);
      }
      return [...out];
    })()`)
    const fragmentBlob = fragments.join(' ')

    for (const contract of manifest.contracts) {
      let hit
      if (contract.kind === 'marker') {
        hit = await client.evaluate(`document.querySelector(${JSON.stringify(contract.needle)}) !== null`)
      } else if (contract.kind === 'variable') {
        // Read the computed value off <body>: that is where ThemePresenter
        // writes the content axis, and an unresolved var() would come back
        // empty — exactly the state that silently dead-ends the rule.
        const value = await client.evaluate(
          `getComputedStyle(document.body).getPropertyValue(${JSON.stringify(contract.needle)}).trim()`,
        )
        hit = typeof value === 'string' && value.length > 0
      } else if (contract.kind === 'interactive') {
        hit = await client.evaluate(`(() => {
          const element = document.querySelector(${JSON.stringify(contract.needle)})
          if (element === null) return false
          const rect = element.getBoundingClientRect()
          if (rect.width === 0 || rect.height === 0) return false
          const target = document.elementFromPoint(
            rect.left + rect.width / 2,
            rect.top + rect.height / 2,
          )
          return target !== null && (target === element || element.contains(target))
        })()`)
      } else {
        hit = fragmentBlob.includes(contract.needle)
      }
      if (hit) results.push({ status: 'HIT', contract })
      else results.push({ status: contract.lazy ? 'SKIP' : 'MISS', contract })
    }

    // Lazy contracts stay SKIP: their markup only exists in a state this
    // cold-start scan is not in (a drawer with rows, a row menu, Settings).
    // The drawer and row-menu anchors of the delete flow are exercised live by
    // `pnpm probe:session-delete`, which drives exactly those states.
  } finally {
    client?.close()
    chrome.kill('SIGKILL')
    await sleep(300)
    await rm(profileDir, { recursive: true, force: true, maxRetries: 3 }).catch(() => {})
  }

  for (const entry of results) {
    const { status, contract } = entry
    const state = contract.lazy && contract.state ? ` (state: ${contract.state})` : ''
    console.log(`${status} ${contract.id} [${contract.owner}] ${contract.needle}${status === 'SKIP' ? state : ''}`)
  }
  const misses = results.filter((entry) => entry.status === 'MISS').length
  const hits = results.filter((entry) => entry.status === 'HIT').length
  const skips = results.filter((entry) => entry.status === 'SKIP').length
  console.log(`SUMMARY hit=${hits} skip=${skips} miss=${misses}`)
  if (misses > 0) {
    console.log('MISS means an upstream contract this plugin relies on is gone: read the note for that entry and fix the rule before shipping.')
    console.log('An interactive MISS means the control exists but is clipped, masked, or covered: a tap at its centre never reaches it.')
  }
  process.exitCode = misses > 0 ? 1 : 0
}

await main()
