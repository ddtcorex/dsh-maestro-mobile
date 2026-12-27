import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { isMultilineInsert } from '../src/client/effects/composer-multiline-insert.ts'

const insert = (data: string | null, over: Partial<InputEvent> = {}) =>
  ({ inputType: 'insertText', data, isTrusted: true, defaultPrevented: false, ...over })

test('text with a line break inside is rerouted, whichever break it uses', () => {
  assert.equal(isMultilineInsert(insert('L1\nL2')), true)
  assert.equal(isMultilineInsert(insert('L1\r\nL2')), true)
})

test('a lone \\n stays with the host: that is its own newline command', () => {
  assert.equal(isMultilineInsert(insert('\n')), false)
})

test('single-line text and an event without text are left alone', () => {
  assert.equal(isMultilineInsert(insert('xin')), false)
  assert.equal(isMultilineInsert(insert(null)), false)
})

test('only a trusted, unhandled insertText is rerouted', () => {
  assert.equal(isMultilineInsert(insert('a\nb', { inputType: 'insertFromPaste' })), false)
  assert.equal(isMultilineInsert(insert('a\nb', { isTrusted: false })), false)
  assert.equal(isMultilineInsert(insert('a\nb', { defaultPrevented: true })), false)
})

test('the client entry point installs the guard', () => {
  const entry = readFileSync(new URL('../src/client/index.tsx', import.meta.url), 'utf8')
  assert.match(entry, /installComposerMultilineInsert\(ctx\)/)
})
