import test from 'node:test'
import assert from 'node:assert/strict'
import { Box3, Vector3 } from 'three'
import { sectionPlanes, createSectionGuide } from '../src/section.js'
import { modelSize, formatSize, cacheSize } from '../src/usage.js'

test('Glass guide tracks each exact clip equation for non-centered model bounds', () => {
  const bounds = new Box3(new Vector3(-42, 6, -4), new Vector3(23, 14, 60))
  const planes = sectionPlanes(bounds, [12, 31, 0, 100, 46, 70])
  const { plane, update } = createSectionGuide()
  assert.equal(plane.visible, false)
  for (const [i, surface] of planes.entries()) {
    update(bounds, planes, i)
    assert(plane.visible)
    assert.equal(plane.material.depthWrite, false)
    assert(plane.material.transparent)
    const normal = new Vector3(0, 0, 1).applyQuaternion(plane.quaternion)
    assert(Math.abs(normal.dot(surface.normal)) > 0.99999)
    assert.equal(surface.normal.getComponent(i % 3), i < 3 ? 1 : -1)
    for (const u of [-0.5, 0.5])
      for (const v of [-0.5, 0.5]) {
        const corner = plane.localToWorld(new Vector3(u, v, 0))
        assert(Math.abs(surface.distanceToPoint(corner)) < 1e-10)
      }
  }
  update(bounds, planes, null)
  assert.equal(plane.visible, false)
  update(bounds, sectionPlanes(bounds, null), 3)
  assert.equal(plane.visible, false)
})

test('Packed cache sizes count source and mesh buffers including extra levels', () => {
  const mesh = { p: [0, 9], n: [36, 9], t: [72, 3] }
  const model = {
    sourceSize: 421,
    meshes: [mesh],
    levels: { 2: [{ p: [84, 18], n: [156, 18], t: [228, 6] }] },
    file: 'model.bin',
  }
  const binary = 421 + 4 * (9 + 9 + 3 + 18 + 18 + 6)
  const expected = binary + Buffer.byteLength(JSON.stringify(model))
  assert.equal(modelSize(model), expected)
  const history = { steps: [{ title: '导入' }] },
    card = { id: 'abc', thumbnail: 'data:image/webp;base64,AAAA' }
  assert.equal(
    cacheSize({ ...model, bytes: expected }, history, card),
    expected + Buffer.byteLength(JSON.stringify(history)) + Buffer.byteLength(JSON.stringify(card)),
  )
  delete model.file
  model.chunks = 1
  assert.equal(modelSize(model), binary + Buffer.byteLength(JSON.stringify(model)))
})

test('Inline models count typed arrays, and display units scale to GB', () => {
  const record = { source: new ArrayBuffer(1024), p: new Float32Array(20) }
  assert.equal(modelSize(record), 1024 + 80 + Buffer.byteLength('{"source":null,"p":null}'))
  assert.equal(formatSize(0), '0 B')
  assert.equal(formatSize(1536), '1.5 KB')
  assert.equal(formatSize(2.5 * 1024 ** 3), '2.50 GB')
})
