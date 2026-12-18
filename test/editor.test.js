import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'meshoptimizer'
import {
  geometry,
  structure,
  commit,
  faceAt,
  parts,
  treeIndex,
  boundaries,
  materials,
} from '../src/model.js'
import { exportModel } from '../src/export.js'
import occt from '../vendor/occt-import-js.js'

const kernel = await occt()
async function parse(name, quality = 1) {
  const source = readFileSync('public/' + name + '.step')
  const labels = JSON.parse(readFileSync('public/' + name + '.json'))
  let data
  const context = {
    self: {},
    occtimportjs: () => kernel,
    Float32Array,
    Uint32Array,
    Uint8Array,
    postMessage: (msg) => {
      if (!msg.progress) data = msg
    },
  }
  vm.runInNewContext(readFileSync('src/worker.js', 'utf8'), context)
  await context.self.onmessage({ data: { source, quality } })
  assert(!data.error, data.error)
  assert.equal(data.meshes.length, labels.length)
  const model = { ...data, source, quality, levels: {} },
    nodes = structure(data, labels, name + '.step')
  const objects = new Map(parts(nodes).map((n) => [n.id, { geometry: geometry(model, n) }]))
  return { model, nodes, objects }
}

const { model, nodes, objects } = await parse('planet')
test('Bundled STEP models load with the expected assembly sizes', async () => {
  assert.equal(parts(nodes).length, 38)
  assert.equal(parts((await parse('bearing')).nodes).length, 18)
  assert.equal(parts((await parse('motor')).nodes).length, 24)
  const rawNodes = structure(model, null, 'gear.step')
  assert.equal(parts(rawNodes).length, 38)
  assert.equal(rawNodes[0].name, 'gear')
})
test('Groups propagate visibility and undo creates a new branch', () => {
  const group = nodes.find((n) => n.name === '紧固件')
  const changed = nodes.map((n) => (n === group ? { ...n, hidden: true } : n))
  const tree = treeIndex(changed)
  assert.equal(tree.hidden.size, 13)
  assert.equal(tree.collect([group.id]).size, 13)
  const first = commit({ steps: [], at: -1 }, '导入', nodes)
  const second = commit(first, '隐藏', changed)
  const third = commit(
    { ...second, at: 0 },
    '删除',
    changed.filter((n) => !tree.hidden.has(n.id)),
  )
  assert.equal(third.steps.length, 2)
  assert.equal(parts(third.steps[1].nodes).length, 26)
  assert.equal(treeIndex(first.steps[0].nodes).hidden.size, 0)
})
test('Per-face tessellation and removal keep source face IDs stable', async () => {
  const node = parts(nodes)[0],
    mesh = model.meshes[0],
    before = mesh.t.slice()
  model.levels[2] = (await parse('planet', 2)).model.meshes
  const face = mesh.faces.findIndex((f, i) => i > 0 && f.last - f.first > 10)
  assert(face > 0)
  const g = geometry(model, { ...node, edits: { 0: -1, [face]: 2 } })
  assert.equal(faceAt(g, 0), 1)
  const range = g.userData.faces.find((f) => f.id === face)
  assert(range.last - range.first > mesh.faces[face].last - mesh.faces[face].first)
  assert(boundaries(g).index.count > 0)
  assert.deepEqual(mesh.t, before)
})
test('Nonstandard imports use their own base mesh while other faces can return to standard', async () => {
  const coarse = (await parse('planet', 0)).model
  const fine = (await parse('planet', 2)).model
  const best = (await parse('planet', 3)).model
  const counts = [coarse, model, fine, best].map((m) =>
    m.meshes.reduce((total, mesh) => total + mesh.t.length, 0),
  )
  assert(counts.every((n, i) => !i || n > counts[i - 1]))
  const part = parts(nodes)[0]
  for (const source of [coarse, fine]) {
    source.levels[1] = model.meshes
    const base = source.meshes[0]
    const standard = model.meshes[0]
    const size = (face) => face.last - face.first + 1
    const face = base.faces.findIndex((f, i) => size(f) !== size(standard.faces[i]))
    assert(face >= 0)
    const edited = geometry(source, { ...part, edits: { [face]: 1 } })
    const expected = base.t.length / 3 - size(base.faces[face]) + size(standard.faces[face])
    assert.equal(edited.index.count / 3, expected)
    const reset = geometry(source, { ...part, edits: { [face]: source.quality } })
    assert.equal(reset.index.count, base.t.length)
  }
})
test('STEP subset round-trips through OCCT with the retained B-reps', async () => {
  const subset = nodes.filter((n) => n.mesh == null || n.mesh < 26)
  const blob = await exportModel('STEP', model, subset, objects)
  assert((await blob.text()).includes('MANIFOLD_SOLID_BREP'))
  const back = kernel.ReadStepFile(new Uint8Array(await blob.arrayBuffer()), null)
  assert.equal(back.meshes.length, 26)
  assert.equal(back.meshes[3].name, model.meshes[3].name)
})
test('Edited open surfaces round-trip through OCCT', async () => {
  const part = { ...parts(nodes).at(-1), edits: { 0: -1 } }
  const mesh = geometry(model, part)
  const blob = await exportModel('STEP', model, [part], new Map([[part.id, { geometry: mesh }]]))
  const back = kernel.ReadStepFile(new Uint8Array(await blob.arrayBuffer()), null)
  assert(back.meshes.length > 0)
  assert.equal(
    back.meshes.reduce((n, m) => n + m.index.array.length, 0),
    mesh.index.count,
  )
})
test('STL exports only the visible triangles in millimeters', async () => {
  const part = parts(nodes)[0]
  const blob = await exportModel('STL', model, [part, { ...parts(nodes)[1], hidden: true }], objects)
  assert.equal(blob.size, 84 + (objects.get(part.id).geometry.index.count / 3) * 50)
})
test('GLB decodes with or without Meshopt, retaining hierarchy and materials', async () => {
  globalThis.FileReader = class {
    async readAsArrayBuffer(blob) {
      this.result = await blob.arrayBuffer()
      this.onloadend()
    }
  }
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
  const presets = Object.keys(materials)
  const edited = nodes.map((n) => {
    if (n.mesh === 4) return { ...n, metalness: 0, roughness: 0.825 }
    if (n.mesh === 0) return { ...n, opacity: 0.4 }
    if (n.mesh > 0 && n.mesh < presets.length) return { ...n, material: presets[n.mesh] }
    return n
  })
  let size
  for (const compress of [false, true]) {
    const blob = await exportModel('GLB', model, edited, objects, compress, true)
    const gltf = await loader.parseAsync(await blob.arrayBuffer(), '')
    const meshes = []
    gltf.scene.traverse((o) => {
      if (o.isMesh) meshes.push(o)
    })
    assert.equal(meshes.length, 38)
    assert.equal(meshes[0].parent.name, '壳体')
    assert.equal(meshes[0].material.metalness, 0.76)
    assert.equal(meshes[0].material.opacity, 0.4)
    assert.equal(meshes[0].material.transparent, true)
    assert.equal(meshes[4].material.metalness, 0)
    assert.equal(meshes[4].material.roughness, 0.825)
    for (const [index, kind] of presets.entries()) {
      const mat = meshes[index].material
      const preset = materials[kind]
      assert.equal(mat.metalness, preset.metalness)
      assert.equal(mat.roughness, preset.roughness)
      assert.equal(mat.specularIntensity ?? 1, preset.specularIntensity)
      assert.equal(mat.ior ?? 1.5, preset.ior)
      assert.equal(mat.opacity, index === 0 ? 0.4 : preset.opacity)
    }
    assert.equal(meshes[0].geometry.index.count, model.meshes[0].t.length)
    if (compress) assert(blob.size < size)
    size = blob.size
  }
})

