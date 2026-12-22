// Apply an editorial decision only to its exact reviewed playlist. Any change
// in object, source, order or timing restores the ordinary sequence.
export function reviewedAlternative(rules, page, annotation, clipMap) {
  const ids = annotation?.related_clip_ids
  if (!Array.isArray(ids) || !ids.length || !Array.isArray(rules)) return null
  return rules.find(rule =>
    rule.object_id === page?.object?.id &&
    rule.annotation_id === annotation.id &&
    rule.video_id === page?.playback?.video_id &&
    rule.alternate_id !== rule.preferred_id &&
    ids.includes(rule.alternate_id) && ids.includes(rule.preferred_id) &&
    Array.isArray(rule.clips) && rule.clips.length === ids.length &&
    rule.clips.every((expected, i) => {
      const clip = clipMap.get(ids[i])
      return clip && expected.id === ids[i] && clip.id === expected.id &&
        (clip.video_id ?? page.playback.video_id) === rule.video_id &&
        clip.start_ms === expected.start_ms && clip.end_ms === expected.end_ms
    })
  ) || null
}

export function guidedClipIds(ids, rule) {
  return rule ? ids.filter(id => id !== rule.alternate_id) : ids
}

export function versionLabel(id, rule) {
  if (!rule) return ''
  if (id === rule.alternate_id) return 'Alternate cut'
  if (id === rule.preferred_id) return 'Complete opening'
  return ''
}
