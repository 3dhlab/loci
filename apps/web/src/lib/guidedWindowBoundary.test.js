import test from 'node:test'
import assert from 'node:assert/strict'
import { guidedWindowBoundary, staleGuidedFrame, waitsForRecordingEnd } from './guidedWindowBoundary.js'
const guided = (start, end) => ({ clips: [{ startMs: start, endMs: end }], index: 0, lastFrameMs: start, frameStepMs: 1000 / 30 })
test('forward and backward seeks reject the previous displayed frame', () => {
  const earlier = { ...guided(2000, 4000), active: true }
  const later = { ...guided(6000, 9000), active: true }
  assert.ok(staleGuidedFrame(earlier, 6500, 2008))
  assert.ok(staleGuidedFrame(later, 2100, 6011))
  assert.equal(staleGuidedFrame(earlier, 2041, 2008), false)
  assert.equal(staleGuidedFrame(later, 6000, 6011), false)
})
test('overlap rejects a future frame after seeking while ordinary end frames still finish', () => {
  const state = { ...guided(2000, 8000), active: true }
  assert.ok(staleGuidedFrame(state, 7950, 2008))
  state.hasDecodedFrame = true
  assert.equal(staleGuidedFrame(state, 7967, 7955), false)
  assert.equal(staleGuidedFrame(state, 8005, 8001), false)
  assert.equal(staleGuidedFrame({ ...state, active: false }, 1500, 6400), false)
})
test('a nonterminal clip reaching the native duration must wait for ended across MP4 decoder rounding', () => {
  const state = { active: true, clips: [{ startMs: 183230, endMs: 198634 }, { startMs: 19210, endMs: 50557 }], index: 0 }
  for (const duration of [198615, 198616, 198634]) {
    assert.ok(waitsForRecordingEnd(state, duration))
    assert.equal(waitsForRecordingEnd({ ...state, active: false }, duration), false)
    assert.equal(waitsForRecordingEnd({ ...state, index: 1 }, duration), false)
  }
  assert.equal(waitsForRecordingEnd(state, 200000), false)
})
test('exclusive windows retain the last decoded frame before the next chapter', () => {
  for (const [start, end] of [[0, 4000], [4000, 8000]]) {
    const state = guided(start, end)
    assert.equal(guidedWindowBoundary(state, start, 12000, true).finish, false)
    assert.equal(guidedWindowBoundary(state, end - 66.6667, 12000, true).finish, false)
    const result = guidedWindowBoundary(state, end - 33.3333, 12000, true)
    assert.equal(result.finish, true)
    assert.ok(result.stopMs >= start && result.stopMs < end)
    guidedWindowBoundary(state, end - 10, 12000)
    assert.equal(guidedWindowBoundary(state, end + 236, 12000).stopMs, result.stopMs)
  }
})
test('sequence reset uses the next window start and full final duration reaches 12 seconds', () => {
  const state = guided(8000, 12000)
  assert.equal(guidedWindowBoundary(state, 8000, 12000, true).finish, false)
  assert.equal(guidedWindowBoundary(state, 11966.6667, 12000, true).finish, false)
  assert.deepEqual(guidedWindowBoundary(state, 12000, 12000, true), { finish: true, stopMs: 12000 })
})
test('a long frame gap retains a position just inside the intended passage end', () => {
  const state = guided(42000, 94714)
  guidedWindowBoundary(state, 93381, 316683, true)
  const result = guidedWindowBoundary(state, 94802, 316683)
  assert.equal(result.finish, true)
  assert.ok(result.stopMs >= 94614 && result.stopMs < 94714)
})
test('coarse fallback recovers an interior frame after boundary overshoot', () => {
  const state = guided(4000, 8000)
  guidedWindowBoundary(state, 7983, 12000)
  assert.deepEqual(guidedWindowBoundary(state, 8236, 12000), { finish: true, stopMs: 7983 })
})
