import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import semver from 'semver'

/**
 * Guards the DSH 0.3.x and 0.4.x peer and engine contract.
 *
 * The host's row gate evaluates peers with `includePrerelease: true`
 * (`unmetRequirements` in dsh-app-boot), so assert under the SAME semantics
 * as the gate: default semver only admits a prerelease when a comparator names
 * that identical `[major, minor, patch]` tuple. `engines.dsh` is a second gate
 * the peer check never sees, and cordis is a runtime peer the row gate never
 * reads.
 *
 * `DSH_HOST_VERSION` lets CI prove the same claim for another 0.3.x or 0.4.x
 * release without editing the file.
 */
const here = dirname(fileURLToPath(import.meta.url))
const manifest = JSON.parse(readFileSync(resolve(here, '../package.json'), 'utf8')) as {
  peerDependencies?: Record<string, string>
  peerDependenciesMeta?: Record<string, { optional?: boolean }>
  devDependencies?: Record<string, string>
  engines?: Record<string, string>
}

/** The DSH release this checkout is verified against. */
const HOST_RELEASE_UNDER_TEST = '0.4.0-rc.1'

/** The cordis build the host ships (a runtime peer, not a dsh package). */
const CORDIS_RELEASE_UNDER_TEST = '4.3.0'

const GATE_SEMANTICS = { includePrerelease: true } as const

/** The range every `@deepseek-ai/dsh-*` peer must declare. */
const DSH_PEER_RANGE = '>=0.3.0-0 <0.5.0-0'
const CORDIS_PEER_RANGE = '~4.2.0 || ~4.3.0'
const NODE_ENGINE = '^24.22.3 || >=26.13.1'

function dshPeers(): Array<[string, string]> {
  return Object.entries(manifest.peerDependencies ?? {}).filter(
    ([name]) => name === '@deepseek-ai/dsh' || name.startsWith('@deepseek-ai/dsh-'),
  )
}

test('declares at least one dsh peer (sanity: the guard would be vacuous otherwise)', () => {
  assert.ok(dshPeers().length > 0)
})

test('every dsh peer declares the 0.3.x and 0.4.x range with a 0.5 ceiling', () => {
  for (const [name, range] of dshPeers()) {
    assert.equal(range, DSH_PEER_RANGE, name)
    assert.match(range, /<\s*0\.5\.0-0/, `${name} must keep the 0.5 ceiling with the -0 suffix`)
  }
})

test('the range accepts the DSH release this plugin runs on', () => {
  for (const [name, range] of dshPeers()) {
    assert.equal(
      semver.satisfies(HOST_RELEASE_UNDER_TEST, range, GATE_SEMANTICS),
      true,
      `${name}: ${HOST_RELEASE_UNDER_TEST} must satisfy ${range}`,
    )
  }
})

test('the range accepts 0.3.x and 0.4.x and refuses 0.2 and the next minor line', () => {
  for (const [name, range] of dshPeers()) {
    assert.equal(semver.satisfies('0.3.0', range), true, `${name} must accept 0.3.0`)
    assert.equal(semver.satisfies('0.3.9', range), true, `${name} must accept 0.3.9`)
    assert.equal(semver.satisfies('0.3.0-rc.5', range, GATE_SEMANTICS), true, `${name} must accept 0.3.0-rc.5`)
    assert.equal(semver.satisfies('0.4.0-rc.1', range, GATE_SEMANTICS), true, `${name} must accept 0.4.0-rc.1`)
    assert.equal(semver.satisfies('0.4.0', range), true, `${name} must accept 0.4.0`)
    assert.equal(semver.satisfies('0.4.9', range), true, `${name} must accept 0.4.9`)
    assert.equal(semver.satisfies('0.5.0', range), false, `${name} must refuse 0.5.0`)
    assert.equal(semver.satisfies('0.5.0-alpha.1', range, GATE_SEMANTICS), false, `${name} must refuse 0.5.0-alpha.1`)
    assert.equal(semver.satisfies('0.2.2', range), false, `${name} must refuse 0.2.2`)
    assert.equal(semver.satisfies('0.2.3-alpha.4', range, GATE_SEMANTICS), false, `${name} must refuse 0.2.3-alpha.4`)
  }
})

test('the cordis peer declares ~4.2.0 || ~4.3.0 and accepts both host builds', () => {
  const range = manifest.peerDependencies?.['@deepseek-ai/cordis']
  assert.equal(range, CORDIS_PEER_RANGE)
  assert.equal(
    semver.satisfies(CORDIS_RELEASE_UNDER_TEST, range, { includePrerelease: true }),
    true,
    `cordis ${CORDIS_RELEASE_UNDER_TEST} must satisfy ${range}`,
  )
  assert.equal(semver.satisfies('4.2.1', range), true, 'cordis 4.2.1 must remain accepted')
  assert.equal(semver.satisfies('4.3.0', range), true, 'cordis 4.3.0 must be accepted')
  assert.equal(semver.satisfies('4.1.0', range), false, 'the previous cordis line is not claimed')
  assert.equal(semver.satisfies('4.4.0', range), false, 'the next cordis line is not claimed')
})

test('declares the DSH 0.3.x and 0.4.x engines', () => {
  assert.equal(manifest.engines?.dsh, DSH_PEER_RANGE)
  assert.equal(manifest.engines?.node, NODE_ENGINE)
})

test('the installed host version, when the environment names one, is accepted', (t) => {
  const fromEnv = process.env.DSH_HOST_VERSION?.trim()
  if (!fromEnv) {
    t.diagnostic('DSH_HOST_VERSION not set; the pinned release above is the only host checked')
    return
  }
  for (const [name, range] of dshPeers()) {
    assert.equal(
      semver.satisfies(fromEnv, range, GATE_SEMANTICS),
      true,
      `${name}: ${fromEnv} must satisfy ${range}`,
    )
  }
})

test('the devDependency used for type-checking matches the host release', () => {
  const range = manifest.devDependencies?.['@deepseek-ai/dsh-client-store']
  assert.ok(range, 'dsh-client-store devDependency must be declared')
  assert.equal(range, HOST_RELEASE_UNDER_TEST)
})

test('react is an optional peer so a peer-validating host cannot disable the plugin', () => {
  // React reaches the browser as a module the host serves; it is NOT a
  // node_modules entity inside this package. Keeping react in peerDependencies
  // documents the runtime contract; the meta flag stops the false negative.
  assert.equal(manifest.peerDependencies?.react, '^19.3.1', 'react stays a declared peer')
  assert.deepEqual(manifest.peerDependenciesMeta?.react, { optional: true })
})
