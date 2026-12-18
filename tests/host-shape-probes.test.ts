import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { deleteCapabilities } from '../src/delete-session.ts'

/**
 * Host-shape probe this plugin depends on, read structurally so the package
 * imports no harness code.
 *
 * Deletion: the delete flow unregisters live agents/sessions through
 * `store`/`detach`/`detachEntered` and reads `persistence.config.root`. All
 * exist on 0.2.2-alpha.2 but none is contractual, so the plugin asks once and
 * warns instead of discovering it as a silently zombie session.
 */

test('delete capabilities report the live-teardown faces', () => {
  const withFaces = deleteCapabilities({
    persistence: { config: { root: '/tmp/sessions' }, list: async () => [] },
    agents: { get: () => undefined, store: new Map(), detachEntered: () => {} },
    sessions: { get: () => undefined, flush: async () => true },
  })
  assert.deepEqual(withFaces, { storageRoot: true, liveTeardown: true })
})

test('a host without the private faces reports liveTeardown false', () => {
  const bare = deleteCapabilities({
    persistence: { config: { root: '/tmp/sessions' }, list: async () => [] },
    agents: { get: () => undefined },
    sessions: { get: () => undefined, flush: async () => true },
  })
  assert.deepEqual(bare, { storageRoot: true, liveTeardown: false })
})

test('a persistence backend without a public root reports storageRoot false', () => {
  const noRoot = deleteCapabilities({
    persistence: { list: async () => [] },
  })
  assert.equal(noRoot.storageRoot, false)
})
