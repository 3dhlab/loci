// OrbitControls normally consumes 8% of the remaining drag per frame.
// Match that 60 Hz response on slow scans. Bound one step after a suspended tab.
export const ORBIT_DAMPING = 0.08
export function readerFrameDamping(seconds) {
  if (!Number.isFinite(seconds) || seconds <= 1 / 60) return ORBIT_DAMPING
  return 1 - (1 - ORBIT_DAMPING) ** Math.min(20, seconds * 60)
}
