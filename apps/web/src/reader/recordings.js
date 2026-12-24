// Resolve public metadata once. Only the chosen video needs to load.
function requireMatch(ok) {
  if (!ok) throw new Error('Recording details do not match this object. Reload to try again.')
}

const identified = value => typeof value === 'string' && Boolean(value.trim())
const within = (ms, duration) => Number.isSafeInteger(ms) && ms >= 0 && (duration == null || ms <= duration)

function validateRecording(row, id, page, streams) {
  const media = row?.playback
  const duration = media?.duration_ms
  requireMatch(row?.object?.id === page.object.id && row.focus?.object_id === page.object.id &&
    row.focus.video_id === id && row.model?.model_url === page.model.model_url &&
    media?.video_id === id && identified(media.video_stream_url) && !streams.has(media.video_stream_url.trim()))
  requireMatch(duration == null || (Number.isSafeInteger(duration) && duration >= 0))
  for (const ms of [media.seek_ms, media.window_start_ms, media.window_end_ms,
    row.focus.seek_ms, row.focus.start_ms, row.focus.end_ms]) {
    if (ms != null) requireMatch(within(ms, duration))
  }
  const transcript = row.transcript ?? { video_id: id, segments: [] }
  requireMatch(transcript.video_id === id && Array.isArray(transcript.segments))
  requireMatch(Array.isArray(row.clips) && row.clips.length === page.clips.length)
  const index = new Map(row.clips.map(c => [c.id, c]))
  requireMatch(index.size === page.clips.length && page.clips.every(c => {
    const match = index.get(c.id)
    return identified(c.id) && match && match.video_id === c.video_id &&
      match.start_ms === c.start_ms && match.end_ms === c.end_ms &&
      (c.video_id !== id || (within(c.start_ms, duration) && within(c.end_ms, duration) && c.end_ms > c.start_ms))
  }))
  const bands = (row.citation_attribution_timeline ?? []).filter(b => b.video_id === id)
  return { source: { playback: media, transcript, citation_attribution: row.citation_attribution }, bands }
}

// An annotation can start with a standalone range and list other clips as
// choices. A cached selection must not override that range on entry.
function resolveOpening(page) {
  const pin = page.selected_annotation
  if (!pin?.related_clip_ids?.length || !['annotation', 'default'].includes(page.focus?.source)) return page
  if (page.clips?.some(c => pin.related_clip_ids.includes(c.id) && matchesOpening(pin, c))) return page
  return { ...page, rangeLanding: true, focus: { ...page.focus, clip_id: null }, selected_clip: null }
}

export async function withRecordings(page, fetchRecording) {
  const clips = page?.clips || []
  const pins = page?.annotations || []
  const pinIds = pins.map(pin => pin.video_id).filter(identified)
  if (!pinIds.length && clips.every(c => c.video_id == null)) return resolveOpening(page)
  const initial = page.playback?.video_id
  requireMatch(identified(page.object?.id) && identified(page.model?.model_url) &&
    identified(initial) && clips.every(c => identified(c.video_id)))
  for (const selected of [page.focus?.clip_id, page.selected_clip?.id]) {
    if (selected != null) requireMatch(clips.some(c => c.id === selected && c.video_id === initial))
  }
  const recordings = new Map()
  const streams = new Set()
  const timeline = []
  function add(row, id) {
    const { source, bands } = validateRecording(row, id, page, streams)
    streams.add(source.playback.video_stream_url.trim())
    recordings.set(id, source)
    timeline.push(...bands)
  }

  // The landing recording may have no published clips. Reserve its stream first.
  add(page, initial)
  // A range-only recording also needs to be reachable from a direct clip link.
  const ids = new Set([...clips.map(c => c.video_id), ...pinIds])
  ids.delete(initial)
  for (const id of ids) {
    try {
      add(await fetchRecording(id), id)
    } catch {
      // A failed or mismatched alternate must never play on the current clock.
      continue
    }
  }
  const selected = page.selected_annotation
  const isOpening = selected && ['annotation', 'default'].includes(page.focus.source)
  if (isOpening && selected.video_id != null) requireMatch(selected.video_id === initial)
  // Older servers identify the opening recording only through the resolved focus.
  const opening = isOpening && !selected.video_id ? { ...selected, video_id: initial } : selected
  const annotations = opening === selected ? pins : pins.map(pin => pin.id === opening.id ? opening : pin)
  const result = resolveOpening({ ...page, ...recordings.get(initial), recordings, citation_attribution_timeline: timeline,
    annotations, selected_annotation: opening, rangeLanding: false })
  if (recordings.size === ids.size + 1) return result

  const available = clips.filter(c => recordings.has(c.video_id))
  const allowed = new Set(available.map(c => c.id))
  // Keep a verified range when its alternate fails. Never seek a missing source on another clock.
  function availablePin(pin) {
    if (pin?.video_id && !recordings.has(pin.video_id)) return null
    if (!pin?.related_clip_ids?.length) return pin
    const related = pin.related_clip_ids.filter(id => allowed.has(id))
    return related.length || pin.video_id ? { ...pin, related_clip_ids: related } : null
  }
  return { ...result, clips: available, annotations: annotations.map(availablePin).filter(Boolean),
    selected_annotation: availablePin(opening),
    recordingNotice: 'Some recordings are unavailable. Other recordings still play.' }
}

export function matchesOpening(pin, clip) {
  // Single-recording responses omit video IDs, but still carry exact bounds.
  return (pin.video_id == null || clip.video_id === pin.video_id) &&
    clip.start_ms === pin.start_ms && clip.end_ms === pin.end_ms
}

export function annotationClip(pin, clipMap) {
  return (pin?.related_clip_ids || []).map(id => clipMap.get(id))
    .find(clip => clip && matchesOpening(pin, clip))
}

export function currentRecording(page, clip) {
  return !page?.recordings || !clip || page.playback.video_id === clip.video_id
}

export function recordingPage(page, videoId, start) {
  const source = page.recordings.get(videoId)
  requireMatch(source && within(start, source.playback.duration_ms))
  // Keep the object, geometry, annotations and authored order by reference.
  return { ...page, ...source, switched: true, rangeLanding: false, selected_annotation: null, selected_clip: null,
    focus: { source: 'video', object_id: page.object.id, video_id: videoId, seek_ms: start, start_ms: start },
    playback: { ...source.playback, seek_ms: start, window_start_ms: start, window_end_ms: source.playback.duration_ms ?? null } }
}
