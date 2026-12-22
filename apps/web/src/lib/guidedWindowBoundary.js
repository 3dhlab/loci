// Browser decoders disagree about the last few milliseconds of MP4 files.
// At the actual end of a recording the browser pauses before dispatching
// "ended". Wait for that event before starting a subsequent clip.
export function waitsForRecordingEnd(guided, durationMs) {
  const clip = guided.clips[guided.index]
  return Boolean(guided.active && clip && guided.index + 1 < guided.clips.length
    && Number.isFinite(durationMs) && durationMs > 0 && clip.endMs >= durationMs - 1)
}

// WebKit can deliver a frame from before a seek even to a newly registered
// callback. A stale frame must never select a passage or finish a new clip.
export function staleGuidedFrame(guided, frameMs, clockMs) {
  const clip = guided.clips[guided.index]
  if (!clip || !guided.active) return false
  if (frameMs < clip.startMs) return true
  if (clip.endMs != null && frameMs >= clip.endMs && clockMs < clip.endMs) return true
  // Overlapping edits can place the old frame inside the new window. Allow
  // the same 100 ms frame tolerance used by the boundary tracker below.
  return !guided.hasDecodedFrame && frameMs > clockMs + 100
}

// Mutates only the active window's frame history; callers own pause/seek/advance.
export function guidedWindowBoundary(guided, currentMs, durationMs, decoded = false) {
  const clip = guided.clips[guided.index]
  if (!clip || clip.endMs === null) return { finish: false }
  const fullDurationEnd = Number.isFinite(durationMs) && clip.endMs >= durationMs - 1
  if ((decoded || !guided.hasDecodedFrame) && currentMs >= clip.startMs && currentMs < clip.endMs) {
    const step = currentMs - guided.lastFrameMs
    if (decoded && step > 0 && step <= 100) guided.frameStepMs = step
    guided.lastFrameMs = currentMs
    if (decoded) guided.hasDecodedFrame = true
  }
  // A decoded frame is already on screen. Stop before the following frame
  // reaches the exclusive end, retaining this final frame within the window.
  const finish = currentMs >= clip.endMs || (
    decoded && !fullDurationEnd && currentMs >= clip.startMs
    && currentMs + (guided.frameStepMs || 1000 / 30) >= clip.endMs - 0.5
  )
  const lastInside = Number.isFinite(guided.lastFrameMs)
    && guided.lastFrameMs >= clip.startMs && guided.lastFrameMs < clip.endMs
    ? guided.lastFrameMs : Math.max(clip.startMs, clip.endMs - 1000 / 30)
  // A busy decoder can skip a long stretch, especially at high playback
  // rates. Never rewind to a stale frame or the start of the passage.
  const safeFrame = clip.endMs - lastInside > 100
    ? Math.max(clip.startMs, clip.endMs - (guided.frameStepMs || 1000 / 30))
    : lastInside
  return { finish, stopMs: fullDurationEnd ? durationMs : safeFrame }
}
