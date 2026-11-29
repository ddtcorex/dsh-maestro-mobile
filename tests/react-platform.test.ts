import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { describe, it } from 'node:test'
import { fileURLToPath } from 'node:url'

/**
 * Guards the client platform this package compiles against.
 *
 * DSH 0.2.3-alpha.3 runs the Web client on React 19.3 and no longer supports React 18
 * (upgrade guide `v0.2.3-alpha.2/react-19-client-runtime`): client plugins receive React 19
 * from the browser module table, and `react`, `react-dom` and the `react/jsx-runtime` stay
 * external in the browser build. The runtime agreement is therefore invisible in the bundle:
 * a plugin left on `@types/react` 18 keeps typechecking green while the code it compiles is
 * never exercised against the React the host ships.
 *
 * This package declares React as a client peer rather than a devDependency, so the peer range
 * is the half that has to move: a `^18` peer tells the host it cannot be satisfied by the React
 * the runtime now ships. The type packages stay here as devDependencies.
 *
 * Structural on purpose, like the peer-range test: no semver dependency, no comparator to get
 * subtly wrong.
 */
const here = dirname(fileURLToPath(import.meta.url))
const manifest = JSON.parse(readFileSync(resolve(here, '../package.json'), 'utf8')) as {
  devDependencies?: Record<string, string>
  peerDependencies?: Record<string, string>
}

const REQUIRED_MAJOR = '19'

function range(source: Record<string, string> | undefined, name: string, section: string): string {
  const value = source?.[name]
  assert.equal(typeof value, 'string', `${name} must be declared in ${section}`)
  return String(value)
}

function majorOf(value: string): string {
  return value.replace(/^[\^~><=\s]+/, '').split('.')[0]
}

describe('client platform', () => {
  it('declares the React 19 peer the runtime ships', () => {
    const peer = range(manifest.peerDependencies, 'react', 'peerDependencies')
    assert.ok(peer.startsWith('^'), `react peer must use a caret range, got ${peer}`)
    assert.equal(majorOf(peer), REQUIRED_MAJOR, `react peer must be major ${REQUIRED_MAJOR}, got ${peer}`)
  })

  it('declares the matching React 19 type packages', () => {
    for (const name of ['@types/react', '@types/react-dom']) {
      const value = range(manifest.devDependencies, name, 'devDependencies')
      assert.ok(value.startsWith('~'), `${name} must use a tilde range, got ${value}`)
      assert.equal(majorOf(value), REQUIRED_MAJOR, `${name} must be major ${REQUIRED_MAJOR}, got ${value}`)
    }
  })

  it('keeps each type package on the same major as the peer it describes', () => {
    const peer = range(manifest.peerDependencies, 'react', 'peerDependencies')
    assert.equal(
      majorOf(range(manifest.devDependencies, '@types/react', 'devDependencies')),
      majorOf(peer),
    )
    assert.equal(
      majorOf(range(manifest.devDependencies, '@types/react-dom', 'devDependencies')),
      majorOf(peer),
    )
  })
})
