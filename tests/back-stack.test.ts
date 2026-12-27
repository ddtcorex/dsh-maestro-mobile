import assert from 'node:assert/strict'
import test from 'node:test'
import { createBackStack } from '../src/client/core/back-stack.ts'

/** A page with stacked layers, a real entry list, and timers the test fires by hand. */
function harness(initialState: unknown = null) {
  const entries: unknown[] = [initialState]
  let at = 0
  let timers: Array<{ id: number; run: () => void }> = []
  let nextId = 0
  const traversals: number[] = []
  const page = {
    layers: 0,
    closable: true,
    closed: 0,
    left: false,
    entryCount: () => at,
    traversals,
    /** Deliver every traversal the stack asked for, as the browser does later. */
    settle(): void {
      while (traversals.length > 0) page.move(traversals.shift() ?? 0)
    },
    move(delta: number): void {
      if (at + delta < 0) {
        page.left = true
        return
      }
      at = Math.min(entries.length - 1, at + delta)
      stack.onPop(entries[at])
    },
    fireTimers(): void {
      const due = timers
      timers = []
      for (const timer of due) timer.run()
    },
  }
  const stack = createBackStack({
    depth: () => page.layers,
    closeTop: () => {
      page.closed += 1
      if (page.closable) page.layers -= 1
    },
    history: {
      get state() {
        return entries[at]
      },
      pushState: (state: unknown) => {
        entries.splice(at + 1)
        entries.push(state)
        at += 1
      },
      go: (delta = 0) => {
        traversals.push(delta)
      },
    },
    setTimer: (run) => {
      nextId += 1
      timers.push({ id: nextId, run })
      return nextId
    },
    clearTimer: (id) => {
      timers = timers.filter((timer) => timer.id !== id)
    },
  })
  return { page, stack }
}

test('back closes one layer at a time and leaves the page only when none is open', () => {
  const { page, stack } = harness()
  page.layers = 1
  stack.sync()
  page.layers = 2
  stack.sync()
  page.move(-1)
  stack.sync()
  assert.deepEqual([page.layers, page.left], [1, false])
  page.move(-1)
  stack.sync()
  assert.deepEqual([page.layers, page.left], [0, false])
  page.move(-1)
  assert.equal(page.left, true)
})

test('a layer closed by a tap gives its entry back without closing anything else', () => {
  const { page, stack } = harness()
  page.layers = 2
  stack.sync()
  page.layers = 0
  stack.sync()
  page.settle()
  assert.deepEqual([page.entryCount(), page.closed], [0, 0])
})

test('swapping one layer for another touches no history', () => {
  const { page, stack } = harness()
  page.layers = 1
  stack.sync()
  // Drawer closes and a panel opens in the same commit.
  stack.sync()
  assert.deepEqual([page.entryCount(), page.traversals.length], [1, 0])
})

test('no entry is pushed while an entry is still being given back', () => {
  const { page, stack } = harness()
  page.layers = 1
  stack.sync()
  page.layers = 0
  stack.sync()
  page.layers = 1
  stack.sync()
  assert.equal(page.entryCount(), 1)
  page.settle()
  page.fireTimers()
  assert.deepEqual([page.entryCount(), page.closed], [1, 0])
})

test('a layer that is still leaving the DOM is not armed again', () => {
  const { page, stack } = harness()
  page.layers = 1
  page.closable = false
  stack.sync()
  page.move(-1)
  stack.sync()
  assert.equal(page.entryCount(), 0)
})

test('a layer that refuses to close is armed again, so the next back still reaches it', () => {
  const { page, stack } = harness()
  page.layers = 1
  page.closable = false
  stack.sync()
  page.move(-1)
  page.fireTimers()
  assert.equal(page.entryCount(), 1)
  page.move(-1)
  assert.deepEqual([page.closed, page.left], [2, false])
})

test('forward onto a spent entry closes nothing and is given back', () => {
  const { page, stack } = harness()
  page.layers = 1
  stack.sync()
  page.move(-1)
  stack.sync()
  page.move(1)
  page.settle()
  assert.deepEqual([page.entryCount(), page.closed], [0, 1])
})

test('entries left over from before a reload are given back', () => {
  const { page, stack } = harness()
  page.layers = 1
  stack.sync()
  const leftover = harness({ mobileBackDepth: 1 })
  leftover.stack.sync()
  assert.deepEqual(leftover.page.traversals, [-1])
})

test('a frame that refuses pushState leaves the page alone', () => {
  const stack = createBackStack({
    depth: () => 1,
    closeTop: () => assert.fail('nothing was armed'),
    history: { state: null, pushState: () => { throw new Error('denied') }, go: () => assert.fail('nothing to give back') },
    setTimer: () => 0,
    clearTimer: () => {},
  })
  assert.doesNotThrow(() => stack.sync())
})

test('disposing gives every entry back', () => {
  const { page, stack } = harness()
  page.layers = 2
  stack.sync()
  stack.dispose()
  assert.deepEqual(page.traversals, [-2])
})
