import test from 'node:test'
import assert from 'node:assert/strict'
import { readerCitation, formatReaderCitation } from './readerCitation.js'

const timeline = [
  { video_id: 'other', start_ms: 0, end_ms: 10000, speaker_label: 'Other recording' },
  { video_id: 'v', start_ms: 100, end_ms: 2500, speaker_label: 'First', session_date: '2025-03-01' },
  { video_id: 'v', start_ms: 2500, end_ms: 4500, speaker_label: 'Next' },
]
function record(changes = {}) {
  return readerCitation({
    passage: { videoId: 'v', clipId: 'clip', title: 'Carving', text: 'Full selected words',
      startMs: 250, endMs: 2499, url: 'https://example.com/reader?clip=clip', ...changes },
    timeline, objectTitle: 'Vessel', collectionName: 'Studio', accessDate: 'March 1, 2026', formatClock: String,
  })
}
test('the citation uses the same interval as the pin across a nearby speaker handoff', () => {
  for (const endMs of [2499, 2500]) {
    const data = record({endMs})
    assert.equal(data.speakerDetail, 'First')
    assert.equal(data.timeLabel, '250–' + endMs)
    for (const style of ['apa','chicago','harvard','mla']) {
      const text = formatReaderCitation(style,data)
      for (const value of ['First','Carving',data.timeLabel,data.canonicalUrl]) assert(text.includes(value))
      assert.doesNotMatch(text,/Next|Other recording|Full selected words|Excerpt:/)
    }
  }
})
test('held or overlapping clips stay neutral in the dialog and copied text', () => {
  for (const rec of [record({holdAttribution:true}),record({endMs:2501})]) {
    assert.equal(rec.speakerDetail, 'Clip speaker under review')
    for (const style of ['apa','chicago','harvard','mla']) {
      const text = formatReaderCitation(style, rec)
      assert.doesNotMatch(text,/Clip speaker under review|Full selected words/)
      assert.doesNotMatch(text,/First|Next|Other recording/)
    }
  }
})
test('a playback point uses only the current recording and exact speaker interval', () => {
  assert.equal(record({clipId:null,startMs:2500,endMs:2500}).speakerDetail,'Next')
  assert.equal(record({clipId:null,startMs:4500,endMs:4500}).speakerDetail,'Unavailable')
  assert.equal(record({clipId:null,videoId:'unknown'}).speakerDetail,'Unavailable')
})
