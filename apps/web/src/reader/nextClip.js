// Use the annotation's authored order, including jumps back in the recording.
// Two edits of one passage occupy a single step of the guided sequence.
export function nextClipId(windows, activeId, alternative) {
  if (!activeId) return ''
  const stepId = activeId === alternative?.alternate_id ? alternative.preferred_id : activeId
  const index = windows.findIndex(window => window.id === stepId)
  return index < 0 ? '' : windows[index + 1]?.id || ''
}
