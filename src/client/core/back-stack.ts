/**
 * One browser history entry per open layer, so the system back key closes the
 * top layer instead of leaving the page. DOM-free: the browser half lives in
 * effects/back-layers.ts.
 *
 * Every entry records its own depth in `history.state`, so the number of armed
 * entries is read back from the entry the browser landed on, never guessed. That
 * is what keeps Forward, a reload and a dropped event from leaving a stray entry
 * that swallows a later back press.
 */

/** `history.state` key holding how many layers were open at that entry. */
export const BACK_DEPTH_KEY = 'mobileBackDepth'

/** Longest wait for a closed layer to leave the DOM, or for our own traversal to land. */
const SETTLE_MS = 1200

/**
 * Pause between a traversal landing and the next push: an Android WebView drops
 * a `pushState` issued right after a same-document traversal (dsh-web-mobile,
 * measured 2026-10-20).
 */
const AFTER_TRAVERSAL_MS = 100

export interface BackStackOptions {
  /** How many layers are open now. */
  readonly depth: () => number
  /** Close the top layer; its DOM may leave later. */
  readonly closeTop: () => void
  readonly history: Pick<History, 'state' | 'pushState' | 'go'>
  readonly setTimer: (run: () => void, ms: number) => number
  readonly clearTimer: (id: number) => void
}

export interface BackStack {
  /** Match the armed entries to the open layers. */
  sync(): void
  /** Handle a `popstate`. */
  onPop(state: unknown): void
  /** Give every entry back. */
  dispose(): void
}

function depthOf(state: unknown): number {
  const depth = (state as Record<string, unknown> | null)?.[BACK_DEPTH_KEY]
  return typeof depth === 'number' ? depth : 0
}

/**
 * Build the entry bookkeeping.
 * @param options - the layer readers and the browser faces it drives.
 * @returns the stack; call `sync` whenever the layers may have changed.
 */
export function createBackStack(options: BackStackOptions): BackStack {
  const { depth, closeTop, history, setTimer, clearTimer } = options
  let armed = depthOf(history.state)
  /** Our own `history.go` is in flight; its popstate is not a back press. */
  let traversing = false
  /** Layer count when a back press closed one that is still in the DOM. */
  let closingFrom: number | null = null
  let timer: number | null = null

  const wait = (ms: number): void => {
    if (timer !== null) clearTimer(timer)
    timer = setTimer(() => {
      timer = null
      traversing = false
      closingFrom = null
      sync()
    }, ms)
  }

  const sync = (): void => {
    if (traversing) return
    const target = depth()
    if (closingFrom !== null) {
      if (target >= closingFrom) return
      closingFrom = null
    }
    if (target < armed) {
      traversing = true
      wait(SETTLE_MS)
      history.go(target - armed)
      return
    }
    while (armed < target) {
      try {
        const state = history.state as Record<string, unknown> | null
        history.pushState({ ...state, [BACK_DEPTH_KEY]: armed + 1 }, '')
      } catch {
        // A sandboxed frame refuses pushState: back keeps its browser meaning.
        return
      }
      armed += 1
    }
  }

  return {
    sync,
    onPop: (state) => {
      const landed = depthOf(state)
      if (traversing) {
        armed = landed
        wait(AFTER_TRAVERSAL_MS)
        return
      }
      const back = landed < armed
      armed = landed
      const open = depth()
      if (!back || open === 0) {
        sync()
        return
      }
      closingFrom = open
      wait(SETTLE_MS)
      closeTop()
    },
    dispose: () => {
      if (timer !== null) clearTimer(timer)
      if (armed > 0) history.go(-armed)
      armed = 0
    },
  }
}
