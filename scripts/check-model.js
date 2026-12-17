import { readFileSync } from 'node:fs'
import { Worker, parentPort, workerData } from 'node:worker_threads'
import vm from 'node:vm'
import occt from '../vendor/occt-import-js.js'
import { structure, parts, treeIndex, geometry } from '../src/model.js'
import { runStep, mergeStep } from '../src/step.js'

if (parentPort) {
  const context = {
    self: {},
    occtimportjs: occt,
    Uint8Array,
    Uint32Array,
    Float32Array,
    postMessage(data, buffers) {
      if (!data.progress) parentPort.postMessage(data, buffers)
    },
  }
  vm.runInNewContext(readFileSync('src/worker.js', 'utf8'), context)
  await context.self.onmessage({ data: { source: workerData, quality: 1 } })
} else {
  const path = process.argv[2]
  if (!path) throw Error('Usage: node scripts/check-model.js path/to/model.step')
  const chunks = new Map()
  console.time('parse and prepare')
  await runStep(
    readFileSync(path),
    (bytes, key, expected) =>
      new Promise((resolve, reject) => {
        const worker = new Worker(new URL(import.meta.url), { workerData: bytes })
        worker.once('error', reject)
        worker.once('message', (data) => {
          worker.terminate()
          if (data.error || (expected && expected !== data.meshes.length))
            return reject(Error(data.error || 'Unexpected number of parts'))
          if (!expected) chunks.clear()
          chunks.set(key, data)
          resolve(data.meshes.reduce((sum, m) => sum + m.t.length / 3, 0))
        })
      }),
    (stats) =>
      console.log(stats.done, '/', stats.batches, stats.parts, 'parts', stats.triangles, 'triangles'),
    { progressive: true },
  )
  const data = mergeStep(chunks)
  const nodes = structure(data, null, 'test.step')
  const ids = treeIndex(nodes).collect([nodes[0].id])
  if (ids.size !== nodes.length || parts(nodes).length !== data.meshes.length)
    throw Error('Invalid hierarchy')
  let triangles = 0,
    faces = 0
  for (const node of parts(nodes)) {
    const g = geometry(data, node)
    if (!Number.isFinite(g.boundingBox.min.x)) throw Error('Invalid geometry')
    triangles += g.index.count / 3
    faces += g.userData.faces.length
    g.dispose()
  }
  console.log({ parts: data.meshes.length, groups: nodes.length - data.meshes.length, faces, triangles })
  console.timeEnd('parse and prepare')
}
