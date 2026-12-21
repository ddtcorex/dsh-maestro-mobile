import { strict as assert } from 'node:assert'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as {
  name: string
  dependencies?: Record<string, string>
  peerDependencies?: Record<string, string>
  devDependencies?: Record<string, string>
}
const FOREIGN_DEP = /^@ddtcorex\/dsh-maestro-/

function srcFiles(dir: string): string[] {
  const out: string[] = []
  for (const name of readdirSync(dir)) {
    const full = join(dir, name)
    if (statSync(full).isDirectory()) out.push(...srcFiles(full))
    else out.push(full)
  }
  return out
}

test('depends on no other dsh-maestro package', () => {
  for (const section of ['dependencies', 'peerDependencies', 'devDependencies'] as const) {
    for (const key of Object.keys(pkg[section] ?? {})) {
      assert.doesNotMatch(key, FOREIGN_DEP, `${section}.${key}`)
    }
  }
})

test('imports no other dsh-maestro package anywhere under src/', () => {
  for (const file of srcFiles(join(root, 'src'))) {
    const text = readFileSync(file, 'utf8')
    for (const m of text.matchAll(/(?:from\s+|import\s*\(\s*|require\s*\(\s*)['"](@ddtcorex\/dsh-maestro-[^'"]+)['"]/g)) {
      const name = m[1].split('/').slice(0, 2).join('/')
      assert.equal(name, pkg.name, `${file} imports ${m[1]}`)
    }
  }
})
