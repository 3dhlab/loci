import { test } from 'node:test'
import assert from 'node:assert/strict'
import { clipCard, clipSpeaker, findClipForTime, playbackClipTitle } from './clipCard.js'

const band = { video_id: 'v', speaker_label: 'Speaker A', start_ms: 0, end_ms: 2000 }
const clip = { id: 'x', title: 'Vessel clip 00:00:01-00:00:02', start_ms: 1000, end_ms: 2000 }
const page = { object: { id: 'vessel' }, playback: { video_id: 'v' }, citation_attribution_timeline: [band] }
test('only a fully covered clip receives a public speaker label', () => {
  assert.equal(clipSpeaker([band], 'v', 0, 2000), 'Speaker A')
  for (const rows of [
    [band, { ...band, start_ms: 1750, speaker_label: 'B' }],
    [{ ...band, end_ms: 1500 }], [{ ...band, video_id: 'other' }],
    [{ ...band, attribution_mode: 'withheld' }], [{ ...band, start_ms: 1100 }], [],
  ]) assert.equal(clipSpeaker(rows, 'v', 1000, 2000), '')
})
test('an edited title is valid only for the reviewed object, clip, recording and times', () => {
  const entry = { title: 'Form and use', video_id: 'v', start_ms: 1000, end_ms: 2000, attribution: 'review' }
  const card = override => clipCard(clip, 1, page, { vessel: { x: { ...entry, ...override } } }, 'Vessel')
  assert.equal(card().title, 'Form and use')
  assert.equal(card().speaker, '')
  assert.equal(card({ attribution: 'single' }).speaker, 'Speaker A')
  for (const change of [{ start_ms: 800 }, { end_ms: 2300 }, { video_id: 'other' }]) {
    assert.equal(card(change).title, 'Vessel')
    assert.equal(card(change).speaker, '')
  }
})

test('an explicitly selected overlapping clip keeps its ID within its half-open window', () => {
  const a = { id: 'a', start_ms: 100, end_ms: 2000 }
  const b = { id: 'b', start_ms: 105, end_ms: 1900 }
  const list = Object.freeze([a, b])
  assert.equal(findClipForTime(list, 105, 'b'), b)
  assert.equal(findClipForTime(list, 1899, 'b'), b)
  assert.equal(findClipForTime(list, 1900, 'b'), a)
  assert.equal(findClipForTime(list, 105, 'a'), a)
  assert.equal(findClipForTime(list, 105), a)
  assert.equal(findClipForTime(list, 2000, 'b'), null)
})

test('playback cites the reviewed topic instead of an earlier generated time range or a provisional speaker', () => {
  const original = { ...clip, title: 'Vessel clip 00:00:08-00:00:17' }
  const entry = { title: 'Reviewed interpretation', video_id: 'v', start_ms: 1000, end_ms: 2000,
    attribution: 'review', provisional_speaker_label: 'Unverified' }
  const annotation = { title: 'Vessel', related_clip_ids: ['intro', 'x'] }
  const title = (changes, version) => playbackClipTitle({ ...original, ...changes }, page, { vessel: { x: entry } }, annotation, version)
  assert.equal(title({}), 'Reviewed interpretation')
  assert.equal(title({}, 'Alternate cut'), 'Clip 2 · Alternate cut · Reviewed interpretation')
  assert.equal(title({ end_ms: 2100 }), 'Vessel')
  assert.equal(title({ video_id: 'different' }), 'Vessel')
})
