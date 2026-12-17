import test from 'node:test'
import assert from 'node:assert/strict'
import { OrthographicCamera, Vector3 } from 'three'
import { FreeOrbitControls } from '../src/free-orbit.js'

test('Vertical rotation crosses both Z poles in either direction without moving the pivot', () => {
  const camera = new OrthographicCamera()
  const controls = new FreeOrbitControls(camera)
  const center = new Vector3(3, 7, -11)
  controls.target.copy(center)
  camera.position.copy(center).add(new Vector3(0, -10, 0))
  camera.up.set(0, 0, 1)
  camera.lookAt(center)
  controls.update()
  const initial = camera.quaternion.clone()

  for (const sign of [1, -1]) {
    for (let step = 1; step <= 8; step++) {
      controls._rotateUp(sign * Math.PI / 2)
      controls.update()
      const angle = sign * step * Math.PI / 2
      const offset = new Vector3(0, -10 * Math.cos(angle), 10 * Math.sin(angle))
      assert(camera.position.distanceTo(offset.clone().add(center)) < 1e-8)
      assert(camera.getWorldDirection(new Vector3()).distanceTo(offset.normalize().negate()) < 1e-8)
      assert(controls.target.distanceTo(center) < 1e-8)
    }
    assert(camera.quaternion.angleTo(initial) < 1e-6)
  }
})
