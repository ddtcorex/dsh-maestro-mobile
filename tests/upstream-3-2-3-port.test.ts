import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')
const layout = read('src/client/styles/layout.css.ts')
const question = read('src/client/effects/question-fullscreen.ts')

// Two behaviours this plugin carries without the upstream visible-band shell:
// a composer row that should only be yielded in landscape, and a card lookup
// that should not walk the whole document on every mutation batch.

test('the question card lookup is scoped to the composer seat and cached', () => {
  assert.match(question, /seatCache/u, 'seat must be cached')
  assert.match(question, /cardCache/u, 'card must be cached')
  assert.match(
    question,
    /const cardOf = \(\): HTMLElement \| null => \{[\s\S]*?scope\.querySelector<HTMLElement>\(CARD_SELECTOR\)/u,
    'the card must be queried inside the seat, not the document',
  )
  // The document-wide query survives only as the fallback for a host whose
  // card is not inside the seat.
  const documentQueries = question.match(/document\.querySelector<HTMLElement>\(CARD_SELECTOR\)/gu) ?? []
  assert.equal(documentQueries.length, 1, 'exactly one document-wide fallback is allowed')
})
