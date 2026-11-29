import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { followTarget } from '../src/client/core/follow-target.ts'

/** Minimal stand-in for the drawer column. */
const node = (connected: boolean) => ({ isConnected: connected })

describe('follow target', () => {
  it('keeps the captured node while it is still in the document', () => {
    const captured = node(true)
    let asked = 0
    const picked = followTarget(captured, () => {
      asked += 1
      return node(true)
    })
    assert.equal(picked.node, captured)
    assert.equal(picked.rebound, false)
    assert.equal(asked, 0, 'a live lookup per move sample would scan the document every frame')
  })

  it('rebinds to the live drawer once the host replaced the captured node', () => {
    // The host swaps the sidebar column's subtree when the drawer opens, so the
    // element captured at the arm can be detached two frames later; painting it
    // leaves the real drawer at its resting position for the rest of the stroke.
    const captured = node(false)
    const live = node(true)
    const picked = followTarget(captured, () => live)
    assert.equal(picked.node, live)
    assert.equal(picked.rebound, true)
  })

  it('reports nothing to paint when the drawer is gone', () => {
    const picked = followTarget(node(false), () => null)
    assert.equal(picked.node, null)
    assert.equal(picked.rebound, false)
  })

  it('rebinds from nothing to a drawer that appeared mid-stroke', () => {
    const live = node(true)
    const picked = followTarget(null, () => live)
    assert.equal(picked.node, live)
    assert.equal(picked.rebound, true)
  })
})
