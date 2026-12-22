// Resolve alternate public metadata once. Loading a recording never downloads
// its video until the user chooses it. Single-recording pages keep their API.
function requireMatch(ok) {
  if (!ok) throw new Error('Recording details do not match this object. Reload to try again.')
}

export async function withRecordings(page, fetchRecording) {
  const clips = page?.clips || []
  if (!clips.some(c => c.video_id)) return page
  const ids = new Set(clips.map(c => c.video_id))
  const initial = page.playback.video_id
  requireMatch(ids.has(initial) && [...ids].every(id => typeof id === 'string' && id.trim()))
  const selected = page.focus?.clip_id || page.selected_clip?.id
  if (selected) requireMatch(clips.some(c => c.id === selected && c.video_id === initial))
  const recordings = new Map()
  const streams = new Set()
  const timeline = []
  for (const id of ids) {
    const row = id === initial ? page : await fetchRecording(id)
    const media = row?.playback
    requireMatch(row?.object?.id === page.object.id && row?.focus?.object_id === page.object.id &&
      row.focus.video_id === id && row.model?.model_url === page.model?.model_url &&
      media?.video_id === id && media.video_stream_url && !streams.has(media.video_stream_url) &&
      row.transcript?.video_id === id && Array.isArray(row.transcript.segments))
    const index = new Map(row.clips?.map(c => [c.id, c]))
    requireMatch(index.size === clips.length && clips.every(c => {
      const match = index.get(c.id)
      return match && match.video_id === c.video_id && match.start_ms === c.start_ms &&
        match.end_ms === c.end_ms && c.start_ms >= 0 && c.end_ms > c.start_ms &&
        (c.video_id !== id || c.end_ms <= media.duration_ms)
    }))
    const bands = row.citation_attribution_timeline || []
    timeline.push(...bands.filter(b => b.video_id === id))
    streams.add(media.video_stream_url)
    recordings.set(id, { playback: media, transcript: row.transcript, citation_attribution: row.citation_attribution })
  }
  return { ...page, recordings, citation_attribution_timeline: timeline }
}

export function currentRecording(page, clip) {
  return !page?.recordings || !clip || page.playback.video_id === clip.video_id
}

export function recordingPage(page, videoId, start) {
  const source = page.recordings.get(videoId)
  requireMatch(source && start >= 0 && start <= source.playback.duration_ms)
  // Keep the object, geometry, annotations and authored order by reference.
  return { ...page, ...source, switched: true, selected_annotation: null, selected_clip: null,
    focus: { source: 'video', object_id: page.object.id, video_id: videoId, seek_ms: start, start_ms: start },
    playback: { ...source.playback, seek_ms: start, window_start_ms: start, window_end_ms: source.playback.duration_ms } }
}
