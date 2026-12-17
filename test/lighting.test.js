import test from 'node:test'
import assert from 'node:assert/strict'
import { Box3, Euler, Scene, OrthographicCamera, PerspectiveCamera, Texture, Vector3 } from 'three'
import { createLightRig } from '../src/lighting.js'

function lights(scene) {
  const active = []
  scene.traverseVisible((obj) => {
    if (obj.isLight) active.push(obj)
  })
  return active
}

test('Studio lights and their reflections stay in view space across camera replacements', () => {
  const scene = new Scene()
  const apply = createLightRig(scene)
  const initial = new OrthographicCamera()
  apply('blender', initial)
  const directions = lights(scene).map((o) => o.position.clone())
  assert.equal(directions.length, 4)
  for (const camera of [initial, new PerspectiveCamera()]) {
    for (const angles of [
      [0, 0, 0],
      [1.2, 0.3, 2.6],
      [Math.PI / 2, 0.8, 0],
      [-2, 0, Math.PI],
    ]) {
      camera.rotation.set(...angles)
      apply('blender', camera)
      const rotation = scene.environmentRotation
      const sampling = new Euler(-rotation.x, -rotation.y, -rotation.z)
      lights(scene).forEach((light, index) => {
        const world = light.getWorldPosition(new Vector3())
        const expected = directions[index]
        assert(
          world.clone().applyQuaternion(camera.quaternion.clone().invert()).distanceTo(expected) < 1e-6,
        )
        assert(world.applyEuler(sampling).distanceTo(expected) < 1e-6)
      })
    }
  }
})

test('Photo Booth leaves the environment fixed and switching back restores only the original lights', () => {
  const scene = new Scene()
  const apply = createLightRig(scene)
  const camera = new PerspectiveCamera()
  camera.rotation.set(0.6, 0.8, 1.4)
  apply('blender', camera)
  apply('fusion', camera)
  assert.equal(lights(scene).length, 0)
  assert.deepEqual(scene.environmentRotation.toArray().slice(0, 3), [0, 0, 0])
  camera.rotateX(1)
  apply('fusion', camera)
  assert.deepEqual(scene.environmentRotation.toArray().slice(0, 3), [0, 0, 0])
  apply('snip3d', camera)
  assert.deepEqual(
    lights(scene).map((light) => light.type),
    ['HemisphereLight', 'DirectionalLight'],
  )
  assert.equal(scene.environmentIntensity, 1)
})

test('The moon and canopy stay in view space as the assembly turns under them', () => {
  const scene = new Scene()
  const camera = new OrthographicCamera()
  const apply = createLightRig(scene)
  const bounds = new Box3(new Vector3(120, -52, 8), new Vector3(142, -42, 16))
  const mask = new Texture()
  apply('moonlight', camera, bounds, mask)
  const [sky, moon, rim] = lights(scene)
  assert(sky.isHemisphereLight && sky.position.y > 0)
  assert(moon.isSpotLight && moon.map === mask)
  assert(moon.color.b > moon.color.r && moon.color.r > 0.8)
  assert(rim.color.b >= rim.color.g)
  assert.deepEqual(moon.target.position, bounds.getCenter(new Vector3()))
  const projection = () => {
    scene.updateMatrixWorld(true)
    moon.shadow.updateMatrices(moon)
    return moon.shadow.matrix.clone()
  }
  const matrix = projection()
  for (const x of [bounds.min.x, bounds.max.x])
    for (const y of [bounds.min.y, bounds.max.y])
      for (const z of [bounds.min.z, bounds.max.z]) {
        const point = new Vector3(x, y, z).applyMatrix4(matrix)
        assert(point.toArray().every((v) => v > 0 && v < 1))
      }
  const center = bounds.getCenter(new Vector3())
  const offset = new Vector3(4, 2, -1)
  const surface = center.clone().add(offset)
  const uv = surface.clone().applyMatrix4(matrix)
  const direction = moon.getWorldPosition(new Vector3()).sub(center)
  for (const rotation of [
    [0, 1.3, 0],
    [0, 0, Math.PI / 2],
    [Math.PI / 2, 0, Math.PI],
    [1.1, 0.3, 2.2],
  ]) {
    camera.rotation.set(...rotation)
    apply('moonlight', camera, bounds, mask, center)
    const rotated = projection()
    const beam = moon.getWorldPosition(new Vector3()).sub(center)
    assert(beam.distanceTo(direction.clone().applyQuaternion(camera.quaternion)) < 1e-8)
    // A point in the same view-space location sees the same part of the
    // canopy, while the original point on the model moves into a new patch.
    const fixed = offset.clone().applyQuaternion(camera.quaternion).add(center)
    assert(fixed.applyMatrix4(rotated).distanceTo(uv) < 1e-8)
    const moved = surface.clone().applyMatrix4(rotated)
    assert(Math.hypot(moved.x - uv.x, moved.y - uv.y) > 0.01)
  }
  assert.equal(scene.background, null)
  apply('fusion', camera)
  assert.equal(lights(scene).length, 0)
})