test('STEP batches keep all solid instances, face order and names when jobs finish out of order', async () => {
  const { runStep, mergeStep } = await import('../src/step.js')
  const bytes = readFileSync('public/bearing.step')
  const baseline = kernel.ReadStepFile(bytes, null)
  const chunks = [],
    report = []
  await runStep(
    bytes,
    async (source, key, count) => {
      const data = kernel.ReadStepFile(source, null)
      assert.equal(data.meshes.length, count)
      chunks.unshift([key, data])
      return data.meshes.reduce((total, m) => total + m.index.array.length / 3, 0)
    },
    (s) => report.push(s),
    { progressive: true },
  )
  assert(chunks.length > 1)
  const data = mergeStep(chunks)
  assert.deepEqual(data.root, baseline.root)
  const signature = (d) => d.meshes.map((m) => [m.name, m.brep_faces.length])
  assert.deepEqual(signature(data), signature(baseline))
  assert.equal(report.at(-1).parts, 18)
  assert.equal(report.at(-1).done, report.at(-1).batches)
})

test('Retry whole-model failure in smaller batches and propagate unrecoverable errors', async () => {
  const { runStep } = await import('../src/step.js')
  const bytes = readFileSync('public/bearing.step')
  let report
  await runStep(
    bytes,
    async (source, key, count) => {
      if (!count || count > 5) throw Error('empty mesh')
      return count * 10
    },
    (s) => {
      report = s
    },
  )
  assert(report.retries > 0)
  assert.equal(report.done, report.batches)
  assert.equal(report.parts, 18)
  assert.equal(report.triangles, 180)
  await assert.rejects(
    runStep(
      bytes,
      async () => {
        throw Error('empty mesh')
      },
      () => {},
    ),
    /empty mesh/,
  )
})

test('Worker rejects successful OCCT results with no geometry', async () => {
  let failure
  const context = {
    self: {},
    occtimportjs: () => ({
      ReadStepFile: () => ({
        success: true,
        meshes: [{ attributes: { position: { array: [] } }, index: { array: [] } }],
      }),
    }),
    postMessage: (data) => {
      failure = data.error
    },
  }
  vm.runInNewContext(readFileSync('src/worker.js', 'utf8'), context)
  await context.self.onmessage({ data: { source: new ArrayBuffer(0), quality: 1 } })
  assert.match(failure, /空网格/)
})

test('Batch geometry sharing verifies rigid placement and rejects edited vertices', async () => {
  const { placement } = await import('../src/batches.js')
  const { BoxGeometry } = await import('three')
  const g = new BoxGeometry(1, 2, 3)
  const other = g
    .clone()
    .rotateY(Math.PI / 2)
    .translate(4, 5, 6)
  assert(placement(g, other))
  other.attributes.position.setX(9, 100)
  assert.equal(placement(g, other), undefined)
})

test('A failed preview split drains its jobs before retrying the original small file', async () => {
  const { runStep } = await import('../src/step.js')
  const bytes = readFileSync('public/bearing.step')
  let pending = 0,
    attempts = 0,
    whole = 0
  await runStep(
    bytes,
    async (source, key, count) => {
      if (count) {
        attempts++
        if (attempts === 2) {
          pending++
          await new Promise((resolve) => setTimeout(resolve, 10))
          pending--
          return count
        }
        throw Error('unsupported split')
      }
      assert.equal(source, bytes)
      assert.equal(pending, 0)
      whole++
    },
    () => {},
    { progressive: true },
  )
  assert(attempts >= 2)
  assert.equal(whole, 1)
})
