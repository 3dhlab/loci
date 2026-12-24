// SPDX-License-Identifier: Apache-2.0
// Pure functions shared by the model editor and the offline CLI.
const version = 'loci.annotation/v1'
const idPattern = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i
const matches = pattern => ({ test: value => typeof value === 'string' && pattern.test(value) })
const uuid = matches(idPattern)
const sha = matches(/^[a-f0-9]{64}$/i)
function check(ok, reason) {
  if (!ok) throw new Error(reason)
}
function keys(item, allowed, where) {
  check(item && typeof item === 'object' && !Array.isArray(item), where + ' must be an object')
  for (const field of Object.keys(item)) check(allowed.includes(field), where + ' has an unsupported field: ' + field)
}
const axes = ['x', 'y', 'z']
const number = value => value == null || String(value).trim() === '' ? NaN : Number(value)

// Count Unicode code points like PostgreSQL and Pydantic, including supplementary characters.
export function annotationTitleError(title) {
  if (typeof title !== 'string' || !title.trim()) return 'Annotation title is required.'
  return [...title].length > 255 ? 'Shorten the annotation title to 255 characters or fewer.' : ''
}

export function sequenceEntry(row, index) {
  return {
    video_id: row.video_id,
    speaker_label: row.speaker_label?.trim() || null,
    caption_language: row.caption_language?.trim() || null,
    start_ms: number(row.start_ms), end_ms: number(row.end_ms),
    clip_id: row.clip_id || null, transcript_segment_id: row.transcript_segment_id || null,
    label: row.label?.trim() || 'Clip ' + (index + 1),
  }
}

export function exportDraft(edit, model, videos) {
  check(model, 'Choose a model first.')
  const error = annotationTitleError(edit.title)
  check(!error, error)
  const playlist = (edit.playlist.length ? edit.playlist : [edit]).map(sequenceEntry)
  const recordings = Array.from(new Set(playlist.map(c => c.video_id)), id => {
    const video = videos.find(v => v.id === id)
    check(video, 'Choose a linked recording.')
    return { id, duration_ms: video.duration_ms, sha256: video.sha256_checksum }
  })
  const draft = {
    schema: version, object_id: model.object_id, model_id: model.id, model_sha256: model.sha256_checksum,
    title: edit.title.trim(), description: edit.description || '',
    point: axes.map(axis => number(edit['point_' + axis])),
    normal: axes.every(axis => !String(edit['normal_' + axis] ?? '').trim()) ? null :
      axes.map(axis => number(edit['normal_' + axis])),
    recordings, playlist,
  }
  validateDraft(draft)
  return draft
}

export function validateDraft(d, workspace) {
  keys(d, ['schema','object_id','model_id','model_sha256','title','description','point','normal','recordings','playlist'], 'Draft')
  check(d.schema === version, 'Expected ' + version)
  check(uuid.test(d.object_id) && uuid.test(d.model_id) && sha.test(d.model_sha256), 'Check the object, model and model checksum.')
  const error = annotationTitleError(d.title)
  check(!error, error)
  check(typeof d.description === 'string', 'Enter a text description (which may be empty).')
  const vector = v => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite)
  check(vector(d.point), 'Capture a point on the model.')
  check(d.normal === null || (vector(d.normal) && Math.hypot(...d.normal) > 0), 'Use three normal coordinates or null.')
  check(Array.isArray(d.recordings) && Array.isArray(d.playlist) && d.playlist.length, 'Include at least one recording and clip.')
  if (workspace) {
    const m = workspace.model
    check(m && m.object_id === d.object_id && m.id === d.model_id && m.sha256_checksum === d.model_sha256,
      'The object or model has changed. Recheck the placement.')
  }
  const sources = new Map()
  for (const source of d.recordings) {
    keys(source, ['id','duration_ms','sha256'], 'Recording')
    check(uuid.test(source.id) && !sources.has(source.id) && sha.test(source.sha256) &&
      Number.isSafeInteger(source.duration_ms) && source.duration_ms > 0, 'Use unique recording IDs, checksums and known durations.')
    sources.set(source.id, source)
    if (workspace) {
      const current = workspace.videos.find(v => v.id === source.id)
      check(current && current.sha256_checksum === source.sha256 && current.duration_ms === source.duration_ms,
        'A recording is missing or has changed. Check its timing.')
    }
  }
  const used = new Set()
  for (const [i, row] of d.playlist.entries()) {
    const name = 'Clip ' + (i + 1)
    keys(row, ['video_id','clip_id','transcript_segment_id','label','start_ms','end_ms','speaker_label','caption_language'], name)
    const source = sources.get(row.video_id)
    check(source, name + ' needs a declared recording.')
    used.add(row.video_id)
    check(Number.isSafeInteger(row.start_ms) && row.start_ms >= 0 && Number.isSafeInteger(row.end_ms) &&
      row.start_ms < row.end_ms && row.end_ms <= source.duration_ms, name + ' needs a valid range in whole milliseconds inside the recording.')
    check(typeof row.label === 'string' && row.label.trim() && row.label.length <= 255, name + ' needs a label of up to 255 characters.')
    for (const [key, max] of [['speaker_label', 255], ['caption_language', 64]]) {
      check(row[key] == null || (typeof row[key] === 'string' && row[key].length <= max), name + ' has an invalid ' + key)
    }
    for (const key of ['clip_id', 'transcript_segment_id']) {
      check(row[key] == null || (typeof row[key] === 'string' && uuid.test(row[key])), name + ' has an invalid ' + key)
    }
  }
  check(used.size === sources.size, 'Remove unused recordings from the draft.')
  return d
}

// An import always creates a new private annotation after explicit review.
export function createPlan(d, workspace) {
  validateDraft(d, workspace)
  const playlist = d.playlist.map(sequenceEntry)
  const { video_id, start_ms, end_ms, clip_id, transcript_segment_id } = playlist[0]
  const body = { title: d.title.trim(), description: d.description.trim() || null, video_id, start_ms, end_ms, clip_id, transcript_segment_id, playlist }
  axes.forEach((axis, i) => {
    body['point_' + axis] = d.point[i]
    body['normal_' + axis] = d.normal?.[i] ?? null
  })
  return { method: 'POST', path: '/api/v1/objects/' + d.object_id + '/model/annotations', body }
}
