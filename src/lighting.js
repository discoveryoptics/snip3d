import * as T from 'three'
import { canopyMask } from './canopy.js'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'

// Directions of Blender's four default Workbench lights, in view space.
// Intensities and tints are tuned for Three's physically based CAD materials.
const studioLights = [
  [[-0.353, 0.171, -0.92], 0xe9f1ff, 0.65],
  [[-0.408, 0.347, 0.844], 0xfbffff, 2.25],
  [[0.522, 0.826, 0.213], 0xd4ddff, 0.76],
  [[0.625, -0.562, -0.542], 0xffe6cf, 0.86],
]
const environmentIntensity = { snip3d: 1, blender: 0.54, fusion: 1.12, moonlight: 0.26 }
const moonDirection = new T.Vector3(0.32, 0.82, 1).normalize()

function directional(position, color, intensity) {
  const light = new T.DirectionalLight(color, intensity)
  light.position.fromArray(position).normalize()
  return light
}

export function createLightRig(scene) {
  const original = new T.Group()
  original.add(new T.HemisphereLight(0xffffff, 0x9199ae, 1.25), directional([3, -4, 6], 0xffffff, 1.7))
  const studio = new T.Group()
  for (const args of studioLights) studio.add(directional(...args))
  const moonlight = new T.Group()
  const sky = new T.HemisphereLight(0xb6cbf4, 0x67748a, 0.65)
  sky.position.set(0, 1, 0)
  // A narrow, non-attenuating beam approximates parallel rays. The same
  // projector covers every part, regardless of its local origin or batching.
  const moon = new T.SpotLight(0xf1f5ff, 9.5, 0, Math.atan(0.55 / 16), 0, 0)
  moonlight.add(sky, moon, directional([-1, 0.5, -0.6], 0xc1d3ed, 0.76), moon.target)
  const size = new T.Vector3()
  scene.add(original, studio, moonlight)
  const inverse = new T.Quaternion()
  return function orient(kind, camera, bounds, mask, pivot) {
    original.visible = kind === 'snip3d'
    studio.visible = kind === 'blender'
    moonlight.visible = kind === 'moonlight'
    if (studio.visible || moonlight.visible) {
      const rig = studio.visible ? studio : moonlight
      rig.quaternion.copy(camera.quaternion)
      // The room reflections must move with the lights, including at the poles.
      // Three r180 negates each PMREM rotation component before sampling.
      const angles = scene.environmentRotation
      angles.setFromQuaternion(inverse.copy(camera.quaternion).invert())
      angles.set(-angles.x, -angles.y, -angles.z)
    } else {
      scene.environmentRotation.set(0, 0, 0)
    }
    if (moonlight.visible && bounds) {
      const span = bounds.getSize(size).length() || 1
      // Orbiting the camera is equivalent to turning the assembly under
      // a stationary projector. Its roll must also stay fixed in view space.
      if (pivot) moon.target.position.copy(pivot)
      else bounds.getCenter(moon.target.position)
      moon.target.position.applyQuaternion(inverse)
      moon.position.copy(moon.target.position).addScaledVector(moonDirection, 16 * span)
      moon.map = mask
      const projection = moon.shadow.camera
      projection.up.set(0, 1, 0).applyQuaternion(camera.quaternion)
      if (projection.far !== span * 32) {
        projection.near = span * 4
        projection.far = span * 32
        projection.updateProjectionMatrix()
      }
    }
    scene.environmentIntensity = environmentIntensity[kind] ?? 1
  }
}

// A local approximation of Fusion's Photo Booth. Broad luminous panels and
// darker flags create fixed reflections without drawing a floor or backdrop.
function photoBooth() {
  const booth = new T.Scene()
  booth.background = new T.Color(0.44, 0.46, 0.49)
  const geometry = new T.PlaneGeometry(1, 1)
  function panel(position, width, height, level) {
    const panel = new T.Mesh(
      geometry,
      new T.MeshBasicMaterial({ color: new T.Color(level, level, level), side: T.DoubleSide }),
    )
    panel.position.fromArray(position)
    panel.lookAt(0, 0, 0)
    panel.scale.set(width, height, 1)
    booth.add(panel)
  }
  panel([-2, 1.7, 5], 8, 6, 1.95)
  panel([-5, 1, 0], 2.5, 8, 2.6)
  panel([4, 4, 1], 6, 1.5, 4.2)
  panel([2, -5, 3], 4.5, 2.5, 2.4)
  panel([5, -2, 0], 1.6, 7, 0.085)
  panel([0, -5, -1], 7, 1.6, 0.12)
  panel([0, 0, -5], 16, 16, 0.23)
  booth.dispose = () => {
    geometry.dispose()
    for (const child of booth.children) child.material.dispose()
  }
  return booth
}

export function createLighting(renderer, scene) {
  const orient = createLightRig(scene)
  const probes = new Map()
  let mask
  function probe(kind) {
    if (!probes.has(kind)) {
      const room = kind === 'fusion' ? photoBooth() : new RoomEnvironment()
      const gen = new T.PMREMGenerator(renderer)
      const clipping = renderer.clippingPlanes
      try {
        renderer.clippingPlanes = []
        probes.set(kind, gen.fromScene(room, 0.04))
      } finally {
        renderer.clippingPlanes = clipping
        gen.dispose()
        room.dispose()
      }
    }
    return probes.get(kind).texture
  }
  return {
    update(kind, camera, bounds, pivot) {
      if (kind === 'moonlight') mask ??= new T.CanvasTexture(canopyMask())
      scene.environment = probe(kind === 'fusion' ? 'fusion' : 'snip3d')
      orient(kind, camera, bounds, mask, pivot)
    },
    dispose() {
      mask?.dispose()
      for (const target of probes.values()) target.dispose()
    },
  }
}
