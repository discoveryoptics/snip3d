import { Vector3 } from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'

const axis = new Vector3()

// Three r180 clamps polar angles even with unrestricted min/max settings.
// Consume the drag in camera space, then let OrbitControls handle pan, zoom
// and change events in a frame whose equator passes through the camera.
export class FreeOrbitControls extends OrbitControls {
  update(deltaTime) {
    const camera = this.object
    const delta = this._sphericalDelta
    if (delta.phi || delta.theta) {
      const radius = camera.position.distanceTo(this.target)
      axis.set(delta.phi, delta.theta, 0)
      const angle = axis.length()
      camera.rotateOnAxis(axis.normalize(), angle)
      camera.position.set(0, 0, radius).applyQuaternion(camera.quaternion).add(this.target)
      camera.up.set(0, 1, 0).applyQuaternion(camera.quaternion)
      delta.set(0, 0, 0)
    }
    this._quatInverse.copy(camera.quaternion)
    this._quat.copy(camera.quaternion).invert()
    return super.update(deltaTime)
  }
}
