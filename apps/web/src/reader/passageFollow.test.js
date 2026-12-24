import test from 'node:test'
import assert from 'node:assert/strict'
import { displayedPassage, emptyHolds, passageHolds } from './passageFollow.js'

const first = { clipId: 'a', startMs: 20 }
const second = { clipId: 'b', startMs: 20 }
const apply = (state, type, selection) => passageHolds(state, { type, selection })

test('a new live clip wins immediately even when both edits start together', () => {
  assert.equal(displayedPassage(first, emptyHolds), first)
  assert.equal(displayedPassage(second, emptyHolds), second)
  assert.equal(displayedPassage(null, emptyHolds), null)
})

test('close nested citation, close reader, unpin and reset each release only their own scope', () => {
  let state = apply(emptyHolds, 'pin', first)
  state = apply(state, 'read', first)
  state = apply(state, 'cite', first)
  assert.equal(displayedPassage(second, state), first)
  state = apply(state, 'closeCite')
  assert.equal(displayedPassage(second, state), first)
  state = apply(state, 'closeRead')
  assert.equal(displayedPassage(second, state), first)
  assert.equal(displayedPassage(second, apply(state, 'unpin')), second)
  assert.deepEqual(apply(apply(state, 'read', first), 'reset'), emptyHolds)
})

test('the playback-only citation keeps its scope if a passage appears mid-copy', () => {
  const state = apply(emptyHolds, 'cite', null)
  assert.equal(displayedPassage(first, state), null)
  assert.equal(displayedPassage(second, apply(state, 'closeCite')), second)
})

test('only an explicit choice in a reader changes a held interpretation', () => {
  const state = apply(emptyHolds, 'pin', first)
  assert.equal(apply(state, 'changeReading', second), state)
  const changed = apply(apply(state, 'read', first), 'changeReading', second)
  assert.equal(changed.reading, second)
  assert.equal(changed.pinned, second)
  const unpinned = apply(apply(emptyHolds, 'read', first), 'changeReading', second)
  assert.equal(unpinned.pinned, null)
  assert.equal(displayedPassage(first, unpinned), second)
  assert.equal(displayedPassage(first, apply(unpinned, 'closeRead')), first)
})
