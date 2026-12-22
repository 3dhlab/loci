import assert from 'node:assert/strict'
import test from 'node:test'
import { ORBIT_DAMPING, readerFrameDamping } from './readerInertia.js'

test('reader keeps existing motion at standard or faster frame rates', () => {
  for (const delta of [1/60, 1/120, 0, NaN]) assert.equal(readerFrameDamping(delta), ORBIT_DAMPING)
})
test('low frame rates finish the same proportion of a drag in one second', () => {
  for (const hz of [4, 8, 15, 24, 30, 60]) {
    assert(Math.abs((1-readerFrameDamping(1/hz)) ** hz - (1-ORBIT_DAMPING) ** 60) < 1e-9)
  }
})
test('a sleeping tab cannot finish a large drag in a single jump', () => {
  assert(readerFrameDamping(90) < 0.82)
  assert.equal(readerFrameDamping(90), readerFrameDamping(1/3))
})
