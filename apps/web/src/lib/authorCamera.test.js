import assert from 'node:assert/strict'
import test from 'node:test'
import { Box3, PerspectiveCamera, Vector3 } from 'three'
import { fitObject, guidedOrbit } from './authorCamera.js'

const view = {position:[0,0,2], target:[0,0,0]}

test('a pin restores its authored direction and keeps the live orbit radius', () => {
  const camera = new PerspectiveCamera(45, 1, .01, 200)
  const current = new Vector3(0,0,.5)
  const move = guidedOrbit({position:[7,1,0], target:[0,1,0]}, new Vector3(), current, [0,1,0], camera)
  const { radius, phi, theta } = move.from
  const offset = new Vector3().setFromSphericalCoords(radius,phi+move.tilt,theta+move.turn)
  assert.ok(offset.distanceTo(new Vector3(.5,0,0)) < 1e-8)
  assert.deepEqual(move.pan.toArray(),[0,1,0])
  assert.deepEqual(current.toArray(),[0,0,.5])
})

test('a tight zoom keeps the selected point on screen and invalid angles fall back', () => {
  const camera = new PerspectiveCamera(45, .5, .01, 200)
  const move = guidedOrbit(view,new Vector3(),new Vector3(0,0,.2),[1,0,0],camera)
  assert.ok(move.pan.x > .96 && move.pan.x < 1)
  assert.equal(guidedOrbit({...view,position:view.target},new Vector3(),new Vector3(0,0,.2),[0,0,0],camera),null)
})

test('fit covers all corners of a tall, offset model on desktop and phone', () => {
  const box = new Box3(new Vector3(-.2,1.5,2),new Vector3(.2,4,2.1))
  for(const aspect of [.5, 2]) {
    const camera = new PerspectiveCamera(45,aspect,.01,200)
    const fit = fitObject(box,camera,view)
    camera.position.fromArray(fit.position)
    camera.lookAt(...fit.target)
    camera.updateMatrixWorld()
    for(const x of [box.min.x,box.max.x]) for(const y of [box.min.y,box.max.y]) for(const z of [box.min.z,box.max.z]) {
      const p = new Vector3(x,y,z).project(camera)
      assert.ok(Math.abs(p.x)<1 && Math.abs(p.y)<1 && Math.abs(p.z)<1)
    }
  }
})
