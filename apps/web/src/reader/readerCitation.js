import { buildFormattedEvidenceCitation, normalizeCitationAttribution } from '../lib/citationAttribution.js'
import { passageParticipantPairs } from './passage.js'

// Sharing uses one immutable interval. The playhead may already be in a different speaker's section.
export function readerCitation({ passage, timeline, objectTitle, collectionName, accessDate, formatClock }) {
  const { videoId, startMs, endMs, clipId, url, title, text } = passage
  // A playback position spans one millisecond. At an exact speaker change
  // only the interval starting at the boundary can own that millisecond.
  const until = endMs > startMs ? endMs : Number(startMs) + 1
  const pairs = passage.participantPairs ?? passageParticipantPairs(timeline, videoId, startMs, until)
  const held = passage.holdAttribution || (clipId && pairs.length > 1)
  const pair = !held && pairs.length === 1 ? pairs[0] : null
  const row = pair && timeline.find(entry => {
    if ((entry.video_id ?? entry.videoId) !== videoId) return false
    const first = Number(entry.start_ms ?? entry.startMs ?? entry.timestamp_ms ?? entry.timestampMs)
    const last = Number(entry.end_ms ?? entry.endMs ?? Infinity)
    if (last <= startMs || first >= until) return false
    const normalized = normalizeCitationAttribution(entry)
    return normalized.speakerLabel === pair.name && (normalized.recordedDateLabel || null) === pair.date
  })
  const author = normalizeCitationAttribution(row)
  const timeLabel = endMs > startMs ? formatClock(startMs) + '–' + formatClock(endMs) : formatClock(startMs)
  const note = held ? 'Clip speaker under review' : pairs.length > 1 ? 'Multiple timeline entries' : ''
  return {
    objectTitle, collectionName, accessDate, timeLabel, canonicalUrl: url, momentTitle: title,
    focusType: clipId ? 'Published clip' : text ? 'Transcript passage' : 'Recording',
    speakerLabel: author.speakerLabel, speakerAuthorName: author.speakerAuthorName,
    recordedDate: author.recordedDateLabel, apaRecordedDate: author.apaDateLabel,
    speakerDetail: note || author.detailSpeakerLabel, note,
  }
}

export function formatReaderCitation(style, record) {
  return buildFormattedEvidenceCitation(style, record)
}
