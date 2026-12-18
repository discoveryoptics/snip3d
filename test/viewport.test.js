import test from 'node:test'
import assert from 'node:assert/strict'
import { OrthographicCamera, Vector3 } from 'three'
import { FreeOrbitControls } from '../src/free-orbit.js'
import { align, navigationKey, wheelAction, dragAction, viewKey } from '../src/navigation.js'
import { previewSteps } from '../src/preview.js'
import { surfaceOf } from '../src/model.js'
import { batchKey } from '../src/batches.js'

test('Blender standard views keep world Z upright and Y vertical at the poles', () => {
  const camera = new OrthographicCamera()
  const controls = new FreeOrbitControls(camera)
  const center = controls.target.set(4, 8, 12)
  for (const [index, [digit, right, up]] of [
    [1, [1, 0, 0], [0, 0, 1]],
    [1, [-1, 0, 0], [0, 0, 1]],
    [3, [0, -1, 0], [0, 0, 1]],
    [3, [0, 1, 0], [0, 0, 1]],
    [7, [1, 0, 0], [0, 1, 0]],
    [7, [1, 0, 0], [0, -1, 0]],
  ].entries()) {
    const reverse = [1, 2, 5].includes(index)
    assert.deepEqual(navigationKey({ code: 'Numpad' + digit, ctrlKey: reverse }), ['view', index])
    assert.deepEqual(navigationKey({ code: 'Digit' + digit, shiftKey: reverse }), ['view', index])
    align(camera, center, index, 10)
    controls.update()
    const x = new Vector3(1, 0, 0).applyQuaternion(camera.quaternion)
    const y = new Vector3(0, 1, 0).applyQuaternion(camera.quaternion)
    assert(x.distanceTo(new Vector3(...right)) < 1e-8)
    assert(y.distanceTo(new Vector3(...up)) < 1e-8)
    assert(x.cross(y).multiplyScalar(10).add(center).distanceTo(camera.position) < 1e-8)
  }
})

test('Wheel navigation respects device overrides, pinch and Shift pan', () => {
  const swipe = { deltaX: 0, deltaY: 7.5, deltaMode: 0 }
  assert.equal(wheelAction(swipe, 'auto'), 'orbit')
  assert.equal(wheelAction({ ...swipe, deltaY: 100 }, 'auto'), 'zoom')
  assert.equal(wheelAction({ ...swipe, deltaMode: 1 }, 'auto'), 'zoom')
  assert.equal(wheelAction(swipe, 'mouse'), 'zoom')
  assert.equal(wheelAction({ ...swipe, deltaY: 100 }, 'trackpad'), 'orbit')
  assert.equal(wheelAction({ ...swipe, ctrlKey: true }, 'trackpad'), 'zoom')
  assert.equal(wheelAction({ ...swipe, shiftKey: true }, 'trackpad'), 'pan')
})

test('Navigation profiles distinguish modified drags, two-finger swipes and pinches', () => {
  const swipe = { deltaX: 3, deltaY: 5, deltaMode: 0 }
  for (const [profile, perspective, expected] of [
    ['blender', false, ['orbit', 'pan', 'zoom']],
    ['fusion', false, ['pan', 'orbit', 'zoom']],
    ['solidworks', false, ['orbit', 'zoom', 'pan']],
    ['rhino', false, ['pan', 'pan', 'zoom']],
    ['rhino', true, ['orbit', 'pan', 'zoom']],
  ]) {
    for (const [i, keys] of [{}, { shiftKey: true }, { ctrlKey: true }].entries()) {
      assert.equal(dragAction(keys, profile, perspective), expected[i])
      assert.equal(
        wheelAction({ ...swipe, ...keys }, 'trackpad', profile, perspective, true),
        expected[i],
      )
    }
    assert.equal(wheelAction({ ...swipe, ctrlKey: true }, 'trackpad', profile, perspective), 'zoom')
    assert.equal(wheelAction(swipe, 'mouse', profile), 'zoom')
  }
  assert.equal(dragAction({ ctrlKey: true, shiftKey: true }, 'rhino', false), 'orbit')
})

test('Profile shortcuts agree with the view toolbar and preserve the default keys', () => {
  for (let i = 0; i < 7; i++) {
    const key = i + 1
    assert.equal(viewKey(i, 'solidworks'), 'Ctrl+' + key)
    assert.deepEqual(navigationKey({ code: 'Digit' + key, ctrlKey: true }, 'solidworks'), [
      'view',
      i,
    ])
  }
  assert.deepEqual(navigationKey({ code: 'KeyF', key: 'f' }, 'blender'), ['view', 6])
  assert.deepEqual(navigationKey({ code: 'KeyF' }, 'solidworks'), ['frame'])
  assert.deepEqual(navigationKey({ code: 'F6' }, 'fusion'), ['frame'])
  assert.deepEqual(navigationKey({ code: 'KeyE', shiftKey: true, ctrlKey: true }, 'rhino'), [
    'frame',
  ])
})

test('Single-solid presentation adds whole triangles without duplicating buffers', () => {
  const meshes = [{ t: new Uint32Array(39) }]
  const steps = [...previewSteps(meshes)]
  assert.deepEqual(
    steps.map((s) => s.drawCount),
    [9, 15, 21, 27, 33, 39],
  )
  for (const s of steps) {
    assert.equal(s.preview, meshes)
    assert.equal(s.stats.triangles * 3, s.drawCount)
  }
  assert.equal(steps.at(-1).stats.parts, 1)
  assert.equal([...previewSteps([{ t: [0, 1, 2] }])].length, 1)
  const chunks = [...previewSteps([...meshes, ...meshes])]
  assert.deepEqual(
    chunks.map((s) => [s.stats.parts, s.stats.triangles]),
    [
      [1, 13],
      [2, 26],
    ],
  )
})

test('Surface overrides accept zero and keep distinct finishes in separate render batches', () => {
  const part = { material: '半透明玻璃' }
  assert.equal(surfaceOf(part).opacity, 0.36)
  assert.equal(surfaceOf({ ...part, opacity: 0 }).opacity, 0)
  assert.equal(surfaceOf({ ...part, opacity: 1 }).opacity, 1)
  assert.equal(batchKey(part), null)
  const metal = { material: '拉丝金属' }
  const matte = { ...metal, metalness: 0, roughness: 1 }
  assert.equal(surfaceOf(matte).metalness, 0)
  assert.equal(surfaceOf(matte).roughness, 1)
  assert.equal(surfaceOf({ ...metal, roughness: 0 }).roughness, 0)
  assert.notEqual(batchKey(metal), batchKey(matte))
  assert.equal(batchKey(metal), batchKey({ ...metal, metalness: 0.76, color: '#ff0000' }))
})
