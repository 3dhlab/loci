import { Spherical, Vector3 } from 'three'

// Keep the reader's orbit radius. Only explicit author marks supply an angle.
// Legacy camera snapshots may contain an out-of-date zoom or a clipped target.
export function guidedOrbit(view, target, offset, point, camera) {
  const focus = new Vector3(...view.target)
  const axis = new Vector3(...view.position).sub(focus)
  if (axis.lengthSq() < 1e-16 || !offset.lengthSq()) return null
  const from = new Spherical().setFromVector3(offset)
  const to = new Spherical().setFromVector3(axis).makeSafe()
  const delta = to.theta - from.theta
  const turn = Math.atan2(Math.sin(delta), Math.cos(delta))
  // A reader zoomed in further than the author may otherwise miss the pin.
  const back = new Vector3().setFromSpherical(to).normalize()
  const right = new Vector3(back.z, 0, -back.x).normalize()
  const up = back.clone().cross(right)
  const relative = new Vector3(...point).sub(focus)
  const depth = from.radius - relative.dot(back)
  if (depth <= camera.near) focus.set(...point)
  else {
    const limit = depth * Math.tan(camera.getEffectiveFOV() * Math.PI / 360) * 0.78
    for (const [direction, bound] of [[right, limit * camera.aspect], [up, limit]]) {
      const amount = relative.dot(direction)
      focus.addScaledVector(direction, Math.sign(amount) * Math.max(0, Math.abs(amount) - bound))
    }
  }
  return { target, offset, pan: focus.sub(target), turn, from, tilt: to.phi - from.phi }
}

export function fitObject(bounds, camera, opening) {
  if (!bounds || bounds.isEmpty()) return null
  const center = bounds.getCenter(new Vector3())
  const half = camera.getEffectiveFOV() * Math.PI / 360
  const angle = Math.min(half, Math.atan(Math.tan(half) * camera.aspect))
  const radius = bounds.getSize(new Vector3()).length() / 2
  if (!radius || !(angle > 0)) return null
  const direction = opening
    ? new Vector3(...opening.position).sub(new Vector3(...opening.target))
    : new Vector3(2.8, 2.2, 2.8)
  if (direction.lengthSq() < 1e-16) direction.set(0, 0, 1)
  const position = direction.setLength(1.06 * radius / Math.sin(angle)).add(center)
  return { position: position.toArray(), target: center.toArray() }
}
