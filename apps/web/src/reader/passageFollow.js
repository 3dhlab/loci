// A hold controls what is being read. Playback keeps its own live selection.
// Closing a nested citation must leave the containing passage and any pin intact.
export const emptyHolds = { pinned: null, reading: null, citing: null }

export function passageHolds(state, action) {
  const { type, selection } = action
  switch (type) {
    case 'pin': return { ...state, pinned: selection }
    case 'unpin': return { ...state, pinned: null }
    case 'read': return { ...state, reading: selection }
    case 'closeRead': return { ...state, reading: null }
    case 'cite': return { ...state, citing: { selection } }
    case 'closeCite': return { ...state, citing: null }
    case 'changeReading':
      // Only an explicit choice inside the open reader can replace its text.
      return selection && state.reading
        ? { ...state, reading: selection, pinned: state.pinned ? selection : null }
        : state
    case 'reset': return emptyHolds
    default: return state
  }
}

export function displayedPassage(live, holds) {
  if (holds.citing) return holds.citing.selection
  return holds.reading || holds.pinned || live
}
