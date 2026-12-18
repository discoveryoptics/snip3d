import * as T from 'three'
import { materialValue, surfaceOf } from './model.js'

// OCCT returns world coordinates. Reuse only meshes whose entire vertex and
// normal arrays agree under a rigid transform, including triangle winding.
export function placement(a, b) {
  const ia = a.index.array,
    ib = b.index.array
  const pa = a.attributes.position,
    pb = b.attributes.position
  if (ia.length !== ib.length || pa.count !== pb.count || !ia.length) return
  for (let i = 0; i < ia.length; i++) if (ia[i] !== ib[i]) return
  const [i, j, k] = ia
  function frame(p) {
    const origin = new T.Vector3().fromBufferAttribute(p, i)
    const x = new T.Vector3().fromBufferAttribute(p, j).sub(origin).normalize()
    const z = new T.Vector3().fromBufferAttribute(p, k).sub(origin).cross(x).normalize()
    return new T.Matrix4().makeBasis(x, new T.Vector3().crossVectors(z, x), z).setPosition(origin)
  }
  const matrix = frame(pb).multiply(frame(pa).invert())
  if (Math.abs(matrix.determinant() - 1) > 1e-6) return
  const v = new T.Vector3(),
    w = new T.Vector3()
  for (let i = 0; i < pa.count; i++) {
    v.fromBufferAttribute(pa, i).applyMatrix4(matrix)
    if (v.distanceToSquared(w.fromBufferAttribute(pb, i)) > 1e-8) return
    v.fromBufferAttribute(a.attributes.normal, i).transformDirection(matrix)
    if (v.distanceToSquared(w.fromBufferAttribute(b.attributes.normal, i)) > 1e-8) return
  }
  return matrix
}

function group(objects) {
  const shapes = [],
    instances = [],
    buckets = new Map()
  for (const object of objects) {
    const g = object.geometry,
      key = g.index.count + '-' + g.attributes.position.count
    if (!buckets.has(key)) buckets.set(key, [])
    const bucket = buckets.get(key)
    let transform,
      shape = bucket.find((id) => (transform = placement(shapes[id], g)))
    if (shape == null) {
      shape = shapes.push(g) - 1
      if (bucket.length < 16) bucket.push(shape)
    }
    instances.push({ object, shape, transform })
  }
  return { shapes, instances }
}

// A batch shares one physical material. Only the color varies per instance.
export function batchKey(node) {
  if (materialValue(node, 'opacity') < 1) return null
  return [node.material, materialValue(node, 'metalness'), materialValue(node, 'roughness')].join(':')
}

export function createBatches(scene, objects, draw) {
  const groups = new Map(),
    entries = new Map(),
    meshes = []
  let moving = false,
    worker,
    url
  const candidates = [...objects.values()].filter((o) => o.geometry.index.count)
  const dense = candidates.reduce((sum, o) => sum + o.geometry.index.count, 0) > 750000
  if (candidates.length < 48 && !dense) return
  for (const o of candidates) {
    const kind = batchKey(o.userData.node)
    if (kind == null) continue
    if (!groups.has(kind)) groups.set(kind, [])
    groups.get(kind).push(o)
  }
  function build({ shapes, instances }, low) {
    const verts = shapes.reduce((sum, g) => sum + g.attributes.position.count, 0)
    const count = shapes.reduce((sum, g) => sum + g.index.count, 0)
    const material = new T.MeshPhysicalMaterial({
      ...surfaceOf(instances[0].object.userData.node),
      side: T.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: 1,
      polygonOffsetUnits: 1,
    })
    const mesh = new T.BatchedMesh(instances.length, verts, count, material)
    mesh.sortObjects = false
    mesh.frustumCulled = false
    const ids = shapes.map((g) => mesh.addGeometry(g))
    for (const { object, shape, transform } of instances) {
      const id = mesh.addInstance(ids[shape])
      if (transform) mesh.setMatrixAt(id, transform)
      if (low) {
        const entry = entries.get(object)
        entry.low = mesh
        entry.full.visible = !moving
        mesh.setColorAt(id, object.material.color)
        mesh.setVisibleAt(id, entry.full.getVisibleAt(id))
      } else entries.set(object, { id, full: mesh })
    }
    mesh.visible = !low || moving
    meshes.push(mesh)
    scene.add(mesh)
  }
  const plans = [...groups.values()].map(group)
  for (const plan of plans) build(plan, false)

  const large = plans.flatMap((p) => p.shapes).filter((g) => g.index.count > 4500)
  function stop() {
    worker?.terminate()
    if (url) URL.revokeObjectURL(url)
    worker = url = null
  }
  if (dense && large.length) {
    const encoded = window.snipAssets?.['lod.js']
    if (encoded) url = URL.createObjectURL(new Blob([atob(encoded)], { type: 'text/javascript' }))
    worker = new Worker(url || 'lod.js')
    worker.onerror = stop
    worker.onmessage = ({ data }) => {
      stop()
      const reduced = new Map()
      data.forEach((m, i) => {
        if (!m) return
        const g = new T.BufferGeometry()
        g.setAttribute('position', new T.BufferAttribute(m.p, 3))
        g.setAttribute('normal', new T.BufferAttribute(m.n, 3))
        g.setIndex(new T.BufferAttribute(m.t, 1))
        reduced.set(large[i], g)
      })
      for (const { shapes, instances } of plans)
        if (shapes.some((g) => reduced.has(g))) {
          build({ shapes: shapes.map((g) => reduced.get(g) || g), instances }, true)
        }
      if (moving) draw()
    }
    worker.postMessage(
      large.map((g) => ({
        p: g.attributes.position.array,
        n: g.attributes.normal.array,
        t: g.index.array,
      })),
    )
  }
  return {
    paint(o, individual) {
      const entry = entries.get(o)
      if (!entry) return
      const { id, full, low } = entry
      o.layers.set(individual ? 0 : 1)
      for (const mesh of [full, low])
        if (mesh) {
          mesh.setVisibleAt(id, o.visible && !individual)
          mesh.setColorAt(id, o.material.color)
        }
    },
    motion(active) {
      if (moving === active) return
      moving = active
      for (const { full, low } of entries.values())
        if (low) {
          full.visible = !active
          low.visible = active
        }
    },
    dispose() {
      stop()
      for (const mesh of meshes) {
        scene.remove(mesh)
        mesh.material.dispose()
        mesh.dispose()
      }
      for (const o of entries.keys()) o.layers.set(0)
    },
  }
}
