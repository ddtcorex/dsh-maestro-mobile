// CDP probe for the system back key (dsh-maestro-mobile).
//
// Every open layer must hold exactly one history entry: a back press closes the
// top layer only, and a layer closed by a tap gives its entry back. The probe
// opens each kind of layer, reads the armed depth from history.state, and
// presses back. It sends no message and changes no setting.
//
// Env: DSH_PROBE_URL (default http://127.0.0.1:3082/), DSH_PROBE_CHROME
//      (default chromium), DSH_PROBE_TIMEOUT_MS (default 30000).
// Exits 0 only when every check passes.
import { spawn } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import net from 'node:net'
import { homedir } from 'node:os'
import { join } from 'node:path'

const DEFAULT_URL = 'http://127.0.0.1:3082/'
const DEFAULT_TIMEOUT_MS = 30_000

const results = []
const report = (status, name, detail = '') => {
  results.push({ status, name, detail })
  console.log(`${status} ${name}${detail ? ` ${detail}` : ''}`)
}
const pass = (name, detail = '') => report('PASS', name, detail)
const fail = (name, detail = '') => report('FAIL', name, detail)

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

const sleep = (ms) => new Promise((resolveSleep) => setTimeout(resolveSleep, ms))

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

const STATE = `(() => {
  const shown = (selector) => [...document.querySelectorAll(selector)].some((e) => e.getClientRects().length > 0);
  const frame = document.querySelector('[data-mobile-nav="frame"]');
  return {
    drawer: frame !== null && !frame.hasAttribute('data-sidebar-collapsed'),
    panel: shown('[data-plugin-panel]'),
    detail: shown('[data-plugin-detail]'),
    settings: shown('[data-shortcut-modal="settings"]'),
    menu: shown('[role="menu"]'),
    commands: shown('[data-trigger-menu]'),
    depth: (history.state && history.state.mobileBackDepth) || 0,
  };
})()`

const REST = { drawer: false, panel: false, detail: false, settings: false, menu: false, commands: false, depth: 0 }

async function main() {
  const url = process.env.DSH_PROBE_URL || DEFAULT_URL
  const timeoutMs = Number(process.env.DSH_PROBE_TIMEOUT_MS || DEFAULT_TIMEOUT_MS)
  const port = await allocatePort()
  const profileDir = await mkdtemp(join(homedir(), '.cache', 'dsh-mobile-back-'))
  const chrome = spawn(process.env.DSH_PROBE_CHROME || 'chromium', [
    '--headless=new',
    '--no-sandbox',
    '--disable-dev-shm-usage',
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${profileDir}`,
    'about:blank',
  ], { stdio: 'ignore' })

  let client = null
  try {
    const target = await waitFor('chrome target', timeoutMs, async () => {
      try {
        const targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json()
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
    await client.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true })
    await client.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 })
    await client.send('Page.navigate', { url })

    /** Wait for the state, then make sure it holds: a late extra entry must not pass. */
    const expectState = async (name, wanted) => {
      let state = null
      const matches = async () => {
        state = await client.evaluate(STATE).catch(() => null)
        return state !== null && Object.entries(wanted).every(([key, value]) => state[key] === value)
      }
      const reached = await waitFor(name, 5000, matches).catch(() => false)
      if (reached) await sleep(300)
      if (reached && (await matches())) pass(name)
      else fail(name, `${JSON.stringify(state)} wanted ${JSON.stringify(wanted)}`)
    }
    const click = async (selector, text = '') => {
      const expression = `(() => {
        const wanted = ${JSON.stringify(text)};
        const element = [...document.querySelectorAll(${JSON.stringify(selector)})]
          .find((e) => e.getClientRects().length > 0 && e.textContent.trim().startsWith(wanted));
        if (element === undefined) return false;
        element.click();
        return true;
      })()`
      await waitFor(`${selector} ${text}`, 5000, () => client.evaluate(expression))
    }
    const back = () => client.evaluate('history.back()').catch(() => {})
    const openDrawer = () => click('button[aria-label="Open sidebar"]')
    const openAccountMenu = () => click('[class*="_sidebarCol"] button[aria-label="Account menu"]')
    const openSettings = async () => {
      await openAccountMenu()
      await waitFor('account menu', 5000, () => client.evaluate(`document.querySelector('[role="menuitem"]') !== null`))
      // Let the menu finish opening: a click in its first frames can be lost.
      await sleep(300)
      await click('[role="menuitem"]', 'Settings')
    }

    await waitFor('mobile plugin boot', timeoutMs, () =>
      client.evaluate(`document.querySelector('[data-mobile-nav="frame"]') !== null`).catch(() => false))
    await expectState('back.rest-holds-no-entry', REST)

    await openDrawer()
    await expectState('back.drawer-armed', { drawer: true, depth: 1 })
    await back()
    await expectState('back.closes-drawer', REST)

    await openDrawer()
    await expectState('back.drawer-armed-again', { drawer: true, depth: 1 })
    await click('[data-sidebar-mask]')
    await expectState('back.tap-close-gives-entry-back', REST)

    await openDrawer()
    await openAccountMenu()
    await expectState('back.menu-armed', { menu: true, drawer: true, depth: 2 })
    await back()
    await expectState('back.closes-menu-only', { menu: false, drawer: true, depth: 1 })

    await openSettings()
    await expectState('back.settings-armed', { settings: true, drawer: true, depth: 2 })
    await back()
    await expectState('back.closes-settings-only', { settings: false, drawer: true, depth: 1 })

    await click('[class*="panelRow"]', 'Plugins')
    await expectState('back.panel-armed', { panel: true, drawer: false, depth: 1 })
    await click('[data-plugin-panel] button[class*="_entry"]')
    await expectState('back.detail-armed', { panel: true, detail: true, depth: 2 })
    await back()
    await expectState('back.detail-returns-to-list', { panel: true, detail: false, depth: 1 })
    await back()
    await expectState('back.panel-returns-to-conversation', REST)

    await click('[data-composer-card] button[aria-haspopup="listbox"]')
    await expectState('back.commands-armed', { commands: true, depth: 1 })
    await back()
    await expectState('back.closes-commands', REST)

    // A real Escape goes to the top dialog alone, and its entry goes with it.
    await openDrawer()
    await openSettings()
    await expectState('escape.settings-open', { settings: true, drawer: true, depth: 2 })
    await client.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
    await expectState('escape.closes-settings-only', { settings: false, drawer: true, depth: 1 })
  } finally {
    client?.close()
    chrome.kill('SIGKILL')
    await sleep(300)
    await rm(profileDir, { recursive: true, force: true, maxRetries: 3 }).catch(() => {})
  }

  const failures = results.filter((entry) => entry.status === 'FAIL').length
  console.log(`SUMMARY pass=${results.filter((entry) => entry.status === 'PASS').length} fail=${failures}`)
  process.exitCode = failures > 0 ? 1 : 0
}

await main().catch((error) => {
  fail('fatal', error instanceof Error ? error.message : String(error))
  console.log(`SUMMARY pass=${results.filter((entry) => entry.status === 'PASS').length} fail=${results.filter((entry) => entry.status === 'FAIL').length}`)
  process.exitCode = 1
})
