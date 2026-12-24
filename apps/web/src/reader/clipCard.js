import { collapseWhitespace, normalizeCitationAttribution } from '../lib/citationAttribution.js'

// A citation identifies a point in playback. A card covers the entire clip.
// Require a single public band containing the whole interval, including gaps.
export function clipSpeaker(timeline, videoId, start, end) {
  if (!videoId || !Number.isFinite(start) || !Number.isFinite(end) || end <= start) return ''
  const matches = (timeline || []).filter(row =>
    row.video_id === videoId && row.start_ms < end && (row.end_ms == null || row.end_ms > start))
  if (matches.length !== 1) return ''
  const [row] = matches
  if (!Number.isFinite(row.start_ms) || row.start_ms > start || (row.end_ms != null && row.end_ms < end)) return ''
  return normalizeCitationAttribution(row).speakerLabel
}

export function clipCard(clip, index, page, titles, annotationTitle, version = '') {
  const startMs = Number(clip.start_ms)
  const endMs = Number(clip.end_ms)
  const videoId = clip.video_id || page.playback.video_id
  const entry = titles?.[page.object.id]?.[clip.id]
  const matched = entry && entry.video_id === videoId &&
    entry.start_ms === startMs && entry.end_ms === endMs
  const supplied = collapseWhitespace(clip.title)
  const fallback = /\bclip \d+:\d+:\d+-\d+:\d+:\d+$/i.test(supplied) ? '' : supplied
  const title = (matched && collapseWhitespace(entry.title)) || fallback || annotationTitle
  const speaker = entry && (!matched || entry.attribution !== 'single') ? ''
    : clipSpeaker(page.citation_attribution_timeline, videoId, startMs, endMs)
  const label = `Clip ${index + 1}${version ? ' · ' + version : ''}`
  return { id: clip.id, label, speaker, title, startMs, endMs }
}

// Derive the playback title from the same validated topic as the visible card.
// Generated timestamps can describe an earlier edit. The separate citation
// time field always comes from the selected window, and speaker data stays out.
export function playbackClipTitle(clip, page, titles, annotation, version = '') {
  if (!clip || !page?.object || !page?.playback) return ''
  const index = annotation?.related_clip_ids?.indexOf(clip.id) ?? -1
  const card = clipCard(clip, Math.max(index, 0), page, titles, annotation?.title, version)
  return version && index >= 0 ? `${card.label} · ${card.title || annotation.title}` : card.title
}


// A clip ID identifies a curatorial choice. The playback clock alone can
// match several clips, including identical recordings with shared passages.
export function findClipForTime(clips, currentMs, preferredId) {
  const contains = clip => currentMs >= clip.start_ms && currentMs < clip.end_ms
  if (!Array.isArray(clips)) return null
  const preferred = clips.find(clip => clip.id === preferredId)
  return (preferred && contains(preferred) ? preferred : clips.find(contains)) || null
}
